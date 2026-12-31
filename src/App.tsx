import { useCallback, useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import type { Session } from '@supabase/supabase-js'
import { APP_TIME_ZONE, currentDateKey, currentMonthKey, dateKey, formatDate, formatDateTime, fromDateTimeInput } from './lib/dates'
import { clearNetworkFailure, createSupabaseClient, takeNetworkFailure } from './lib/supabase'
import type { EventRow, MilestoneRow, SubjectRow, TaskRow } from './types/database'

type Screen = 'today' | 'calendar' | 'tasks' | 'events' | 'subjects'

function describeSupabaseFailure(cause: unknown, fallback: string) {
  const request = takeNetworkFailure()
  if (request) {
    return {
      message: `Error de red con Supabase: ${request.method} ${request.url} — ${request.error}.`,
      retryable: true,
    }
  }
  return {
    message: cause instanceof Error ? cause.message : fallback,
    retryable: false,
  }
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
const supabaseClient =
  supabaseUrl && supabaseAnonKey ? createSupabaseClient(supabaseUrl, supabaseAnonKey) : null

const navigation: { id: Screen; label: string }[] = [
  { id: 'today', label: 'Hoy' },
  { id: 'calendar', label: 'Calendario' },
  { id: 'tasks', label: 'Tareas' },
  { id: 'events', label: 'Eventos' },
  { id: 'subjects', label: 'Materias' },
]

const screenTitles: Record<Screen, string> = {
  today: 'Hoy',
  calendar: 'Calendario',
  tasks: 'Tareas',
  events: 'Eventos',
  subjects: 'Materias',
}

export default function App() {
  if (!supabaseClient) {
    return (
      <div className="setup-page">
        <section className="setup-card">
          <span className="eyebrow">CONFIGURACIÓN INICIAL</span>
          <h1>Conecta tu proyecto de Supabase</h1>
          <p>
            Crea un archivo <code>.env.local</code> con <code>VITE_SUPABASE_URL</code> y{' '}
            <code>VITE_SUPABASE_ANON_KEY</code>. Usa solo la clave pública anon/publishable; nunca
            pongas la service role key en el navegador.
          </p>
          <p className="muted">
            Zona horaria de la aplicación: {APP_TIME_ZONE}. Después configura la migración y crea
            tu usuario desde Supabase Auth.
          </p>
        </section>
      </div>
    )
  }

  return <AuthenticatedApp supabase={supabaseClient} />
}

function AuthenticatedApp({ supabase }: { supabase: ReturnType<typeof createSupabaseClient> }) {
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [screen, setScreen] = useState<Screen>('today')
  const [subjects, setSubjects] = useState<SubjectRow[]>([])
  const [events, setEvents] = useState<EventRow[]>([])
  const [milestones, setMilestones] = useState<MilestoneRow[]>([])
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null)

  useEffect(() => {
    let mounted = true
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!mounted) return
      if (sessionError) setError(sessionError.message)
      setSession(data.session)
      setAuthLoading(false)
    }).catch((cause: unknown) => {
      if (!mounted) return
      setError(cause instanceof Error ? cause.message : 'No se pudo cargar la sesión.')
      setAuthLoading(false)
    })
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setAuthLoading(false)
    })
    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [supabase])

  const refreshData = useCallback(async () => {
    setLoading(true)
    setError('')
    setRetryAction(null)
    clearNetworkFailure()
    try {
      const [subjectResult, eventResult, milestoneResult, taskResult] = await Promise.all([
        supabase.from('subjects').select('*').order('name'),
        supabase.from('events').select('*').order('starts_at'),
        supabase.from('milestones').select('*').order('occurs_at'),
        supabase.from('tasks').select('*').order('due_at', { nullsFirst: false }),
      ])
      const failed = [subjectResult, eventResult, milestoneResult, taskResult].find(
        (result) => result.error,
      )
      if (failed?.error) throw new Error(failed.error.message)
      setSubjects(subjectResult.data ?? [])
      setEvents(eventResult.data ?? [])
      setMilestones(milestoneResult.data ?? [])
      setTasks(taskResult.data ?? [])
    } catch (cause) {
      const failure = describeSupabaseFailure(cause, 'No se pudieron cargar tus datos.')
      setError(failure.message)
      if (failure.retryable) setRetryAction(() => refreshData)
    } finally {
      setLoading(false)
    }
  }, [supabase])

  useEffect(() => {
    if (!session) {
      setSubjects([])
      setEvents([])
      setMilestones([])
      setTasks([])
      return
    }
    void refreshData()
  }, [session, refreshData])

  async function runMutation(operation: PromiseLike<{ error: { message: string } | null }>) {
    setError('')
    setRetryAction(null)
    setBusy(true)
    clearNetworkFailure()
    try {
      const { error: mutationError } = await operation
      if (mutationError) throw new Error(mutationError.message)
      await refreshData()
      return true
    } catch (cause) {
      const failure = describeSupabaseFailure(cause, 'No se pudo guardar el cambio.')
      setError(failure.message)
      if (failure.retryable) {
        setRetryAction(() => () => {
          void runMutation(operation)
        })
      }
      return false
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    setError('')
    try {
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) setError(signOutError.message)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cerrar la sesión.')
    }
  }

  if (authLoading) {
    return <div className="center-state">Cargando sesión…</div>
  }

  if (!session) {
    return (
      <Login
        supabase={supabase}
        error={error}
        busy={busy}
        setBusy={setBusy}
        setError={setError}
        retryAction={retryAction}
        setRetryAction={setRetryAction}
      />
    )
  }

  const today = currentDateKey()
  const todayTasks = tasks
    .filter((task) => task.status !== 'completed' && task.status !== 'cancelled')
    .filter((task) => task.due_at && dateKey(task.due_at) <= today)
    .sort(compareTaskPriority)
  const todayEvents = events.filter(
    (event) => dateKey(event.starts_at) <= today && dateKey(event.ends_at) >= today,
  )
  const todayMilestones = milestones.filter((milestone) => dateKey(milestone.occurs_at) === today)

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <span className="nav-caption">ESPACIO PERSONAL</span>
        <Navigation active={screen} onNavigate={setScreen} />
        <div className="sidebar-bottom">
          <span className="user-chip">{session.user.email}</span>
          <button
            className="text-button"
            onClick={() => void signOut()}
            type="button"
          >
            Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <span className="eyebrow">{formatDate(new Date())}</span>
            <h1>{screenTitles[screen]}</h1>
          </div>
          <div className="topbar-meta">
            <span className="timezone-label">{APP_TIME_ZONE}</span>
            <span className="avatar" aria-label={session.user.email ?? 'Usuario'}>
              {(session.user.email?.[0] ?? 'U').toUpperCase()}
            </span>
          </div>
        </header>

        {error && <ErrorNotice message={error} onRetry={retryAction} />}
        {loading && <div className="loading-line">Sincronizando con Supabase…</div>}

        {screen === 'today' && (
          <TodayScreen
            tasks={todayTasks}
            events={todayEvents}
            milestones={todayMilestones}
            subjects={subjects}
            busy={busy}
            onToggleTask={(task) => {
              const completed = task.status !== 'completed'
              void runMutation(
                supabase
                  .from('tasks')
                  .update({
                    status: completed ? 'completed' : 'pending',
                    completed_at: completed ? new Date().toISOString() : null,
                  })
                  .eq('id', task.id),
              )
            }}
          />
        )}
        {screen === 'calendar' && (
          <CalendarScreen
            tasks={tasks}
            events={events}
            milestones={milestones}
            subjects={subjects}
          />
        )}
        {screen === 'tasks' && (
          <TasksScreen
            tasks={tasks}
            subjects={subjects}
            events={events}
            busy={busy}
            onCreate={(form) =>
              runMutation(supabase.from('tasks').insert(form))
            }
            onToggle={(task) => {
              const completed = task.status !== 'completed'
              void runMutation(
                supabase
                  .from('tasks')
                  .update({
                    status: completed ? 'completed' : 'pending',
                    completed_at: completed ? new Date().toISOString() : null,
                  })
                  .eq('id', task.id),
              )
            }}
            onDelete={(task) => {
              if (window.confirm(`¿Eliminar la tarea “${task.name}”?`)) {
                void runMutation(supabase.from('tasks').delete().eq('id', task.id))
              }
            }}
          />
        )}
        {screen === 'events' && (
          <EventsScreen
            events={events}
            milestones={milestones}
            busy={busy}
            onCreateEvent={(form) => runMutation(supabase.from('events').insert(form))}
            onCreateMilestone={(form) => runMutation(supabase.from('milestones').insert(form))}
            onDeleteEvent={(event) => {
              if (window.confirm(`¿Eliminar el evento “${event.name}”?`)) {
                void runMutation(supabase.from('events').delete().eq('id', event.id))
              }
            }}
          />
        )}
        {screen === 'subjects' && (
          <SubjectsScreen
            subjects={subjects}
            busy={busy}
            onCreate={(form) => runMutation(supabase.from('subjects').insert(form))}
            onDelete={(subject) => {
              if (window.confirm(`¿Eliminar la materia “${subject.name}”?`)) {
                void runMutation(supabase.from('subjects').delete().eq('id', subject.id))
              }
            }}
          />
        )}
      </main>

      <nav className="mobile-nav" aria-label="Navegación principal">
        <Navigation active={screen} onNavigate={setScreen} />
        <button
          className="mobile-signout"
          onClick={() => void signOut()}
          type="button"
        >
          Salir
        </button>
      </nav>
    </div>
  )
}

function Login({
  supabase,
  error,
  busy,
  setBusy,
  setError,
  retryAction,
  setRetryAction,
}: {
  supabase: ReturnType<typeof createSupabaseClient>
  error: string
  busy: boolean
  setBusy: (value: boolean) => void
  setError: (value: string) => void
  retryAction: (() => void) | null
  setRetryAction: Dispatch<SetStateAction<(() => void) | null>>
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  async function submitCredentials() {
    setBusy(true)
    setError('')
    setRetryAction(null)
    clearNetworkFailure()
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (signInError) {
        const failure = describeSupabaseFailure(signInError, 'No se pudo iniciar sesión.')
        setError(failure.message)
        if (failure.retryable) setRetryAction(() => submitCredentials)
      }
    } catch (cause) {
      const failure = describeSupabaseFailure(cause, 'No se pudo iniciar sesión.')
      setError(failure.message)
      if (failure.retryable) setRetryAction(() => submitCredentials)
    } finally {
      setBusy(false)
    }
  }

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitCredentials()
  }

  return (
    <div className="login-page">
      <section className="login-card">
        <Brand />
        <span className="eyebrow">TU ESPACIO, EN ORDEN</span>
        <h1>Bienvenido de nuevo</h1>
        <p className="muted">Inicia sesión para continuar con tu organización personal.</p>
        <form className="form-stack login-form" onSubmit={signIn}>
          <label>
            Correo electrónico
            <input
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label>
            Contraseña
            <input
              autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          {error && <ErrorNotice message={error} onRetry={retryAction} />}
          <button className="primary-button" disabled={busy} type="submit">
            {busy ? 'Entrando…' : 'Iniciar sesión'}
          </button>
        </form>
        <p className="login-footnote">El usuario se crea desde el panel de Supabase Auth.</p>
      </section>
    </div>
  )
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">H</span>
      <span>high<span className="brand-accent">spects</span></span>
    </div>
  )
}

function ErrorNotice({
  message,
  onRetry,
}: {
  message: string
  onRetry: (() => void) | null
}) {
  return (
    <div className="alert" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button className="retry-button" onClick={onRetry} type="button">
          Reintentar
        </button>
      )}
    </div>
  )
}

function Navigation({
  active,
  onNavigate,
}: {
  active: Screen
  onNavigate: (screen: Screen) => void
}) {
  return (
    <div className="nav-list">
      {navigation.map((item) => (
        <button
          aria-current={active === item.id ? 'page' : undefined}
          className={`nav-item${active === item.id ? ' active' : ''}`}
          key={item.id}
          onClick={() => onNavigate(item.id)}
          type="button"
        >
          <span className="nav-indicator" />
          {item.label}
        </button>
      ))}
    </div>
  )
}

function TodayScreen({
  tasks,
  events,
  milestones,
  subjects,
  busy,
  onToggleTask,
}: {
  tasks: TaskRow[]
  events: EventRow[]
  milestones: MilestoneRow[]
  subjects: SubjectRow[]
  busy: boolean
  onToggleTask: (task: TaskRow) => void
}) {
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]))
  const eventById = new Map(events.map((event) => [event.id, event]))

  return (
    <div className="page-content">
      <section className="welcome-panel">
        <div>
          <span className="eyebrow">TU DÍA, CON CLARIDAD</span>
          <h2>Un paso a la vez.</h2>
          <p>Esto es lo que requiere tu atención hoy.</p>
        </div>
        <div className="welcome-date">{new Intl.DateTimeFormat('es-MX', {
          timeZone: APP_TIME_ZONE,
          day: '2-digit',
          month: 'short',
        }).format(new Date())}</div>
      </section>

      <div className="content-grid">
        <section className="panel">
          <PanelHeading title="Tareas para hoy" count={tasks.length} />
          {tasks.length ? (
            <div className="task-list">
              {tasks.map((task) => {
                const subject = task.subject_id ? subjectById.get(task.subject_id) : undefined
                return (
                  <TaskRowView
                    key={task.id}
                    task={task}
                    subject={subject}
                    busy={busy}
                    onToggle={() => onToggleTask(task)}
                  />
                )
              })}
            </div>
          ) : (
            <EmptyState title="Todo despejado" detail="No tienes tareas vencidas ni con fecha para hoy." />
          )}
        </section>

        <section className="panel">
          <PanelHeading title="Agenda" count={events.length + milestones.length} />
          {events.length || milestones.length ? (
            <div className="agenda-list">
              {events.map((event) => (
                <div className="agenda-item" key={event.id}>
                  <span className="agenda-dot aqua" />
                  <div>
                    <strong>{event.name}</strong>
                    <span>{formatDateTime(event.starts_at)} — {formatDateTime(event.ends_at)}</span>
                  </div>
                </div>
              ))}
              {milestones.map((milestone) => (
                <div className="agenda-item" key={milestone.id}>
                  <span className="agenda-dot gold" />
                  <div>
                    <strong>{milestone.name}</strong>
                    <span>
                      {eventById.get(milestone.event_id)?.name ?? 'Evento'} · {formatDateTime(milestone.occurs_at)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="Sin eventos para hoy" detail="Tus eventos e hitos aparecerán aquí." />
          )}
        </section>
      </div>
    </div>
  )
}

function TasksScreen({
  tasks,
  subjects,
  events,
  busy,
  onCreate,
  onToggle,
  onDelete,
}: {
  tasks: TaskRow[]
  subjects: SubjectRow[]
  events: EventRow[]
  busy: boolean
  onCreate: (form: {
    name: string
    description: string | null
    due_at: string | null
    subject_id: string | null
    event_id: string | null
  }) => Promise<boolean>
  onToggle: (task: TaskRow) => void
  onDelete: (task: TaskRow) => void
}) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [subjectId, setSubjectId] = useState('')
  const [eventId, setEventId] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const created = await onCreate({
      name: name.trim(),
      description: description.trim() || null,
      due_at: dueAt ? fromDateTimeInput(dueAt) : null,
      subject_id: subjectId || null,
      event_id: eventId || null,
    })
    if (created) {
      setName('')
      setDescription('')
      setDueAt('')
      setSubjectId('')
      setEventId('')
    }
  }

  const activeTasks = tasks.filter((task) => task.status !== 'cancelled').sort(compareTaskPriority)
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]))

  return (
    <div className="page-content">
      <section className="panel form-panel">
        <PanelHeading title="Nueva tarea" />
        <form className="form-grid" onSubmit={(event) => void submit(event)}>
          <label className="field-wide">
            Nombre
            <input maxLength={160} onChange={(event) => setName(event.target.value)} required value={name} />
          </label>
          <label className="field-wide">
            Descripción <span className="optional">opcional</span>
            <textarea onChange={(event) => setDescription(event.target.value)} rows={2} value={description} />
          </label>
          <label>
            Fecha límite <span className="optional">opcional</span>
            <input onChange={(event) => setDueAt(event.target.value)} type="datetime-local" value={dueAt} />
          </label>
          <label>
            Materia <span className="optional">opcional</span>
            <select onChange={(event) => setSubjectId(event.target.value)} value={subjectId}>
              <option value="">Sin materia</option>
              {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
            </select>
          </label>
          <label>
            Evento <span className="optional">opcional</span>
            <select onChange={(event) => setEventId(event.target.value)} value={eventId}>
              <option value="">Sin evento</option>
              {events.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <div className="field-action">
            <button className="primary-button" disabled={busy || !name.trim()} type="submit">
              Agregar tarea
            </button>
          </div>
        </form>
      </section>
      <section className="panel">
        <PanelHeading title="Todas las tareas" count={activeTasks.length} />
        {activeTasks.length ? (
          <div className="task-list">
            {activeTasks.map((task) => (
              <TaskRowView
                key={task.id}
                task={task}
                subject={task.subject_id ? subjectById.get(task.subject_id) : undefined}
                busy={busy}
                onToggle={() => onToggle(task)}
                onDelete={() => onDelete(task)}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="Aún no hay tareas" detail="Agrega una tarea para empezar." />
        )}
      </section>
    </div>
  )
}

function EventsScreen({
  events,
  milestones,
  busy,
  onCreateEvent,
  onCreateMilestone,
  onDeleteEvent,
}: {
  events: EventRow[]
  milestones: MilestoneRow[]
  busy: boolean
  onCreateEvent: (form: {
    name: string
    starts_at: string
    ends_at: string
    parent_event_id: string | null
  }) => Promise<boolean>
  onCreateMilestone: (form: { event_id: string; name: string; occurs_at: string }) => Promise<boolean>
  onDeleteEvent: (event: EventRow) => void
}) {
  const [name, setName] = useState('')
  const [startsAt, setStartsAt] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const [parentId, setParentId] = useState('')

  async function submitEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const created = await onCreateEvent({
      name: name.trim(),
      starts_at: fromDateTimeInput(startsAt),
      ends_at: fromDateTimeInput(endsAt),
      parent_event_id: parentId || null,
    })
    if (created) {
      setName('')
      setStartsAt('')
      setEndsAt('')
      setParentId('')
    }
  }

  return (
    <div className="page-content">
      <section className="panel form-panel">
        <PanelHeading title="Nuevo evento" />
        <form className="form-grid" onSubmit={(event) => void submitEvent(event)}>
          <label className="field-wide">
            Nombre
            <input maxLength={160} onChange={(event) => setName(event.target.value)} required value={name} />
          </label>
          <label>
            Inicio
            <input onChange={(event) => setStartsAt(event.target.value)} required type="datetime-local" value={startsAt} />
          </label>
          <label>
            Fin
            <input onChange={(event) => setEndsAt(event.target.value)} required type="datetime-local" value={endsAt} />
          </label>
          <label>
            Evento padre <span className="optional">opcional</span>
            <select onChange={(event) => setParentId(event.target.value)} value={parentId}>
              <option value="">Sin evento padre</option>
              {events.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <div className="field-action">
            <button className="primary-button" disabled={busy || !name.trim() || !startsAt || !endsAt} type="submit">
              Crear evento
            </button>
          </div>
        </form>
      </section>

      <section className="panel">
        <PanelHeading title="Eventos e hitos" count={events.length} />
        {events.length ? (
          <div className="event-list">
            {events.map((event) => (
              <EventCard
                event={event}
                events={events}
                milestones={milestones.filter((item) => item.event_id === event.id)}
                busy={busy}
                key={event.id}
                onCreateMilestone={onCreateMilestone}
                onDelete={() => onDeleteEvent(event)}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="Sin eventos" detail="Crea un evento y agrega sus hitos." />
        )}
      </section>
    </div>
  )
}

function EventCard({
  event,
  events,
  milestones,
  busy,
  onCreateMilestone,
  onDelete,
}: {
  event: EventRow
  events: EventRow[]
  milestones: MilestoneRow[]
  busy: boolean
  onCreateMilestone: (form: { event_id: string; name: string; occurs_at: string }) => Promise<boolean>
  onDelete: () => void
}) {
  const [milestoneName, setMilestoneName] = useState('')
  const [occursAt, setOccursAt] = useState('')

  async function submitMilestone(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    const created = await onCreateMilestone({
      event_id: event.id,
      name: milestoneName.trim(),
      occurs_at: fromDateTimeInput(occursAt),
    })
    if (created) {
      setMilestoneName('')
      setOccursAt('')
    }
  }

  const parent = event.parent_event_id ? events.find((item) => item.id === event.parent_event_id) : undefined

  return (
    <article className="event-card">
      <div className="event-card-heading">
        <div>
          <span className="eyebrow">{parent ? `DENTRO DE ${parent.name}` : 'EVENTO'}</span>
          <h3>{event.name}</h3>
          <p>{formatDateTime(event.starts_at)} — {formatDateTime(event.ends_at)}</p>
        </div>
        <button className="icon-button" aria-label={`Eliminar ${event.name}`} onClick={onDelete} type="button">×</button>
      </div>
      <div className="milestone-list">
        {milestones.map((milestone) => (
          <div className="milestone-row" key={milestone.id}>
            <span className="agenda-dot gold" />
            <strong>{milestone.name}</strong>
            <span>{formatDateTime(milestone.occurs_at)}</span>
          </div>
        ))}
      </div>
      <form className="milestone-form" onSubmit={(formEvent) => void submitMilestone(formEvent)}>
        <input
          aria-label="Nombre del hito"
          maxLength={160}
          onChange={(formEvent) => setMilestoneName(formEvent.target.value)}
          placeholder="Nombre del hito"
          required
          value={milestoneName}
        />
        <input
          aria-label="Fecha y hora del hito"
          onChange={(formEvent) => setOccursAt(formEvent.target.value)}
          required
          type="datetime-local"
          value={occursAt}
        />
        <button className="secondary-button" disabled={busy || !occursAt || !milestoneName.trim()} type="submit">
          Añadir hito
        </button>
      </form>
    </article>
  )
}

function SubjectsScreen({
  subjects,
  busy,
  onCreate,
  onDelete,
}: {
  subjects: SubjectRow[]
  busy: boolean
  onCreate: (form: { name: string; color: string }) => Promise<boolean>
  onDelete: (subject: SubjectRow) => void
}) {
  const [name, setName] = useState('')
  const [color, setColor] = useState('#56E0D0')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (await onCreate({ name: name.trim(), color })) setName('')
  }

  return (
    <div className="page-content">
      <section className="panel form-panel">
        <PanelHeading title="Agregar materia" />
        <form className="inline-form" onSubmit={(event) => void submit(event)}>
          <label className="grow">
            Nombre
            <input maxLength={100} onChange={(event) => setName(event.target.value)} required value={name} />
          </label>
          <label className="color-field">
            Color
            <input aria-label="Color de la materia" onChange={(event) => setColor(event.target.value)} type="color" value={color} />
          </label>
          <button className="primary-button align-end" disabled={busy || !name.trim()} type="submit">
            Agregar
          </button>
        </form>
      </section>
      <section className="panel">
        <PanelHeading title="Tus materias" count={subjects.length} />
        {subjects.length ? (
          <div className="subject-list">
            {subjects.map((subject) => (
              <div className="subject-row" key={subject.id}>
                <span className="subject-swatch" style={{ backgroundColor: subject.color }} />
                <strong>{subject.name}</strong>
                <button className="text-button danger-text" onClick={() => onDelete(subject)} type="button">
                  Eliminar
                </button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="Agrega tu primera materia" detail="Podrás asignarla a tareas y distinguirla por color." />
        )}
      </section>
    </div>
  )
}

function CalendarScreen({
  tasks,
  events,
  milestones,
  subjects,
}: {
  tasks: TaskRow[]
  events: EventRow[]
  milestones: MilestoneRow[]
  subjects: SubjectRow[]
}) {
  const [monthKey, setMonthKey] = useState(currentMonthKey)
  const [year, month] = monthKey.split('-').map(Number)
  const firstDay = new Date(Date.UTC(year, month - 1, 1))
  firstDay.setUTCDate(firstDay.getUTCDate() - ((firstDay.getUTCDay() + 6) % 7))
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(firstDay)
    day.setUTCDate(firstDay.getUTCDate() + index)
    return day
  })
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]))
  const eventById = new Map(events.map((event) => [event.id, event]))
  const monthTitle = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, 1)))

  function changeMonth(amount: number) {
    const next = new Date(Date.UTC(year, month - 1 + amount, 1))
    setMonthKey(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`)
  }

  return (
    <div className="page-content">
      <section className="panel calendar-panel">
        <div className="calendar-toolbar">
          <div>
            <span className="eyebrow">VISTA MENSUAL</span>
            <h2 className="month-title">{monthTitle}</h2>
          </div>
          <div className="calendar-controls">
            <button className="secondary-button" onClick={() => changeMonth(-1)} type="button">Anterior</button>
            <button className="secondary-button" onClick={() => setMonthKey(currentMonthKey())} type="button">Hoy</button>
            <button className="secondary-button" onClick={() => changeMonth(1)} type="button">Siguiente</button>
          </div>
        </div>
        <div className="calendar-grid">
          {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((day) => (
            <div className="calendar-weekday" key={day}>{day}</div>
          ))}
          {days.map((day) => {
            const key = day.toISOString().slice(0, 10)
            const dayEvents = events.filter((event) => dateKey(event.starts_at) <= key && dateKey(event.ends_at) >= key)
            const dayMilestones = milestones.filter((item) => dateKey(item.occurs_at) === key)
            const dayTasks = tasks.filter(
              (task) => task.due_at && dateKey(task.due_at) === key && task.status !== 'cancelled',
            )
            return (
              <div
                className={`calendar-day${key.startsWith(monthKey) ? '' : ' outside-month'}${key === currentDateKey() ? ' is-today' : ''}`}
                key={key}
              >
                <span className="day-number">{day.getUTCDate()}</span>
                <div className="day-items">
                  {dayEvents.map((event) => (
                    <span className="calendar-entry event-entry" key={`event-${event.id}`} title={event.name}>
                      {event.name}
                    </span>
                  ))}
                  {dayMilestones.map((item) => (
                    <span
                      className="calendar-entry milestone-entry"
                      key={`milestone-${item.id}`}
                      title={`${eventById.get(item.event_id)?.name ?? 'Evento'}: ${item.name}`}
                    >
                      {item.name}
                    </span>
                  ))}
                  {dayTasks.map((task) => {
                    const subject = task.subject_id ? subjectById.get(task.subject_id) : undefined
                    return (
                      <span
                        className="calendar-entry task-entry"
                        key={`task-${task.id}`}
                        style={subject ? { borderLeftColor: subject.color } : undefined}
                        title={`${task.name}${subject ? ` · ${subject.name}` : ''}`}
                      >
                        {task.name}
                      </span>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
        <div className="calendar-legend">
          <span><i className="legend-dot event-dot" />Eventos</span>
          <span><i className="legend-dot milestone-dot" />Hitos</span>
          <span><i className="legend-dot task-dot" />Tareas por materia</span>
        </div>
      </section>
    </div>
  )
}

function TaskRowView({
  task,
  subject,
  busy,
  onToggle,
  onDelete,
}: {
  task: TaskRow
  subject?: SubjectRow
  busy: boolean
  onToggle: () => void
  onDelete?: () => void
}) {
  const isComplete = task.status === 'completed'
  const lateCompletion = isComplete && task.due_at && task.completed_at && task.completed_at > task.due_at
  const overdue = !isComplete && task.due_at && new Date(task.due_at).getTime() < Date.now()

  return (
    <div className={`task-row${isComplete ? ' is-complete' : ''}`}>
      <button
        aria-label={isComplete ? `Reabrir ${task.name}` : `Completar ${task.name}`}
        className={`check-button${isComplete ? ' checked' : ''}`}
        disabled={busy}
        onClick={onToggle}
        type="button"
      >
        {isComplete ? '✓' : ''}
      </button>
      <div className="task-main">
        <strong>{task.name}</strong>
        {task.description && <p>{task.description}</p>}
        <div className="task-meta">
          {subject && <span className="subject-tag"><i style={{ backgroundColor: subject.color }} />{subject.name}</span>}
          <span className={overdue || lateCompletion ? 'late-label' : ''}>
            {formatDateTime(task.due_at)}
          </span>
          {lateCompletion && <span className="status-pill late-label">Completada tarde</span>}
          {overdue && <span className="status-pill late-label">Vencida</span>}
        </div>
      </div>
      {onDelete && (
        <button className="icon-button" aria-label={`Eliminar ${task.name}`} onClick={onDelete} type="button">×</button>
      )}
    </div>
  )
}

function PanelHeading({ title, count }: { title: string; count?: number }) {
  return (
    <div className="panel-heading">
      <h2>{title}</h2>
      {count !== undefined && <span className="count-badge">{count}</span>}
    </div>
  )
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">—</span>
      <strong>{title}</strong>
      <p>{detail}</p>
    </div>
  )
}

function compareTaskPriority(a: TaskRow, b: TaskRow) {
  const subjectPriority = Number(Boolean(b.subject_id)) - Number(Boolean(a.subject_id))
  if (subjectPriority !== 0) return subjectPriority
  return (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999')
}
