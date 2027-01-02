import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import {
  AnimatePresence,
  LazyMotion,
  MotionConfig,
  domAnimation,
  m as motion,
  useReducedMotion,
} from 'motion/react'
import type { Session } from '@supabase/supabase-js'
import { APP_TIME_ZONE, currentDateKey, currentMonthKey, dateKey, formatDate, formatDateTime, fromDateTimeInput, setAppTimeZone, toDateTimeInput } from './lib/dates'
import { clearNetworkFailure, createSupabaseClient, takeNetworkFailure } from './lib/supabase'
import {
  buildEventMutationPayload,
  describeEventMutationError,
  validateAndBuildEventDates,
} from './lib/eventSchedule'
import { applyTheme, getStoredTheme, type ThemeId } from './themes'
import type {
  EventRow,
  GoalRow,
  GoalStepRow,
  WishlistItemRow,
  TaskTimeSessionRow,
  MilestoneRow,
  ProjectPhaseRow,
  ProjectRow,
  ProjectStatus,
  ReminderRow,
  StudyFileRow,
  SubjectRow,
  TaskRow,
} from './types/database'

const ProfileSettings = lazy(() => import('./components/ProfileSettings'))
const EconomyScreen = lazy(() => import('./components/EconomyScreen'))
const NotesScreen = lazy(() => import('./components/NotesScreen'))

type Screen = 'today' | 'calendar' | 'events' | 'subjects' | 'studyDetail' | 'goals' | 'wishlist' | 'statistics' | 'economy' | 'notes'
type StudyContext = { kind: 'subject'; subjectId: string } | { kind: 'general' }
type ProjectForm = Pick<ProjectRow, 'name' | 'description' | 'due_at' | 'status'>
type ProjectPhaseForm = Pick<ProjectPhaseRow, 'name' | 'due_at' | 'status'>
type GoalForm = Pick<GoalRow, 'name' | 'description' | 'due_on'>
type GoalStepForm = Pick<GoalStepRow, 'name' | 'due_on' | 'completed'>
type WishlistForm = Pick<WishlistItemRow, 'name' | 'price' | 'url' | 'priority' | 'purchased'>
type EventTaskForm = Pick<TaskRow, 'name' | 'description' | 'due_at' | 'subject_id' | 'event_id'>
type DayEventForm = Pick<EventRow, 'name' | 'starts_at' | 'ends_at'> &
  Partial<Pick<EventRow, 'is_all_day'>>
type StudyFileUpload = Pick<
  StudyFileRow,
  'subject_id' | 'task_id' | 'display_name' | 'object_path' | 'content_type' | 'size_bytes'
>
const STUDY_FILES_BUCKET = 'study-files'
const PROFILE_AVATARS_BUCKET = 'profile-avatars'
const MAX_STUDY_FILE_SIZE = 10 * 1024 * 1024
const DAY_HOUR_HEIGHT = 58
const ANIMATIONS_STORAGE_KEY = 'high-spects-animations'
const ALLOWED_STUDY_FILE_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])

function getStoredAnimationsPreference() {
  let enabled = true
  try {
    enabled = localStorage.getItem(ANIMATIONS_STORAGE_KEY) !== 'false'
  } catch {
    enabled = true
  }
  document.documentElement.dataset.animations = enabled ? 'on' : 'off'
  return enabled
}

function applyAnimationsPreference(enabled: boolean) {
  document.documentElement.dataset.animations = enabled ? 'on' : 'off'
  try {
    localStorage.setItem(ANIMATIONS_STORAGE_KEY, String(enabled))
  } catch {
    return
  }
}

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

type NavigationSection = {
  id: string
  label: string
  icon: NavigationIconName
  screen?: Screen
  disabled?: boolean
}

const navigation: NavigationSection[] = [
  { id: 'today', label: 'Hoy', icon: 'today', screen: 'today' },
  {
    id: 'calendar',
    label: 'Calendario',
    icon: 'calendar',
    screen: 'calendar',
  },
  {
    id: 'studies',
    label: 'Estudios',
    icon: 'studies',
    screen: 'subjects',
  },
  { id: 'goals', label: 'Metas', icon: 'goals', screen: 'goals' },
  { id: 'wishlist', label: 'Lista de deseos', icon: 'notes', screen: 'wishlist' },
  { id: 'statistics', label: 'Estadísticas', icon: 'statistics', screen: 'statistics' },
  { id: 'economy', label: 'Economía', icon: 'economy', screen: 'economy' },
  { id: 'notes', label: 'Notas', icon: 'notes', screen: 'notes' },
]

type NavigationIconName =
  | 'today'
  | 'calendar'
  | 'tasks'
  | 'studies'
  | 'goals'
  | 'economy'
  | 'notes'
  | 'statistics'
  | 'collapse'
  | 'expand'
  | 'signout'

const screenTitles: Record<Screen, string> = {
  today: 'Hoy',
  calendar: 'Calendario',
  events: 'Eventos',
  subjects: 'Estudios',
  studyDetail: 'Estudios',
  goals: 'Metas',
  wishlist: 'Lista de deseos',
  statistics: 'Estadísticas',
  economy: 'Economía',
  notes: 'Notas',
}

function getStoredSidebarCollapsed() {
  try {
    return localStorage.getItem('high-spects-sidebar-collapsed') === 'true'
  } catch {
    return false
  }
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
  const [studyContext, setStudyContext] = useState<StudyContext | null>(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(getStoredSidebarCollapsed)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [subjects, setSubjects] = useState<SubjectRow[]>([])
  const [events, setEvents] = useState<EventRow[]>([])
  const [milestones, setMilestones] = useState<MilestoneRow[]>([])
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [reminders, setReminders] = useState<ReminderRow[]>([])
  const [reminderTableReady, setReminderTableReady] = useState<boolean | null>(null)
  const [projects, setProjects] = useState<ProjectRow[]>([])
  const [projectPhases, setProjectPhases] = useState<ProjectPhaseRow[]>([])
  const [goals, setGoals] = useState<GoalRow[]>([])
  const [goalSteps, setGoalSteps] = useState<GoalStepRow[]>([])
  const [goalsReady, setGoalsReady] = useState<boolean | null>(null)
  const [wishlist, setWishlist] = useState<WishlistItemRow[]>([])
  const [wishlistReady, setWishlistReady] = useState<boolean | null>(null)
  const [timeSessions, setTimeSessions] = useState<TaskTimeSessionRow[]>([])
  const [timeSessionsReady, setTimeSessionsReady] = useState<boolean | null>(null)
  const [projectPhasesReady, setProjectPhasesReady] = useState<boolean | null>(null)
  const [studyFiles, setStudyFiles] = useState<StudyFileRow[]>([])
  const [studyDataReady, setStudyDataReady] = useState<boolean | null>(null)
  const [theme, setTheme] = useState<ThemeId>(getStoredTheme)
  const [themeSaving, setThemeSaving] = useState(false)
  const [profileDisplayName, setProfileDisplayName] = useState('')
  const [profileAvatarPath, setProfileAvatarPath] = useState<string | null>(null)
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null)
  const [profileSettingsReady, setProfileSettingsReady] = useState<boolean | null>(null)
  const [profileSettingsError, setProfileSettingsError] = useState('')
  const [timeZone, setTimeZone] = useState(APP_TIME_ZONE)
  const [animationsEnabled, setAnimationsEnabled] = useState(getStoredAnimationsPreference)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem('high-spects-sidebar-collapsed', String(sidebarCollapsed))
    } catch {
      // The sidebar can still be used when browser storage is unavailable.
    }
  }, [sidebarCollapsed])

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

      const { data: reminderData, error: reminderError } = await supabase
        .from('reminders')
        .select('*')
        .order('remind_at')
      if (reminderError) {
        setReminders([])
        setReminderTableReady(false)
        const failure = describeSupabaseFailure(
          new Error(reminderError.message),
          'No se pudieron cargar los recordatorios.',
        )
        setError(`No se pudieron cargar los recordatorios: ${failure.message}`)
        if (failure.retryable) setRetryAction(() => refreshData)
      } else {
        setReminders(reminderData ?? [])
        setReminderTableReady(true)
      }

      const [projectResult, studyFileResult] = await Promise.all([
        supabase.from('projects').select('*').order('due_at', { nullsFirst: false }),
        supabase.from('study_files').select('*').order('created_at', { ascending: false }),
      ])
      const studyFailure = projectResult.error ?? studyFileResult.error
      if (studyFailure) {
        setProjects([])
        setProjectPhases([])
        setProjectPhasesReady(false)
        setStudyFiles([])
        setStudyDataReady(false)
        const failure = describeSupabaseFailure(
          new Error(studyFailure.message),
          'No se pudieron cargar los proyectos y archivos.',
        )
        setError(`No se pudieron cargar Estudios: ${failure.message}`)
        if (failure.retryable) setRetryAction(() => refreshData)
      } else {
        setProjects(projectResult.data ?? [])
        setStudyFiles(studyFileResult.data ?? [])
        setStudyDataReady(true)

        const { data: phaseData, error: phaseError } = await supabase
          .from('project_phases')
          .select('*')
          .order('due_at', { nullsFirst: false })
        if (phaseError) {
          setProjectPhases([])
          setProjectPhasesReady(false)
          const failure = describeSupabaseFailure(
            new Error(phaseError.message),
            'No se pudieron cargar las fases de los proyectos.',
          )
          setError(`No se pudieron cargar las fases: ${failure.message}`)
          if (failure.retryable) setRetryAction(() => refreshData)
        } else {
          setProjectPhases(phaseData ?? [])
          setProjectPhasesReady(true)
        }
      }
      const [goalResult, goalStepResult] = await Promise.all([
        supabase.from('goals').select('*').order('due_on', { nullsFirst: false }),
        supabase.from('goal_steps').select('*').order('due_on', { nullsFirst: false }),
      ])
      const goalFailure = goalResult.error ?? goalStepResult.error
      if (goalFailure) {
        setGoals([])
        setGoalSteps([])
        setGoalsReady(false)
        setError(`No se pudieron cargar las metas: ${goalFailure.message}`)
      } else {
        setGoals(goalResult.data ?? [])
        setGoalSteps(goalStepResult.data ?? [])
        setGoalsReady(true)
      }
      const { data: wishlistData, error: wishlistError } = await supabase
        .from('wishlist_items').select('*').order('purchased').order('priority', { ascending: false })
      if (wishlistError) {
        setWishlist([])
        setWishlistReady(false)
        setError(`No se pudo cargar la lista de deseos: ${wishlistError.message}`)
      } else {
        setWishlist(wishlistData ?? [])
        setWishlistReady(true)
      }
      const { data: timeSessionData, error: timeSessionError } = await supabase
        .from('task_time_sessions').select('*').order('started_at', { ascending: false })
      if (timeSessionError) {
        setTimeSessions([])
        setTimeSessionsReady(false)
      } else {
        setTimeSessions(timeSessionData ?? [])
        setTimeSessionsReady(true)
      }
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
      setReminders([])
      setReminderTableReady(null)
      setProjects([])
      setProjectPhases([])
      setProjectPhasesReady(null)
      setGoals([])
      setGoalSteps([])
      setGoalsReady(null)
      setWishlist([])
      setWishlistReady(null)
      setTimeSessions([])
      setTimeSessionsReady(null)
      setStudyFiles([])
      setStudyDataReady(null)
      setSettingsOpen(false)
      setProfileDisplayName('')
      setProfileAvatarPath(null)
      setProfileAvatarUrl(null)
      setProfileSettingsReady(null)
      setProfileSettingsError('')
      return
    }
    void refreshData()
  }, [session, refreshData])

  useEffect(() => {
    if (!session) return
    const userId = session.user.id
    let active = true

    async function syncTheme() {
      clearNetworkFailure()
      try {
        const { data, error: selectError } = await supabase
          .from('profiles')
          .select('theme_id')
          .eq('id', userId)
          .maybeSingle()
        if (selectError) throw new Error(selectError.message)

        const selectedTheme = data?.theme_id ?? getStoredTheme()
        if (!data) {
          const { error: insertError } = await supabase
            .from('profiles')
            .upsert({ id: userId, theme_id: selectedTheme })
          if (insertError) throw new Error(insertError.message)
        }

        if (active) {
          setTheme(selectedTheme)
          applyTheme(selectedTheme)
        }

        const { data: settingsData, error: settingsError } = await supabase
          .from('profiles')
          .select('display_name, avatar_path, animations_enabled, time_zone')
          .eq('id', userId)
          .maybeSingle()
        if (settingsError) throw new Error(settingsError.message)
        if (!settingsData) throw new Error('No se encontró el perfil del usuario.')
        const selectedAnimations = settingsData.animations_enabled
        if (active) {
          setProfileDisplayName(settingsData.display_name ?? '')
          setProfileAvatarPath(settingsData.avatar_path)
          setProfileAvatarUrl(null)
          setAnimationsEnabled(selectedAnimations)
          applyAnimationsPreference(selectedAnimations)
          setTimeZone(settingsData.time_zone)
          setAppTimeZone(settingsData.time_zone)
          setProfileSettingsReady(true)
          setProfileSettingsError('')
        }
        if (settingsData.avatar_path) {
          const { data: avatarData, error: avatarError } = await supabase.storage
            .from(PROFILE_AVATARS_BUCKET)
            .createSignedUrl(settingsData.avatar_path, 86400)
          if (avatarError) throw new Error(avatarError.message)
          if (active) setProfileAvatarUrl(avatarData.signedUrl)
        }
      } catch (cause) {
        if (!active) return
        const failure = describeSupabaseFailure(cause, 'No se pudieron cargar tus preferencias de perfil.')
        setProfileSettingsReady(false)
        setProfileSettingsError(failure.message)
        setError(`No se pudieron cargar tus ajustes: ${failure.message}`)
        if (failure.retryable) setRetryAction(() => () => void syncTheme())
      }
    }

    void syncTheme()
    return () => {
      active = false
    }
  }, [session, supabase])

  async function updateTheme(nextTheme: ThemeId) {
    if (!session) return
    setTheme(nextTheme)
    applyTheme(nextTheme)
    setError('')
    setRetryAction(null)
    setThemeSaving(true)
    clearNetworkFailure()
    try {
      const { error: updateError } = await supabase.from('profiles').upsert({
        id: session.user.id,
        theme_id: nextTheme,
        updated_at: new Date().toISOString(),
      })
      if (updateError) throw new Error(updateError.message)
      setProfileSettingsError('')
    } catch (cause) {
      const failure = describeSupabaseFailure(cause, 'No se pudo guardar tu tema.')
      setProfileSettingsError(failure.message)
      setError(failure.message)
      if (failure.retryable) setRetryAction(() => () => void updateTheme(nextTheme))
    } finally {
      setThemeSaving(false)
    }
  }

  async function saveProfileSettings(nextName: string | null, nextAnimations: boolean) {
    if (!session) return 'No hay una sesión activa.'
    setError('')
    setProfileSettingsError('')
    setRetryAction(null)
    clearNetworkFailure()
    try {
      const { error: updateError } = await supabase.from('profiles').upsert({
        id: session.user.id,
        theme_id: theme,
        display_name: nextName,
        animations_enabled: nextAnimations,
        updated_at: new Date().toISOString(),
      })
      if (updateError) throw new Error(updateError.message)
      setProfileDisplayName(nextName ?? '')
      setAnimationsEnabled(nextAnimations)
      applyAnimationsPreference(nextAnimations)
      setProfileSettingsReady(true)
      return null
    } catch (cause) {
      const failure = describeSupabaseFailure(cause, 'No se pudieron guardar tus ajustes.')
      setProfileSettingsError(failure.message)
      setError(failure.message)
      if (failure.retryable) {
        setRetryAction(() => () => void saveProfileSettings(nextName, nextAnimations))
      }
      return failure.message
    }
  }

  async function saveTimeZone(nextTimeZone: string) {
    if (!session) return 'No hay una sesión activa.'
    try {
      const { error: updateError } = await supabase.from('profiles').upsert({
        id: session.user.id,
        theme_id: theme,
        time_zone: nextTimeZone,
        updated_at: new Date().toISOString(),
      })
      if (updateError) throw new Error(updateError.message)
      setTimeZone(nextTimeZone)
      setAppTimeZone(nextTimeZone)
      return null
    } catch (cause) {
      return cause instanceof Error ? cause.message : 'No se pudo guardar la zona horaria.'
    }
  }

  async function changePassword(password: string) {
    const { error: passwordError } = await supabase.auth.updateUser({ password })
    return passwordError?.message ?? null
  }

  async function exportUserData() {
    const queries = await Promise.all([
      supabase.from('subjects').select('*'), supabase.from('events').select('*'),
      supabase.from('milestones').select('*'), supabase.from('tasks').select('*'),
      supabase.from('reminders').select('*'), supabase.from('projects').select('*'),
      supabase.from('project_phases').select('*'), supabase.from('study_files').select('*'),
      supabase.from('goals').select('*'), supabase.from('goal_steps').select('*'),
      supabase.from('wishlist_items').select('*'), supabase.from('notes').select('*'),
      supabase.from('money_categories').select('*'), supabase.from('money_transactions').select('*'),
      supabase.from('monthly_budgets').select('*'),
    ])
    const failed = queries.find((result) => result.error)
    if (failed?.error) return failed.error.message
    const data = Object.fromEntries([
      'subjects', 'events', 'milestones', 'tasks', 'reminders', 'projects', 'project_phases',
      'study_files', 'goals', 'goal_steps', 'wishlist_items', 'notes', 'money_categories',
      'money_transactions', 'monthly_budgets',
    ].map((key, index) => [key, queries[index].data ?? []]))
    const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), data }, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `high-spects-export-${currentDateKey()}.json`
    link.click()
    URL.revokeObjectURL(link.href)
    return null
  }

  async function saveProfileAvatar(image: Blob) {
    if (!session) return 'No hay una sesión activa.'
    const ownerId = session.user.id
    const objectPath = `${ownerId}/${crypto.randomUUID()}.jpg`
    const oldPath = profileAvatarPath
    setError('')
    setProfileSettingsError('')
    setRetryAction(null)
    clearNetworkFailure()

    async function cleanupUploadedAvatar(message: string) {
      const { error: cleanupError } = await supabase.storage
        .from(PROFILE_AVATARS_BUCKET)
        .remove([objectPath])
      return cleanupError
        ? `${message} No se pudo limpiar la nueva foto: ${cleanupError.message}`
        : message
    }

    try {
      const { error: uploadError } = await supabase.storage
        .from(PROFILE_AVATARS_BUCKET)
        .upload(objectPath, image, { contentType: 'image/jpeg', upsert: false })
      if (uploadError) throw new Error(uploadError.message)

      const { data: signedData, error: signedError } = await supabase.storage
        .from(PROFILE_AVATARS_BUCKET)
        .createSignedUrl(objectPath, 86400)
      if (signedError) throw new Error(await cleanupUploadedAvatar(signedError.message))

      const { error: profileError } = await supabase.from('profiles').upsert({
        id: ownerId,
        theme_id: theme,
        avatar_path: objectPath,
        updated_at: new Date().toISOString(),
      })
      if (profileError) throw new Error(await cleanupUploadedAvatar(profileError.message))

      setProfileAvatarPath(objectPath)
      setProfileAvatarUrl(signedData.signedUrl)
      setProfileSettingsReady(true)
      if (oldPath) {
        const { error: oldFileError } = await supabase.storage
          .from(PROFILE_AVATARS_BUCKET)
          .remove([oldPath])
        if (oldFileError) {
          const warning = `La foto se actualizó, pero no se pudo borrar la anterior: ${oldFileError.message}`
          setProfileSettingsError(warning)
          setError(warning)
        }
      }
      return null
    } catch (cause) {
      const failure = describeSupabaseFailure(cause, 'No se pudo guardar la foto de perfil.')
      setProfileSettingsError(failure.message)
      setError(failure.message)
      if (failure.retryable) {
        setRetryAction(() => () => void saveProfileAvatar(image))
      }
      return failure.message
    }
  }

  async function runMutation(operation: () => PromiseLike<{ error: { message: string } | null }>) {
    setError('')
    setRetryAction(null)
    setBusy(true)
    clearNetworkFailure()
    try {
      const { error: mutationError } = await operation()
      if (mutationError) throw new Error(mutationError.message)
      await refreshData()
      return true
    } catch (cause) {
      const failure = describeSupabaseFailure(cause, 'No se pudo guardar el cambio.')
      setError(describeEventMutationError(failure.message))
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

  async function uploadStudyFile(form: StudyFileUpload, file: File) {
    return runMutation(async () => {
      const { error: storageError } = await supabase.storage
        .from(STUDY_FILES_BUCKET)
        .upload(form.object_path, file, { contentType: form.content_type, upsert: false })
      if (storageError) return { error: storageError }

      const { error: metadataError } = await supabase.from('study_files').insert(form)
      if (metadataError) {
        const { error: cleanupError } = await supabase.storage
          .from(STUDY_FILES_BUCKET)
          .remove([form.object_path])
        const message = cleanupError
          ? `${metadataError.message} No se pudo limpiar el archivo subido: ${cleanupError.message}`
          : metadataError.message
        return { error: { message } }
      }
      return { error: null }
    })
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
  const selectedSubject =
    studyContext?.kind === 'subject'
      ? subjects.find((subject) => subject.id === studyContext.subjectId)
      : undefined
  const selectedStudyTasks = tasks.filter((task) =>
    studyContext?.kind === 'subject'
      ? task.subject_id === studyContext.subjectId
      : studyContext?.kind === 'general' && task.subject_id === null,
  )
  const selectedStudyProjects = selectedSubject
    ? projects.filter((project) => project.subject_id === selectedSubject.id)
    : []
  const selectedStudyFiles = studyContext
    ? studyFiles.filter((file) =>
        studyContext.kind === 'subject'
          ? file.subject_id === studyContext.subjectId
          : file.subject_id === null,
      )
    : []
  const navigateTo = (nextScreen: Screen) => {
    if (nextScreen === 'subjects') setStudyContext(null)
    setScreen(nextScreen)
  }

  return (
    <LazyMotion features={domAnimation}>
    <MotionConfig reducedMotion={animationsEnabled ? 'user' : 'always'}>
    <div className={`app-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      <motion.aside
        className={`sidebar${sidebarCollapsed ? ' is-collapsed' : ''}`}
      >
        <div className="sidebar-header">
          <Brand />
          <motion.button
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Expandir menú' : 'Plegar menú'}
            className="sidebar-toggle"
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
            title={sidebarCollapsed ? 'Expandir menú' : 'Plegar menú'}
            type="button"
            whileTap={{ scale: 0.92 }}
          >
            <NavigationIcon name={sidebarCollapsed ? 'expand' : 'collapse'} />
          </motion.button>
        </div>
        <span className="nav-caption">ESPACIO PERSONAL</span>
        <Navigation active={screen} collapsed={sidebarCollapsed} onNavigate={navigateTo} />
        <div className="sidebar-bottom">
          <span className="user-chip">{profileDisplayName || session.user.email}</span>
        </div>
      </motion.aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <span className="eyebrow">{formatDate(new Date())}</span>
            <h1>{screenTitles[screen]}</h1>
          </div>
          <div className="topbar-meta">
            <span className="timezone-label">{APP_TIME_ZONE}</span>
            <button
              aria-haspopup="dialog"
              aria-label="Abrir ajustes del perfil"
              className="avatar"
              onClick={() => setSettingsOpen(true)}
              title={profileDisplayName || session.user.email || 'Ajustes'}
              type="button"
            >
              {profileAvatarUrl ? (
                <img alt="" className="avatar-image" src={profileAvatarUrl} />
              ) : (
                (profileDisplayName.trim()[0] ?? session.user.email?.[0] ?? 'U').toUpperCase()
              )}
            </button>
          </div>
        </header>

        {error && <ErrorNotice message={error} onRetry={retryAction} />}
        {loading && <div className="loading-line">Sincronizando con Supabase…</div>}

        <AnimatePresence mode="wait" initial={false}>
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          className="screen-transition"
          exit={{ opacity: 0, y: -4 }}
          initial={{ opacity: 0, y: 8 }}
          key={screen}
          transition={{ duration: 0.18, ease: 'easeOut' }}
        >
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
                () => supabase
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
            reminders={reminders}
            reminderTableReady={reminderTableReady}
            subjects={subjects}
            busy={busy}
            onShowEvents={() => navigateTo('events')}
            onCreateTask={(form) => runMutation(() => supabase.from('tasks').insert(form))}
            onUpdateTask={(taskId, form) =>
              runMutation(() => supabase.from('tasks').update(form).eq('id', taskId))
            }
            onToggleTask={(task) => {
              const completed = task.status !== 'completed'
              void runMutation(() =>
                supabase
                  .from('tasks')
                  .update({
                    status: completed ? 'completed' : 'pending',
                    completed_at: completed ? new Date().toISOString() : null,
                  })
                  .eq('id', task.id),
              )
            }}
            onDeleteTask={(task) => {
              if (window.confirm(`¿Eliminar la tarea “${task.name}”?`)) {
                void runMutation(() => supabase.from('tasks').delete().eq('id', task.id))
              }
            }}
            onCreateEvent={(form) => runMutation(() => supabase.from('events').insert(form))}
            onUpdateEvent={(eventId, form) =>
              runMutation(() => supabase.from('events').update(form).eq('id', eventId))
            }
            onDeleteEvent={(event) => {
              if (window.confirm(`¿Eliminar el evento “${event.name}”?`)) {
                void runMutation(() => supabase.from('events').delete().eq('id', event.id))
              }
            }}
            onCreateReminder={(form) =>
              runMutation(() => supabase.from('reminders').insert(form))
            }
            onUpdateReminder={(reminderId, form) =>
              runMutation(() => supabase.from('reminders').update(form).eq('id', reminderId))
            }
            onToggleReminder={(reminder) => {
              void runMutation(() =>
                supabase
                  .from('reminders')
                  .update({
                    completed_at: reminder.completed_at ? null : new Date().toISOString(),
                  })
                  .eq('id', reminder.id),
              )
            }}
            onDeleteReminder={(reminder) => {
              if (window.confirm('¿Eliminar este recordatorio?')) {
                void runMutation(() => supabase.from('reminders').delete().eq('id', reminder.id))
              }
            }}
          />
        )}
        {screen === 'events' && (
          <EventsScreen
            events={events}
            milestones={milestones}
            tasks={tasks}
            busy={busy}
            onCreateEvent={(form) => runMutation(() => supabase.from('events').insert(form))}
            onCreateTask={(form) => runMutation(() => supabase.from('tasks').insert(form))}
            onUpdateTask={(taskId, form) =>
              runMutation(() => supabase.from('tasks').update(form).eq('id', taskId))
            }
            onToggleTask={(task) => {
              const completed = task.status !== 'completed'
              void runMutation(() =>
                supabase
                  .from('tasks')
                  .update({
                    status: completed ? 'completed' : 'pending',
                    completed_at: completed ? new Date().toISOString() : null,
                  })
                  .eq('id', task.id),
              )
            }}
            onDeleteTask={(task) => {
              if (window.confirm(`¿Eliminar la tarea “${task.name}”?`)) {
                void runMutation(() => supabase.from('tasks').delete().eq('id', task.id))
              }
            }}
            onCreateMilestone={(form) => runMutation(() => supabase.from('milestones').insert(form))}
            onDeleteEvent={(event) => {
              if (window.confirm(`¿Eliminar el evento “${event.name}”?`)) {
                void runMutation(() => supabase.from('events').delete().eq('id', event.id))
              }
            }}
          />
        )}
        {screen === 'goals' && (
          <GoalsScreen
            goals={goals}
            steps={goalSteps}
            ready={goalsReady === true}
            busy={busy}
            onCreate={(form) => runMutation(() => supabase.from('goals').insert(form))}
            onUpdate={(id, form) => runMutation(() => supabase.from('goals').update({ ...form, updated_at: new Date().toISOString() }).eq('id', id))}
            onDelete={(goal) => {
              if (window.confirm(`¿Borrar la meta “${goal.name}” y sus pasos?`)) {
                void runMutation(() => supabase.from('goals').delete().eq('id', goal.id))
              }
            }}
            onCreateStep={(goalId, form) => runMutation(() => supabase.from('goal_steps').insert({ ...form, goal_id: goalId }))}
            onUpdateStep={(id, form) => runMutation(() => supabase.from('goal_steps').update({ ...form, updated_at: new Date().toISOString() }).eq('id', id))}
            onDeleteStep={(step) => {
              if (window.confirm(`¿Borrar el paso “${step.name}”?`)) {
                void runMutation(() => supabase.from('goal_steps').delete().eq('id', step.id))
              }
            }}
          />
        )}
        {screen === 'wishlist' && <WishlistScreen
          items={wishlist}
          ready={wishlistReady === true}
          busy={busy}
          onSave={(id, form) => runMutation(() => id
            ? supabase.from('wishlist_items').update({ ...form, updated_at: new Date().toISOString() }).eq('id', id)
            : supabase.from('wishlist_items').insert(form))}
          onDelete={(item) => { if (window.confirm(`¿Borrar “${item.name}” de tu lista?`)) void runMutation(() => supabase.from('wishlist_items').delete().eq('id', item.id)) }}
        />}
        {screen === 'statistics' && <StatisticsScreen tasks={tasks} sessions={timeSessions} />}
        {screen === 'subjects' && (
          <SubjectsScreen
            subjects={subjects}
            generalTaskCount={tasks.filter((task) => task.subject_id === null && task.status !== 'cancelled').length}
            busy={busy}
            onCreate={(form) => runMutation(() => supabase.from('subjects').insert(form))}
            onDelete={(subject) => {
              if (window.confirm(`¿Eliminar la materia “${subject.name}”?`)) {
                void runMutation(async () => {
                  const { data: linkedProjects, error: projectError } = await supabase
                    .from('projects')
                    .select('id')
                    .eq('subject_id', subject.id)
                  if (projectError) return { error: projectError }
                  if (linkedProjects.length) {
                    return { error: { message: 'Elimina primero los proyectos de esta materia.' } }
                  }
                  const { error: fileError } = await supabase
                    .from('study_files')
                    .update({ subject_id: null })
                    .eq('subject_id', subject.id)
                  if (fileError) return { error: fileError }
                  const { error: taskError } = await supabase
                    .from('tasks')
                    .update({ subject_id: null })
                    .eq('subject_id', subject.id)
                  if (taskError) return { error: taskError }
                  return supabase.from('subjects').delete().eq('id', subject.id)
                })
              }
            }}
            onOpenGeneral={() => {
              setStudyContext({ kind: 'general' })
              setScreen('studyDetail')
            }}
            onOpenSubject={(subject) => {
              setStudyContext({ kind: 'subject', subjectId: subject.id })
              setScreen('studyDetail')
            }}
          />
        )}
        {screen === 'studyDetail' && studyContext && (
          <StudyWorkspace
            key={studyContext.kind === 'general' ? 'general' : studyContext.subjectId}
            isGeneral={studyContext.kind === 'general'}
            subject={selectedSubject ?? null}
            tasks={selectedStudyTasks}
            projects={selectedStudyProjects}
            projectPhases={projectPhases}
            files={selectedStudyFiles}
            allTasks={tasks}
            events={events}
            busy={busy}
            studyDataReady={studyDataReady}
            projectPhasesReady={projectPhasesReady}
            timeSessions={timeSessions}
            timeSessionsReady={timeSessionsReady === true}
            supabase={supabase}
            userId={session.user.id}
            onBack={() => navigateTo('subjects')}
            onStartTimer={(taskId) => runMutation(() => supabase.from('task_time_sessions').insert({ task_id: taskId }))}
            onStopTimer={(sessionId) => runMutation(() => supabase.from('task_time_sessions').update({ ended_at: new Date().toISOString() }).eq('id', sessionId))}
            onCreateTask={(form) => runMutation(() => supabase.from('tasks').insert(form))}
            onToggleTask={(task) => {
              const completed = task.status !== 'completed'
              void runMutation(() =>
                supabase
                  .from('tasks')
                  .update({
                    status: completed ? 'completed' : 'pending',
                    completed_at: completed ? new Date().toISOString() : null,
                  })
                  .eq('id', task.id),
              )
            }}
            onDeleteTask={(task) => {
              if (window.confirm(`¿Eliminar la tarea “${task.name}”? Sus archivos adjuntos se conservarán en Estudios.`)) {
                void runMutation(async () => {
                  const { error: fileError } = await supabase
                    .from('study_files')
                    .update({ task_id: null })
                    .eq('task_id', task.id)
                  if (fileError) return { error: fileError }
                  return supabase.from('tasks').delete().eq('id', task.id)
                })
              }
            }}
            onCreateProject={(form) =>
              runMutation(() => supabase.from('projects').insert(form))
            }
            onUpdateProject={(projectId, form) =>
              runMutation(() =>
                supabase
                  .from('projects')
                  .update({ ...form, updated_at: new Date().toISOString() })
                  .eq('id', projectId),
              )
            }
            onToggleProject={(project) =>
              void runMutation(() =>
                supabase
                  .from('projects')
                  .update({
                    status: project.status === 'completed' ? 'pending' : 'completed',
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', project.id),
              )
            }
            onDeleteProject={(project) => {
              if (window.confirm(`¿Eliminar el proyecto “${project.name}”?`)) {
                void runMutation(() => supabase.from('projects').delete().eq('id', project.id))
              }
            }}
            onCreateProjectPhase={(projectId, form) =>
              runMutation(() =>
                supabase.from('project_phases').insert({ ...form, project_id: projectId }),
              )
            }
            onUpdateProjectPhase={(phaseId, form) =>
              runMutation(() =>
                supabase
                  .from('project_phases')
                  .update({ ...form, updated_at: new Date().toISOString() })
                  .eq('id', phaseId),
              )
            }
            onDeleteProjectPhase={(phase) => {
              if (window.confirm(`¿Eliminar la fase “${phase.name}”?`)) {
                void runMutation(() => supabase.from('project_phases').delete().eq('id', phase.id))
              }
            }}
            onUploadFile={uploadStudyFile}
            onDeleteFile={(file) => {
              if (window.confirm(`¿Borrar el archivo “${file.display_name}”?`)) {
                void runMutation(async () => {
                  const { error: storageError } = await supabase.storage
                    .from(STUDY_FILES_BUCKET)
                    .remove([file.object_path])
                  if (storageError) return { error: storageError }
                  return supabase.from('study_files').delete().eq('id', file.id)
                })
              }
            }}
          />
        )}
        {screen === 'economy' && (
          <Suspense fallback={<div className="loading-line">Abriendo Economía…</div>}>
            <EconomyScreen supabase={supabase} userId={session.user.id} />
          </Suspense>
        )}
        {screen === 'notes' && (
          <Suspense fallback={<div className="loading-line">Abriendo Notas…</div>}>
            <NotesScreen supabase={supabase} userId={session.user.id} />
          </Suspense>
        )}
        </motion.div>
        </AnimatePresence>
      </main>

      <nav className="mobile-nav" aria-label="Navegación principal">
        <Navigation active={screen} collapsed={false} onNavigate={navigateTo} />
      </nav>
    </div>
    {settingsOpen && (
      <Suspense fallback={<div className="settings-loading" role="status">Abriendo ajustes…</div>}>
        <ProfileSettings
          email={session.user.email ?? ''}
          displayName={profileDisplayName}
          avatarUrl={profileAvatarUrl}
          theme={theme}
          themeSaving={themeSaving}
          animationsEnabled={animationsEnabled}
          timeZone={timeZone}
          settingsReady={profileSettingsReady === true}
          settingsError={profileSettingsError}
          onClose={() => setSettingsOpen(false)}
          onThemeChange={(nextTheme) => void updateTheme(nextTheme)}
          onSaveProfile={saveProfileSettings}
          onSaveTimeZone={saveTimeZone}
          onChangePassword={changePassword}
          onExportData={exportUserData}
          onSaveAvatar={saveProfileAvatar}
          onSignOut={() => {
            if (!window.confirm('¿Quieres cerrar la sesión?')) return
            setSettingsOpen(false)
            void signOut()
          }}
        />
      </Suspense>
    )}
    </MotionConfig>
    </LazyMotion>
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
  collapsed,
  onNavigate,
}: {
  active: Screen
  collapsed: boolean
  onNavigate: (screen: Screen) => void
}) {
  return (
    <div className="nav-list">
      {navigation.map((section) => {
        const sectionActive =
          section.screen === active ||
          (section.id === 'studies' && active === 'studyDetail')

        return (
          <div className="nav-group" key={section.id}>
            <motion.button
              aria-current={sectionActive ? 'page' : undefined}
              aria-disabled={section.disabled || undefined}
              aria-label={section.label}
              className={`nav-item${sectionActive ? ' active' : ''}${section.disabled ? ' disabled' : ''}`}
              disabled={section.disabled}
              onClick={() => {
                if (section.screen) onNavigate(section.screen)
              }}
              title={collapsed ? section.label : section.disabled ? 'Disponible en una fase posterior' : undefined}
              type="button"
              whileTap={{ scale: 0.96 }}
            >
              <NavigationIcon name={section.icon} />
              <span className="nav-label">{section.label}</span>
              <span className="nav-indicator" />
            </motion.button>
          </div>
        )
      })}
    </div>
  )
}

function NavigationIcon({ name }: { name: NavigationIconName }) {
  const paths: Record<NavigationIconName, string> = {
    today: 'M12 3v2m0 14v2M5.64 5.64l1.42 1.42m9.88 9.88 1.42 1.42M3 12h2m14 0h2M5.64 18.36l1.42-1.42m9.88-9.88 1.42-1.42M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
    calendar: 'M8 3v3m8-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13H4V6a1 1 0 0 1 1-1Zm3 8h2m3 0h2m-7 4h2',
    tasks: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
    studies: 'M3 9 12 4l9 5-9 5-9-5Zm3 2.2v5.3c3.5 2.7 8.5 2.7 12 0v-5.3M21 9v6',
    goals: 'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5m-5 0 8-8m-4 0h4v4',
    economy: 'M3 6h18v12H3zM3 10h18m-6 4h3',
    notes: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
    statistics: 'M4 19V5m0 14h16M8 15v-4m4 4V7m4 8V9',
    collapse: 'M14 5 7 12l7 7M20 5v14',
    expand: 'M10 5l7 7-7 7M4 5v14',
    signout: 'M10 17l5-5-5-5m5 5H3m9-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7',
  }

  return (
    <svg
      aria-hidden="true"
      className="nav-icon"
      fill="none"
      focusable="false"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
      viewBox="0 0 24 24"
    >
      <path d={paths[name]} />
    </svg>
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
                    <span>{formatEventSchedule(event)}</span>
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

function TaskTimerPanel({
  tasks,
  sessions,
  busy,
  onStart,
  onStop,
}: {
  tasks: TaskRow[]
  sessions: TaskTimeSessionRow[]
  busy: boolean
  onStart: (taskId: string) => Promise<boolean>
  onStop: (sessionId: string) => Promise<boolean>
}) {
  const [selectedTaskId, setSelectedTaskId] = useState('')
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const running = sessions.find((session) => !session.ended_at)
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const formatDuration = (milliseconds: number) => {
    const total = Math.max(0, Math.floor(milliseconds / 1000))
    const hours = Math.floor(total / 3600)
    const minutes = Math.floor((total % 3600) / 60)
    const seconds = total % 60
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  const totals = tasks.map((task) => ({
    task,
    milliseconds: sessions.filter((session) => session.task_id === task.id).reduce((sum, session) =>
      sum + Math.max(0, new Date(session.ended_at ?? new Date(now).toISOString()).getTime() - new Date(session.started_at).getTime()), 0),
  })).filter((item) => item.milliseconds > 0).sort((a, b) => b.milliseconds - a.milliseconds)
  return <div className="task-timer-panel">
    {running ? <div className="task-timer-running"><strong>{taskById.get(running.task_id)?.name ?? 'Tarea'}</strong><output aria-live="off">{formatDuration(now - new Date(running.started_at).getTime())}</output><button className="primary-button" disabled={busy} onClick={() => void onStop(running.id)} type="button">Detener y guardar</button></div> : <div className="day-form-buttons"><label className="settings-field">Tarea<select onChange={(event) => setSelectedTaskId(event.target.value)} value={selectedTaskId}><option value="">Elige una tarea</option>{tasks.filter((task) => task.status !== 'completed').map((task) => <option key={task.id} value={task.id}>{task.name}</option>)}</select></label><button className="primary-button" disabled={busy || !selectedTaskId} onClick={() => void onStart(selectedTaskId)} type="button">Iniciar cronómetro</button></div>}
    {totals.length > 0 && <div className="task-time-totals">{totals.map(({ task, milliseconds }) => <div key={task.id}><span>{task.name}</span><strong>{formatDuration(milliseconds)}</strong></div>)}</div>}
  </div>
}

function TasksScreen({
  tasks,
  subjects,
  events,
  fixedSubjectId,
  busy,
  timeSessions,
  timeSessionsReady,
  onStartTimer,
  onStopTimer,
  onCreate,
  onToggle,
  onDelete,
}: {
  tasks: TaskRow[]
  subjects: SubjectRow[]
  events: EventRow[]
  fixedSubjectId: string | null
  busy: boolean
  timeSessions: TaskTimeSessionRow[]
  timeSessionsReady: boolean
  onStartTimer: (taskId: string) => Promise<boolean>
  onStopTimer: (sessionId: string) => Promise<boolean>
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
  const [eventId, setEventId] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const created = await onCreate({
      name: name.trim(),
      description: description.trim() || null,
      due_at: dueAt ? fromDateTimeInput(dueAt) : null,
      subject_id: fixedSubjectId,
      event_id: eventId || null,
    })
    if (created) {
      setName('')
      setDescription('')
      setDueAt('')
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
        <PanelHeading title="Tiempo por tarea" />
        {!timeSessionsReady ? <p className="study-setup-notice">Aplica <code>20270101030000_task_time_sessions.sql</code> para guardar sesiones.</p> : <TaskTimerPanel tasks={activeTasks} sessions={timeSessions} busy={busy} onStart={onStartTimer} onStop={onStopTimer} />}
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
  tasks,
  busy,
  onCreateEvent,
  onCreateTask,
  onUpdateTask,
  onToggleTask,
  onDeleteTask,
  onCreateMilestone,
  onDeleteEvent,
}: {
  events: EventRow[]
  milestones: MilestoneRow[]
  tasks: TaskRow[]
  busy: boolean
  onCreateEvent: (form: DayEventForm & { parent_event_id: string | null }) => Promise<boolean>
  onCreateTask: (form: EventTaskForm) => Promise<boolean>
  onUpdateTask: (taskId: string, form: EventTaskForm) => Promise<boolean>
  onToggleTask: (task: TaskRow) => void
  onDeleteTask: (task: TaskRow) => void
  onCreateMilestone: (form: { event_id: string; name: string; occurs_at: string }) => Promise<boolean>
  onDeleteEvent: (event: EventRow) => void
}) {
  const [name, setName] = useState('')
  const [startsAt, setStartsAt] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const [isAllDay, setIsAllDay] = useState(false)
  const [parentId, setParentId] = useState('')

  async function submitEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const dates = validateAndBuildEventDates(startsAt, endsAt, isAllDay)
    if ('error' in dates) {
      window.alert(dates.error)
      return
    }
    const created = await onCreateEvent({
      ...buildEventMutationPayload({
        name: name.trim(),
        ...dates,
        is_all_day: isAllDay,
      }),
      parent_event_id: parentId || null,
    })
    if (created) {
      setName('')
      setStartsAt('')
      setEndsAt('')
      setIsAllDay(false)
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
          <EventScheduleFields
            startsAt={startsAt}
            endsAt={endsAt}
            isAllDay={isAllDay}
            onStartsAtChange={setStartsAt}
            onEndsAtChange={setEndsAt}
            onAllDayChange={setIsAllDay}
          />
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
        <PanelHeading title="Eventos, tareas e hitos" count={events.length} />
        {events.length ? (
          <div className="event-list">
            {events.map((event) => (
              <EventCard
                event={event}
                events={events}
                milestones={milestones.filter((item) => item.event_id === event.id)}
                tasks={tasks.filter((task) => task.event_id === event.id && task.status !== 'cancelled')}
                busy={busy}
                key={event.id}
                onCreateTask={onCreateTask}
                onUpdateTask={onUpdateTask}
                onToggleTask={onToggleTask}
                onDeleteTask={onDeleteTask}
                onCreateMilestone={onCreateMilestone}
                onDelete={() => onDeleteEvent(event)}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="Sin eventos" detail="Crea un evento y agrega sus tareas e hitos." />
        )}
      </section>
    </div>
  )
}

function EventCard({
  event,
  events,
  milestones,
  tasks,
  busy,
  onCreateTask,
  onUpdateTask,
  onToggleTask,
  onDeleteTask,
  onCreateMilestone,
  onDelete,
}: {
  event: EventRow
  events: EventRow[]
  milestones: MilestoneRow[]
  tasks: TaskRow[]
  busy: boolean
  onCreateTask: (form: EventTaskForm) => Promise<boolean>
  onUpdateTask: (taskId: string, form: EventTaskForm) => Promise<boolean>
  onToggleTask: (task: TaskRow) => void
  onDeleteTask: (task: TaskRow) => void
  onCreateMilestone: (form: { event_id: string; name: string; occurs_at: string }) => Promise<boolean>
  onDelete: () => void
}) {
  const [milestoneName, setMilestoneName] = useState('')
  const [occursAt, setOccursAt] = useState('')
  const [taskName, setTaskName] = useState('')
  const [taskDescription, setTaskDescription] = useState('')
  const [taskDueAt, setTaskDueAt] = useState(() => toDateTimeInput(event.starts_at))
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null)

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

  async function submitTask(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    const task = tasks.find((item) => item.id === editingTaskId)
    const form: EventTaskForm = {
      name: taskName.trim(),
      description: taskDescription.trim() || null,
      due_at: taskDueAt ? fromDateTimeInput(taskDueAt) : null,
      subject_id: task?.subject_id ?? null,
      event_id: event.id,
    }
    const saved = editingTaskId
      ? await onUpdateTask(editingTaskId, form)
      : await onCreateTask(form)
    if (saved) {
      setEditingTaskId(null)
      setTaskName('')
      setTaskDescription('')
      setTaskDueAt(toDateTimeInput(event.starts_at))
    }
  }

  function editTask(task: TaskRow) {
    setEditingTaskId(task.id)
    setTaskName(task.name)
    setTaskDescription(task.description ?? '')
    setTaskDueAt(task.due_at ? toDateTimeInput(task.due_at) : '')
  }

  const parent = event.parent_event_id ? events.find((item) => item.id === event.parent_event_id) : undefined

  return (
    <article className="event-card">
      <div className="event-card-heading">
        <div>
          <span className="eyebrow">{parent ? `DENTRO DE ${parent.name}` : 'EVENTO'}</span>
          <h3>{event.name}</h3>
          <p>{formatEventSchedule(event)}</p>
        </div>
        <button className="icon-button" aria-label={`Eliminar ${event.name}`} onClick={onDelete} type="button">×</button>
      </div>
      <section className="event-associated-items">
        <h4>Tareas del evento</h4>
        {tasks.length ? (
          <div className="event-task-list">
            {tasks.map((task) => (
              <TaskRowView
                key={task.id}
                task={task}
                busy={busy}
                onToggle={() => onToggleTask(task)}
                onEdit={() => editTask(task)}
                onDelete={() => onDeleteTask(task)}
              />
            ))}
          </div>
        ) : (
          <p className="event-empty-list">Este evento todavía no tiene tareas.</p>
        )}
        <form className="event-task-form" onSubmit={(formEvent) => void submitTask(formEvent)}>
          <input
            aria-label="Nombre de la tarea del evento"
            maxLength={160}
            onChange={(formEvent) => setTaskName(formEvent.target.value)}
            placeholder="Nueva tarea"
            required
            value={taskName}
          />
          <input
            aria-label="Descripción de la tarea del evento"
            maxLength={500}
            onChange={(formEvent) => setTaskDescription(formEvent.target.value)}
            placeholder="Descripción (opcional)"
            value={taskDescription}
          />
          <input
            aria-label="Fecha y hora límite de la tarea del evento"
            onChange={(formEvent) => setTaskDueAt(formEvent.target.value)}
            type="datetime-local"
            value={taskDueAt}
          />
          <button className="secondary-button" disabled={busy || !taskName.trim()} type="submit">
            {editingTaskId ? 'Guardar tarea' : 'Añadir tarea'}
          </button>
          {editingTaskId && (
            <button
              className="text-button"
              disabled={busy}
              onClick={() => {
                setEditingTaskId(null)
                setTaskName('')
                setTaskDescription('')
                setTaskDueAt(toDateTimeInput(event.starts_at))
              }}
              type="button"
            >
              Cancelar edición
            </button>
          )}
        </form>
      </section>
      <section className="event-associated-items">
        <h4>Hitos / partes</h4>
        <div className="milestone-list">
          {milestones.map((milestone) => (
            <div className="milestone-row" key={milestone.id}>
              <span className="agenda-dot gold" />
              <strong>{milestone.name}</strong>
              <span>{formatDateTime(milestone.occurs_at)}</span>
            </div>
          ))}
        </div>
      </section>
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

function EventScheduleFields({
  startsAt,
  endsAt,
  isAllDay,
  onStartsAtChange,
  onEndsAtChange,
  onAllDayChange,
}: {
  startsAt: string
  endsAt: string
  isAllDay: boolean
  onStartsAtChange: (value: string) => void
  onEndsAtChange: (value: string) => void
  onAllDayChange: (value: boolean) => void
}) {
  return (
    <>
      <label className="event-all-day-toggle">
        <input checked={isAllDay} onChange={(event) => onAllDayChange(event.target.checked)} type="checkbox" />
        Todo el día
      </label>
      <label>
        {isAllDay ? 'Fecha de inicio' : 'Inicio'}
        <input
          onChange={(event) => onStartsAtChange(
            isAllDay ? `${event.target.value}T${startsAt.slice(11, 16) || '09:00'}` : event.target.value,
          )}
          required
          type={isAllDay ? 'date' : 'datetime-local'}
          value={isAllDay ? startsAt.slice(0, 10) : startsAt}
        />
      </label>
      <label>
        {isAllDay ? 'Fecha de fin' : 'Fin'}
        <input
          min={isAllDay ? startsAt.slice(0, 10) || undefined : startsAt || undefined}
          onChange={(event) => onEndsAtChange(
            isAllDay ? `${event.target.value}T${endsAt.slice(11, 16) || '10:00'}` : event.target.value,
          )}
          required
          type={isAllDay ? 'date' : 'datetime-local'}
          value={isAllDay ? endsAt.slice(0, 10) : endsAt}
        />
      </label>
    </>
  )
}

function formatEventSchedule(event: EventRow) {
  const startDateKey = dateKey(event.starts_at)
  const endDateKey = dateKey(event.ends_at)
  if (event.is_all_day) {
    const dateRange = startDateKey === endDateKey
      ? formatDate(new Date(`${startDateKey}T18:00:00.000Z`))
      : `${formatDate(new Date(`${startDateKey}T18:00:00.000Z`))} — ${formatDate(new Date(`${endDateKey}T18:00:00.000Z`))}`
    return `${dateRange} · Todo el día`
  }
  const timeRange = `${formatDateTime(event.starts_at)} — ${formatDateTime(event.ends_at)}`
  return startDateKey === endDateKey ? timeRange : `${timeRange} · Varios días`
}

function SubjectsScreen({
  subjects,
  generalTaskCount,
  busy,
  onCreate,
  onDelete,
  onOpenGeneral,
  onOpenSubject,
}: {
  subjects: SubjectRow[]
  generalTaskCount: number
  busy: boolean
  onCreate: (form: { name: string; color: string }) => Promise<boolean>
  onDelete: (subject: SubjectRow) => void
  onOpenGeneral: () => void
  onOpenSubject: (subject: SubjectRow) => void
}) {
  const [name, setName] = useState('')
  const [color, setColor] = useState(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim(),
  )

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
        <PanelHeading title="Estudios" count={subjects.length} />
        <button className="general-study-card" onClick={onOpenGeneral} type="button">
          <span className="general-study-mark">G</span>
          <span>
            <strong>General</strong>
            <small>{generalTaskCount} tareas sin materia</small>
          </span>
          <span aria-hidden="true">→</span>
        </button>
        <h3 className="subject-list-heading">Materias</h3>
        {subjects.length ? (
          <div className="subject-list">
            {subjects.map((subject) => (
              <div className="subject-row" key={subject.id}>
                <button className="subject-open" onClick={() => onOpenSubject(subject)} type="button">
                  <span className="subject-swatch" style={{ backgroundColor: subject.color }} />
                  <strong>{subject.name}</strong>
                  <span className="subject-open-label">Ver estudio →</span>
                </button>
                <button className="text-button danger-text" onClick={() => onDelete(subject)} type="button">
                  Eliminar
                </button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="Agrega tu primera materia" detail="Cada materia tendrá tareas, proyectos y archivos." />
        )}
      </section>
    </div>
  )
}

function StatisticsScreen({ tasks, sessions }: { tasks: TaskRow[]; sessions: TaskTimeSessionRow[] }) {
  const completed = tasks.filter((task) => task.status === 'completed')
  const onTime = completed.filter((task) => task.due_at && task.completed_at && task.completed_at <= task.due_at)
  const tracked = tasks.map((task) => ({
    taskId: task.id,
    milliseconds: sessions.filter((session) => session.task_id === task.id && session.ended_at).reduce((sum, session) =>
      sum + Math.max(0, new Date(session.ended_at!).getTime() - new Date(session.started_at).getTime()), 0),
  })).filter((item) => item.milliseconds > 0)
  const averageMs = tracked.length ? tracked.reduce((sum, item) => sum + item.milliseconds, 0) / tracked.length : 0
  const average = averageMs ? `${Math.floor(averageMs / 3600000)} h ${Math.round((averageMs % 3600000) / 60000)} min` : 'Sin sesiones'
  return <div className="page-content"><section className="panel"><PanelHeading title="Estadísticas" /><div className="statistics-grid">
    <article className="statistics-card"><span>Tareas completadas</span><strong>{completed.length}</strong><small>De {tasks.filter((task) => task.status !== 'cancelled').length} tareas activas o completadas</small></article>
    <article className="statistics-card"><span>Entregas a tiempo</span><strong>{onTime.length}</strong><small>Tareas completadas antes de su fecha límite</small></article>
    <article className="statistics-card"><span>Tiempo promedio por tarea</span><strong>{average}</strong><small>Promedio de {tracked.length} tareas con tiempo registrado</small></article>
  </div></section></div>
}

function WishlistScreen({
  items,
  ready,
  busy,
  onSave,
  onDelete,
}: {
  items: WishlistItemRow[]
  ready: boolean
  busy: boolean
  onSave: (id: string | null, form: WishlistForm) => Promise<boolean>
  onDelete: (item: WishlistItemRow) => void
}) {
  const [editing, setEditing] = useState<WishlistItemRow | null>(null)
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [url, setUrl] = useState('')
  const [priority, setPriority] = useState('3')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const saved = await onSave(editing?.id ?? null, { name: name.trim(), price: price ? Number(price) : null, url: url.trim() || null, priority: Number(priority), purchased: editing?.purchased ?? false })
    if (saved) { setEditing(null); setName(''); setPrice(''); setUrl(''); setPriority('3') }
  }
  if (!ready) return <section className="panel"><p className="study-setup-notice">Aplica la migración <code>20270101010000_wishlist.sql</code> para habilitar la lista.</p></section>
  return <div className="page-content">
    <section className="panel form-panel"><PanelHeading title={editing ? 'Editar deseo' : 'Agregar a deseos'} /><form className="form-grid" onSubmit={(event) => void submit(event)}>
      <label className="field-wide">Nombre<input maxLength={160} onChange={(event) => setName(event.target.value)} required value={name} /></label>
      <label>Precio <span className="optional">opcional</span><input min="0" onChange={(event) => setPrice(event.target.value)} step="0.01" type="number" value={price} /></label>
      <label>Prioridad<select onChange={(event) => setPriority(event.target.value)} value={priority}><option value="5">Muy alta</option><option value="4">Alta</option><option value="3">Media</option><option value="2">Baja</option><option value="1">Muy baja</option></select></label>
      <label className="field-wide">Enlace <span className="optional">opcional</span><input onChange={(event) => setUrl(event.target.value)} type="url" value={url} /></label>
      <div className="field-action day-form-buttons"><button className="primary-button" disabled={busy || !name.trim()} type="submit">{editing ? 'Guardar cambios' : 'Agregar deseo'}</button>{editing && <button className="secondary-button" onClick={() => { setEditing(null); setName(''); setPrice(''); setUrl(''); setPriority('3') }} type="button">Cancelar</button>}</div>
    </form></section>
    <section className="panel"><PanelHeading title="Lista de deseos" count={items.length} />{items.length ? <div className="phase-list">{items.map((item) => <article className="phase-card" key={item.id}>
      <label className="goal-step-check"><input checked={item.purchased} disabled={busy} onChange={(event) => void onSave(item.id, { name: item.name, price: item.price, url: item.url, priority: item.priority, purchased: event.target.checked })} type="checkbox" /><span className={item.purchased ? 'goal-step-done' : ''}>{item.name}</span></label>
      <div className="project-actions"><span>Prioridad {item.priority}/5</span>{item.price !== null && <span>{new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.price)}</span>}{item.url && <a href={item.url} rel="noreferrer" target="_blank">Abrir enlace</a>}<button className="text-button" disabled={busy} onClick={() => { setEditing(item); setName(item.name); setPrice(item.price?.toString() ?? ''); setUrl(item.url ?? ''); setPriority(String(item.priority)) }} type="button">Editar</button><button className="text-button danger-text" disabled={busy} onClick={() => onDelete(item)} type="button">Borrar</button></div>
    </article>)}</div> : <EmptyState title="Lista vacía" detail="Agrega algo que quieras recordar o comprar." />}</section>
  </div>
}

function GoalsScreen({
  goals,
  steps,
  ready,
  busy,
  onCreate,
  onUpdate,
  onDelete,
  onCreateStep,
  onUpdateStep,
  onDeleteStep,
}: {
  goals: GoalRow[]
  steps: GoalStepRow[]
  ready: boolean
  busy: boolean
  onCreate: (form: GoalForm) => Promise<boolean>
  onUpdate: (id: string, form: GoalForm) => Promise<boolean>
  onDelete: (goal: GoalRow) => void
  onCreateStep: (goalId: string, form: GoalStepForm) => Promise<boolean>
  onUpdateStep: (id: string, form: GoalStepForm) => Promise<boolean>
  onDeleteStep: (step: GoalStepRow) => void
}) {
  const [editing, setEditing] = useState<GoalRow | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [dueOn, setDueOn] = useState('')
  const [stepGoalId, setStepGoalId] = useState<string | null>(null)
  const [editingStep, setEditingStep] = useState<GoalStepRow | null>(null)
  const [stepName, setStepName] = useState('')
  const [stepDueOn, setStepDueOn] = useState('')

  function reset() {
    setEditing(null)
    setName('')
    setDescription('')
    setDueOn('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form: GoalForm = { name: name.trim(), description: description.trim() || null, due_on: dueOn || null }
    const saved = editing ? await onUpdate(editing.id, form) : await onCreate(form)
    if (saved) reset()
  }

  async function submitStep(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editingStep) {
      const saved = await onUpdateStep(editingStep.id, { name: stepName.trim(), due_on: stepDueOn || null, completed: editingStep.completed })
      if (saved) { setEditingStep(null); setStepName(''); setStepDueOn('') }
    } else if (stepGoalId) {
      const saved = await onCreateStep(stepGoalId, { name: stepName.trim(), due_on: stepDueOn || null, completed: false })
      if (saved) { setStepName(''); setStepDueOn('') }
    }
  }

  if (!ready) {
    return <section className="panel"><p className="study-setup-notice">Aplica la migración <code>20270101000000_goals.sql</code> para habilitar Metas.</p></section>
  }

  return (
    <div className="page-content">
      <section className="panel form-panel">
        <PanelHeading title={editing ? 'Editar meta' : 'Nueva meta'} />
        <form className="form-grid" onSubmit={(event) => void submit(event)}>
          <label className="field-wide">Nombre<input maxLength={160} onChange={(event) => setName(event.target.value)} required value={name} /></label>
          <label className="field-wide">Descripción<textarea onChange={(event) => setDescription(event.target.value)} rows={2} value={description} /></label>
          <label>Fecha límite<input onChange={(event) => setDueOn(event.target.value)} type="date" value={dueOn} /></label>
          <div className="field-action day-form-buttons">
            <button className="primary-button" disabled={busy || !name.trim()} type="submit">{busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear meta'}</button>
            {editing && <button className="secondary-button" onClick={reset} type="button">Cancelar</button>}
          </div>
        </form>
      </section>
      <section className="panel">
        <PanelHeading title="Metas" count={goals.length} />
        {goals.length ? <div className="project-list">{goals.map((goal) => {
          const goalItems = steps.filter((step) => step.goal_id === goal.id)
          const completed = goalItems.filter((step) => step.completed).length
          const progress = goalItems.length ? Math.round(completed / goalItems.length * 100) : 0
          return <article className="project-card" key={goal.id}>
            <div className="project-card-heading"><div><h3>{goal.name}</h3>{goal.description && <p>{goal.description}</p>}{goal.due_on && <span className="project-due">Fecha límite · {formatDate(new Date(`${goal.due_on}T12:00:00`))}</span>}</div></div>
            <div className="phase-progress-heading"><span>{completed} de {goalItems.length} pasos completados</span><strong>{progress}%</strong></div>
            <div aria-label={`Avance de ${goal.name}: ${progress}%`} aria-valuemax={100} aria-valuemin={0} aria-valuenow={progress} className="phase-progress" role="progressbar"><span style={{ width: `${progress}%` }} /></div>
            {goalItems.length > 0 && <div className="phase-list">{goalItems.map((step) => <article className="phase-card" key={step.id}>
              <div className="goal-step-main"><label className="goal-step-check"><input checked={step.completed} disabled={busy} onChange={(event) => void onUpdateStep(step.id, { name: step.name, due_on: step.due_on, completed: event.target.checked })} type="checkbox" /><span className={step.completed ? 'goal-step-done' : ''}>{step.name}</span></label>{step.due_on && <small>Fecha · {formatDate(new Date(`${step.due_on}T12:00:00`))}</small>}</div>
              <div className="project-actions"><button className="text-button" disabled={busy} onClick={() => { setEditingStep(step); setStepGoalId(goal.id); setStepName(step.name); setStepDueOn(step.due_on ?? '') }} type="button">Editar</button><button className="text-button danger-text" disabled={busy} onClick={() => onDeleteStep(step)} type="button">Borrar</button></div>
            </article>)}</div>}
            {stepGoalId === goal.id ? <form className="phase-form" onSubmit={(event) => void submitStep(event)}><label>{editingStep ? 'Editar paso' : 'Nuevo paso'}<input maxLength={160} onChange={(event) => setStepName(event.target.value)} required value={stepName} /></label><label>Fecha<input onChange={(event) => setStepDueOn(event.target.value)} type="date" value={stepDueOn} /></label><div className="phase-form-actions"><button className="secondary-button" disabled={busy || !stepName.trim()} type="submit">{editingStep ? 'Guardar paso' : 'Agregar paso'}</button><button className="text-button" onClick={() => { setStepGoalId(null); setEditingStep(null); setStepName(''); setStepDueOn('') }} type="button">Cancelar</button></div></form> : <button className="secondary-button" disabled={busy} onClick={() => { setStepGoalId(goal.id); setEditingStep(null); setStepName(''); setStepDueOn('') }} type="button">Agregar paso</button>}
            <div className="project-actions"><button className="secondary-button" disabled={busy} onClick={() => { setEditing(goal); setName(goal.name); setDescription(goal.description ?? ''); setDueOn(goal.due_on ?? '') }} type="button">Editar</button><button className="text-button danger-text" disabled={busy} onClick={() => onDelete(goal)} type="button">Borrar meta</button></div>
          </article>
        })}</div> : <EmptyState title="Sin metas" detail="Crea una meta y agrega pasos para seguir tu avance." />}
      </section>
    </div>
  )
}

function StudyWorkspace({
  subject,
  isGeneral,
  tasks,
  projects,
  projectPhases,
  files,
  allTasks,
  events,
  busy,
  studyDataReady,
  projectPhasesReady,
  timeSessions,
  timeSessionsReady,
  supabase,
  userId,
  onBack,
  onStartTimer,
  onStopTimer,
  onCreateTask,
  onToggleTask,
  onDeleteTask,
  onCreateProject,
  onUpdateProject,
  onToggleProject,
  onDeleteProject,
  onCreateProjectPhase,
  onUpdateProjectPhase,
  onDeleteProjectPhase,
  onUploadFile,
  onDeleteFile,
}: {
  subject: SubjectRow | null
  isGeneral: boolean
  tasks: TaskRow[]
  projects: ProjectRow[]
  projectPhases: ProjectPhaseRow[]
  files: StudyFileRow[]
  allTasks: TaskRow[]
  events: EventRow[]
  busy: boolean
  studyDataReady: boolean | null
  projectPhasesReady: boolean | null
  timeSessions: TaskTimeSessionRow[]
  timeSessionsReady: boolean
  supabase: ReturnType<typeof createSupabaseClient>
  userId: string
  onBack: () => void
  onStartTimer: (taskId: string) => Promise<boolean>
  onStopTimer: (sessionId: string) => Promise<boolean>
  onCreateTask: (form: {
    name: string
    description: string | null
    due_at: string | null
    subject_id: string | null
    event_id: string | null
  }) => Promise<boolean>
  onToggleTask: (task: TaskRow) => void
  onDeleteTask: (task: TaskRow) => void
  onCreateProject: (form: ProjectForm & { subject_id: string }) => Promise<boolean>
  onUpdateProject: (projectId: string, form: ProjectForm) => Promise<boolean>
  onToggleProject: (project: ProjectRow) => void
  onDeleteProject: (project: ProjectRow) => void
  onCreateProjectPhase: (projectId: string, form: ProjectPhaseForm) => Promise<boolean>
  onUpdateProjectPhase: (phaseId: string, form: ProjectPhaseForm) => Promise<boolean>
  onDeleteProjectPhase: (phase: ProjectPhaseRow) => void
  onUploadFile: (form: StudyFileUpload, file: File) => Promise<boolean>
  onDeleteFile: (file: StudyFileRow) => void
}) {
  const [activeTab, setActiveTab] = useState<'tasks' | 'projects' | 'files'>('tasks')

  if (!isGeneral && !subject) {
    return (
      <section className="panel">
        <p role="alert">Esta materia ya no está disponible.</p>
        <button className="secondary-button" onClick={onBack} type="button">Volver a Estudios</button>
      </section>
    )
  }

  const subjectId = subject?.id ?? null
  const tabs = isGeneral
    ? [{ id: 'tasks' as const, label: 'Tareas' }, { id: 'files' as const, label: 'Archivos' }]
    : [
        { id: 'tasks' as const, label: 'Tareas' },
        { id: 'projects' as const, label: 'Proyectos' },
        { id: 'files' as const, label: 'Archivos' },
      ]

  return (
    <div className="page-content study-workspace">
      <header className="study-heading">
        <button className="secondary-button" onClick={onBack} type="button">← Estudios</button>
        <div className="study-title">
          {subject && <span className="subject-swatch" style={{ backgroundColor: subject.color }} />}
          <div>
            <span className="eyebrow">{isGeneral ? 'TAREAS SIN MATERIA' : 'MATERIA'}</span>
            <h2>{isGeneral ? 'General' : subject?.name}</h2>
          </div>
        </div>
      </header>

      <div className="study-tabs" role="tablist" aria-label="Secciones de estudio">
        {tabs.map((tab) => (
          <button
            aria-selected={activeTab === tab.id}
            className={`study-tab${activeTab === tab.id ? ' active' : ''}`}
            id={`study-tab-${tab.id}`}
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            role="tab"
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </div>

      <section
        aria-labelledby={`study-tab-${activeTab}`}
        className="study-tab-panel"
        role="tabpanel"
      >
        {activeTab === 'tasks' && (
          <TasksScreen
            tasks={tasks}
            subjects={subject ? [subject] : []}
            events={events}
            fixedSubjectId={subjectId}
            busy={busy}
            timeSessions={timeSessions.filter((item) => tasks.some((task) => task.id === item.task_id))}
            timeSessionsReady={timeSessionsReady}
            onStartTimer={onStartTimer}
            onStopTimer={onStopTimer}
            onCreate={onCreateTask}
            onToggle={onToggleTask}
            onDelete={onDeleteTask}
          />
        )}
        {activeTab === 'projects' && subject && (
          <ProjectsPanel
            subjectId={subject.id}
            projects={projects}
            phases={projectPhases}
            busy={busy}
            ready={studyDataReady === true}
            phasesReady={projectPhasesReady === true}
            onCreate={onCreateProject}
            onUpdate={onUpdateProject}
            onToggle={onToggleProject}
            onDelete={onDeleteProject}
            onCreatePhase={onCreateProjectPhase}
            onUpdatePhase={onUpdateProjectPhase}
            onDeletePhase={onDeleteProjectPhase}
          />
        )}
        {activeTab === 'files' && (
          <FilesPanel
            subjectId={subjectId}
            tasks={tasks.filter((task) => task.status !== 'cancelled')}
            files={files}
            allTasks={allTasks}
            ready={studyDataReady === true}
            busy={busy}
            userId={userId}
            supabase={supabase}
            onUpload={onUploadFile}
            onDelete={onDeleteFile}
          />
        )}
      </section>
    </div>
  )
}

function ProjectsPanel({
  subjectId,
  projects,
  phases,
  busy,
  ready,
  phasesReady,
  onCreate,
  onUpdate,
  onToggle,
  onDelete,
  onCreatePhase,
  onUpdatePhase,
  onDeletePhase,
}: {
  subjectId: string
  projects: ProjectRow[]
  phases: ProjectPhaseRow[]
  busy: boolean
  ready: boolean
  phasesReady: boolean
  onCreate: (form: ProjectForm & { subject_id: string }) => Promise<boolean>
  onUpdate: (projectId: string, form: ProjectForm) => Promise<boolean>
  onToggle: (project: ProjectRow) => void
  onDelete: (project: ProjectRow) => void
  onCreatePhase: (projectId: string, form: ProjectPhaseForm) => Promise<boolean>
  onUpdatePhase: (phaseId: string, form: ProjectPhaseForm) => Promise<boolean>
  onDeletePhase: (phase: ProjectPhaseRow) => void
}) {
  const [editingProject, setEditingProject] = useState<ProjectRow | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [status, setStatus] = useState<ProjectStatus>('pending')

  function resetForm() {
    setEditingProject(null)
    setName('')
    setDescription('')
    setDueAt('')
    setStatus('pending')
  }

  function editProject(project: ProjectRow) {
    setEditingProject(project)
    setName(project.name)
    setDescription(project.description ?? '')
    setDueAt(project.due_at ? toDateTimeInput(project.due_at) : '')
    setStatus(project.status)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form: ProjectForm = {
      name: name.trim(),
      description: description.trim() || null,
      due_at: dueAt ? fromDateTimeInput(dueAt) : null,
      status,
    }
    const saved = editingProject
      ? await onUpdate(editingProject.id, form)
      : await onCreate({ ...form, subject_id: subjectId })
    if (saved) resetForm()
  }

  if (!ready) {
    return (
      <section className="panel">
        <p className="study-setup-notice">
          Aplica la migración <code>20261230230000_studies_projects_files.sql</code> para habilitar proyectos.
        </p>
      </section>
    )
  }

  return (
    <div className="page-content">
      <section className="panel form-panel">
        <PanelHeading title={editingProject ? 'Editar proyecto' : 'Nuevo proyecto'} />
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
            Fecha objetivo <span className="optional">opcional</span>
            <input onChange={(event) => setDueAt(event.target.value)} type="datetime-local" value={dueAt} />
          </label>
          <label>
            Estado
            <select onChange={(event) => setStatus(event.target.value as ProjectStatus)} value={status}>
              <option value="pending">Pendiente</option>
              <option value="in_progress">En progreso</option>
              <option value="completed">Completado</option>
            </select>
          </label>
          <div className="field-action day-form-buttons">
            <button className="primary-button" disabled={busy || !name.trim()} type="submit">
              {busy ? 'Guardando…' : editingProject ? 'Guardar cambios' : 'Crear proyecto'}
            </button>
            {editingProject && <button className="secondary-button" onClick={resetForm} type="button">Cancelar</button>}
          </div>
        </form>
      </section>
      <section className="panel">
        <PanelHeading title="Proyectos" count={projects.length} />
        {projects.length ? (
          <div className="project-list">
            {projects.map((project) => (
              <article className="project-card" key={project.id}>
                <div className="project-card-heading">
                  <div>
                    <span className={`project-status status-${project.status}`}>
                      {project.status === 'completed' ? 'Completado' : project.status === 'in_progress' ? 'En progreso' : 'Pendiente'}
                    </span>
                    <h3>{project.name}</h3>
                    {project.description && <p>{project.description}</p>}
                    {project.due_at && <span className="project-due">Objetivo · {formatDateTime(project.due_at)}</span>}
                  </div>
                </div>
                <div className="project-actions">
                  <button className="secondary-button" disabled={busy} onClick={() => onToggle(project)} type="button">
                    {project.status === 'completed' ? 'Reabrir' : 'Completar'}
                  </button>
                  <button className="secondary-button" disabled={busy} onClick={() => editProject(project)} type="button">Editar</button>
                  <button className="text-button danger-text" disabled={busy} onClick={() => onDelete(project)} type="button">Borrar</button>
                </div>
                <ProjectPhases
                  project={project}
                  phases={phases.filter((phase) => phase.project_id === project.id)}
                  busy={busy}
                  ready={phasesReady}
                  onCreate={onCreatePhase}
                  onUpdate={onUpdatePhase}
                  onDelete={onDeletePhase}
                />
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title="Sin proyectos" detail="Crea un proyecto para organizar el trabajo de esta materia." />
        )}
      </section>
    </div>
  )
}

function ProjectPhases({
  project,
  phases,
  busy,
  ready,
  onCreate,
  onUpdate,
  onDelete,
}: {
  project: ProjectRow
  phases: ProjectPhaseRow[]
  busy: boolean
  ready: boolean
  onCreate: (projectId: string, form: ProjectPhaseForm) => Promise<boolean>
  onUpdate: (phaseId: string, form: ProjectPhaseForm) => Promise<boolean>
  onDelete: (phase: ProjectPhaseRow) => void
}) {
  const [editingPhase, setEditingPhase] = useState<ProjectPhaseRow | null>(null)
  const [name, setName] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [status, setStatus] = useState<ProjectStatus>('pending')
  const completedCount = phases.filter((phase) => phase.status === 'completed').length
  const progress = phases.length ? Math.round((completedCount / phases.length) * 100) : 0

  function resetForm() {
    setEditingPhase(null)
    setName('')
    setDueAt('')
    setStatus('pending')
  }

  function editPhase(phase: ProjectPhaseRow) {
    setEditingPhase(phase)
    setName(phase.name)
    setDueAt(phase.due_at ? toDateTimeInput(phase.due_at) : '')
    setStatus(phase.status)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form: ProjectPhaseForm = {
      name: name.trim(),
      due_at: dueAt ? fromDateTimeInput(dueAt) : null,
      status,
    }
    const saved = editingPhase
      ? await onUpdate(editingPhase.id, form)
      : await onCreate(project.id, form)
    if (saved) resetForm()
  }

  if (!ready) {
    return (
      <div className="project-phases">
        <p className="study-setup-notice">
          Aplica <code>20261230233700_project_phases.sql</code> para habilitar las fases.
        </p>
      </div>
    )
  }

  return (
    <section className="project-phases" aria-label={`Fases de ${project.name}`}>
      <div className="phase-progress-heading">
        <div>
          <h4>Fases</h4>
          <span>{completedCount} de {phases.length} completadas</span>
        </div>
        <strong>{progress}%</strong>
      </div>
      <div
        aria-label={`Avance del proyecto: ${progress}%`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={progress}
        className="phase-progress"
        role="progressbar"
      >
        <span style={{ width: `${progress}%` }} />
      </div>
      {phases.length ? (
        <div className="phase-list">
          {phases.map((phase) => (
            <article className="phase-card" key={phase.id}>
              <div className="phase-details">
                <span className={`project-status status-${phase.status}`}>
                  {phase.status === 'completed' ? 'Completada' : phase.status === 'in_progress' ? 'En progreso' : 'Pendiente'}
                </span>
                <strong>{phase.name}</strong>
                {phase.due_at && <small>Fecha límite · {formatDateTime(phase.due_at)}</small>}
              </div>
              <div className="project-actions">
                <button className="secondary-button" disabled={busy} onClick={() => editPhase(phase)} type="button">
                  Editar
                </button>
                <button className="text-button danger-text" disabled={busy} onClick={() => onDelete(phase)} type="button">
                  Borrar
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="phase-empty">Aún no hay fases. Puedes agregar una o dejar el proyecto sin fases.</p>
      )}
      <form className="phase-form" onSubmit={(event) => void submit(event)}>
        <label>
          {editingPhase ? 'Editar fase' : 'Nueva fase'}
          <input
            maxLength={160}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nombre de la fase"
            required
            value={name}
          />
        </label>
        <label>
          Fecha límite <span className="optional">opcional</span>
          <input onChange={(event) => setDueAt(event.target.value)} type="datetime-local" value={dueAt} />
        </label>
        <label>
          Estado
          <select onChange={(event) => setStatus(event.target.value as ProjectStatus)} value={status}>
            <option value="pending">Pendiente</option>
            <option value="in_progress">En progreso</option>
            <option value="completed">Completada</option>
          </select>
        </label>
        <div className="phase-form-actions">
          <button className="secondary-button" disabled={busy || !name.trim()} type="submit">
            {busy ? 'Guardando…' : editingPhase ? 'Guardar fase' : 'Agregar fase'}
          </button>
          {editingPhase && <button className="text-button" onClick={resetForm} type="button">Cancelar</button>}
        </div>
      </form>
    </section>
  )
}

function FilesPanel({
  subjectId,
  tasks,
  files,
  allTasks,
  ready,
  busy,
  userId,
  supabase,
  onUpload,
  onDelete,
}: {
  subjectId: string | null
  tasks: TaskRow[]
  files: StudyFileRow[]
  allTasks: TaskRow[]
  ready: boolean
  busy: boolean
  userId: string
  supabase: ReturnType<typeof createSupabaseClient>
  onUpload: (form: StudyFileUpload, file: File) => Promise<boolean>
  onDelete: (file: StudyFileRow) => void
}) {
  const [taskId, setTaskId] = useState('')
  const [error, setError] = useState('')
  const tasksForUpload = tasks.filter((task) => task.status !== 'completed')
  const taskById = new Map(allTasks.map((task) => [task.id, task]))

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setError('')
    if (file.size > MAX_STUDY_FILE_SIZE) {
      setError('El archivo supera el límite de 10 MB.')
      input.value = ''
      return
    }
    if (!ALLOWED_STUDY_FILE_TYPES.has(file.type)) {
      setError('Solo se permiten PDF e imágenes JPG, PNG, WebP o GIF.')
      input.value = ''
      return
    }

    const safeName = file.name.replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').slice(0, 120) || 'archivo'
    const uploadForm: StudyFileUpload = {
      subject_id: subjectId,
      task_id: taskId || null,
      display_name: file.name,
      object_path: `${userId}/${crypto.randomUUID()}-${safeName}`,
      content_type: file.type,
      size_bytes: file.size,
    }
    if (await onUpload(uploadForm, file)) {
      setTaskId('')
      input.value = ''
    }
  }

  if (!ready) {
    return (
      <section className="panel">
        <p className="study-setup-notice">
          Aplica la migración <code>20261230230000_studies_projects_files.sql</code> para habilitar archivos.
        </p>
      </section>
    )
  }

  return (
    <div className="page-content">
      <section className="panel form-panel">
        <PanelHeading title="Agregar archivo" />
        <div className="file-upload-controls">
          <label>
            Adjuntar a una tarea <span className="optional">opcional</span>
            <select onChange={(event) => setTaskId(event.target.value)} value={taskId}>
              <option value="">Solo en esta sección</option>
              {tasksForUpload.map((task) => <option key={task.id} value={task.id}>{task.name}</option>)}
            </select>
          </label>
          <label className="file-picker">
            Selecciona un PDF o imagen (máx. 10 MB)
            <input
              accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
              disabled={busy}
              onChange={(event) => void upload(event)}
              type="file"
            />
          </label>
        </div>
        {error && <p className="file-error" role="alert">{error}</p>}
      </section>
      <section className="panel">
        <PanelHeading title="Archivos" count={files.length} />
        {files.length ? (
          <div className="study-file-list">
            {files.map((file) => (
              <StudyFileCard
                file={file}
                taskName={file.task_id ? taskById.get(file.task_id)?.name : undefined}
                supabase={supabase}
                busy={busy}
                onDelete={() => onDelete(file)}
                key={file.id}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="Sin archivos" detail="Los archivos de esta sección aparecerán aquí." />
        )}
      </section>
    </div>
  )
}

function StudyFileCard({
  file,
  taskName,
  supabase,
  busy,
  onDelete,
}: {
  file: StudyFileRow
  taskName?: string
  supabase: ReturnType<typeof createSupabaseClient>
  busy: boolean
  onDelete: () => void
}) {
  const [preparedFile, setPreparedFile] = useState<File | null>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  async function openFile() {
    setError('')
    const tab = window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    setWorking(true)
    try {
      const { data, error: signedError } = await supabase.storage
        .from(STUDY_FILES_BUCKET)
        .createSignedUrl(file.object_path, 300)
      if (signedError) throw new Error(signedError.message)
      if (tab) tab.location.href = data.signedUrl
      else window.location.assign(data.signedUrl)
    } catch (cause) {
      tab?.close()
      setError(cause instanceof Error ? cause.message : 'No se pudo abrir el archivo.')
    } finally {
      setWorking(false)
    }
  }

  async function prepareForSharing() {
    setError('')
    setWorking(true)
    try {
      const { data, error: downloadError } = await supabase.storage
        .from(STUDY_FILES_BUCKET)
        .download(file.object_path)
      if (downloadError) throw new Error(downloadError.message)
      setPreparedFile(new File([data], file.display_name, { type: file.content_type }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo preparar el archivo.')
    } finally {
      setWorking(false)
    }
  }

  async function shareFile() {
    if (!preparedFile) return
    setError('')
    if (
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [preparedFile] })
    ) {
      try {
        await navigator.share({ files: [preparedFile], title: file.display_name })
      } catch (cause) {
        if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
          setError(cause instanceof Error ? cause.message : 'No se pudo compartir el archivo.')
        }
      }
      return
    }

    const tab = window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    setWorking(true)
    try {
      const { data, error: signedError } = await supabase.storage
        .from(STUDY_FILES_BUCKET)
        .createSignedUrl(file.object_path, 86400)
      if (signedError) throw new Error(signedError.message)
      const message = `${file.display_name}: ${data.signedUrl}`
      const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message)}`
      if (tab) tab.location.href = whatsappUrl
      else window.location.assign(whatsappUrl)
    } catch (cause) {
      tab?.close()
      setError(cause instanceof Error ? cause.message : 'No se pudo crear el enlace temporal.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <article className="study-file-card">
      <div className="study-file-info">
        <span className="file-type-mark">{file.content_type === 'application/pdf' ? 'PDF' : 'IMG'}</span>
        <div>
          <strong>{file.display_name}</strong>
          <small>
            {formatFileSize(file.size_bytes)}
            {taskName ? ` · Tarea: ${taskName}` : ''}
          </small>
        </div>
      </div>
      <div className="study-file-actions">
        <button className="secondary-button" disabled={busy || working} onClick={() => void openFile()} type="button">
          Abrir
        </button>
        <button
          className="secondary-button"
          disabled={busy || working}
          onClick={() => preparedFile ? void shareFile() : void prepareForSharing()}
          type="button"
        >
          {working ? 'Preparando…' : preparedFile ? 'Compartir' : 'Preparar para compartir'}
        </button>
        <button className="text-button danger-text" disabled={busy || working} onClick={onDelete} type="button">
          Borrar
        </button>
      </div>
      {preparedFile && <span className="file-prepared-status">Archivo descargado y listo para compartir.</span>}
      {error && <p className="file-error" role="alert">{error}</p>}
    </article>
  )
}

function formatFileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

type DayTaskForm = Pick<TaskRow, 'name' | 'description' | 'due_at'>
type DayReminderForm = Pick<ReminderRow, 'task_id' | 'milestone_id' | 'remind_at'>

type CalendarDayEntry =
  | { kind: 'task'; item: TaskRow; time: string }
  | { kind: 'milestone'; item: MilestoneRow; time: string }
  | { kind: 'reminder'; item: ReminderRow; time: string }

type TimedEventPlacement = {
  event: EventRow
  startMinute: number
  endMinute: number
  lane: number
  laneCount: number
}

function layoutTimedEvents(
  events: Array<{ event: EventRow; startMinute: number; endMinute: number }>,
): TimedEventPlacement[] {
  const sorted = [...events].sort(
    (first, second) => first.startMinute - second.startMinute || second.endMinute - first.endMinute,
  )
  const groups: typeof sorted[] = []
  let group: typeof sorted = []
  let groupEnd = -1
  for (const event of sorted) {
    if (group.length && event.startMinute >= groupEnd) {
      groups.push(group)
      group = []
      groupEnd = -1
    }
    group.push(event)
    groupEnd = Math.max(groupEnd, event.endMinute)
  }
  if (group.length) groups.push(group)

  return groups.flatMap((overlapGroup) => {
    const laneEnds: number[] = []
    const positioned = overlapGroup.map((event) => {
      let lane = laneEnds.findIndex((endMinute) => endMinute <= event.startMinute)
      if (lane === -1) {
        lane = laneEnds.length
        laneEnds.push(event.endMinute)
      } else {
        laneEnds[lane] = event.endMinute
      }
      return { ...event, lane }
    })
    return positioned.map((event) => ({ ...event, laneCount: laneEnds.length }))
  })
}

function minutesFromTime(value: string) {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}

function CalendarScreen({
  tasks,
  events,
  milestones,
  reminders,
  reminderTableReady,
  subjects,
  busy,
  onShowEvents,
  onCreateTask,
  onUpdateTask,
  onToggleTask,
  onDeleteTask,
  onCreateEvent,
  onUpdateEvent,
  onDeleteEvent,
  onCreateReminder,
  onUpdateReminder,
  onToggleReminder,
  onDeleteReminder,
}: {
  tasks: TaskRow[]
  events: EventRow[]
  milestones: MilestoneRow[]
  reminders: ReminderRow[]
  reminderTableReady: boolean | null
  subjects: SubjectRow[]
  busy: boolean
  onShowEvents: () => void
  onCreateTask: (form: DayTaskForm) => Promise<boolean>
  onUpdateTask: (taskId: string, form: DayTaskForm) => Promise<boolean>
  onToggleTask: (task: TaskRow) => void
  onDeleteTask: (task: TaskRow) => void
  onCreateEvent: (form: DayEventForm & { parent_event_id: null }) => Promise<boolean>
  onUpdateEvent: (eventId: string, form: DayEventForm) => Promise<boolean>
  onDeleteEvent: (event: EventRow) => void
  onCreateReminder: (form: DayReminderForm) => Promise<boolean>
  onUpdateReminder: (reminderId: string, form: DayReminderForm) => Promise<boolean>
  onToggleReminder: (reminder: ReminderRow) => void
  onDeleteReminder: (reminder: ReminderRow) => void
}) {
  const [monthKey, setMonthKey] = useState(currentMonthKey)
  const [monthDirection, setMonthDirection] = useState(1)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const calendarGestureSurface = useRef<HTMLElement>(null)
  const calendarTouch = useRef<{
    identifier: number
    x: number
    y: number
    startedAt: number
    handled: boolean
  } | null>(null)
  const suppressDayClickUntil = useRef(0)
  const changeMonthAction = useRef<(amount: number) => void>(() => {})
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
  const milestoneById = new Map(milestones.map((milestone) => [milestone.id, milestone]))
  const closeDayPanel = useCallback(() => setSelectedDate(null), [])
  const monthTitle = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, 1)))

  useEffect(() => {
    const surface = calendarGestureSurface.current
    if (!surface) return

    function onTouchStart(event: TouchEvent) {
      const target = event.target
      if (event.touches.length !== 1 || !(target instanceof Element) || !target.closest('.calendar-grid')) {
        calendarTouch.current = null
        return
      }
      suppressDayClickUntil.current = 0
      const touch = event.changedTouches[0]
      calendarTouch.current = {
        identifier: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        startedAt: performance.now(),
        handled: false,
      }
    }

    function onTouchMove(event: TouchEvent) {
      const gesture = calendarTouch.current
      if (!gesture) return
      if (gesture.handled) {
        if (event.cancelable) event.preventDefault()
        return
      }
      const touch = Array.from(event.touches).find((item) => item.identifier === gesture.identifier)
      if (!touch) return
      const deltaX = touch.clientX - gesture.x
      const deltaY = touch.clientY - gesture.y
      if (Math.abs(deltaX) > 12 || Math.abs(deltaY) > 12) {
        suppressDayClickUntil.current = Date.now() + 500
      }
      if (
        Math.abs(deltaY) < 48 ||
        Math.abs(deltaY) < Math.abs(deltaX) * 1.25 ||
        performance.now() - gesture.startedAt > 350
      ) return

      gesture.handled = true
      suppressDayClickUntil.current = Date.now() + 500
      if (event.cancelable) event.preventDefault()
      changeMonthAction.current(deltaY < 0 ? 1 : -1)
    }

    function onTouchEnd(event: TouchEvent) {
      const gesture = calendarTouch.current
      if (gesture && !gesture.handled) {
        const touch = Array.from(event.changedTouches).find((item) => item.identifier === gesture.identifier)
        if (touch) {
          const deltaX = touch.clientX - gesture.x
          const deltaY = touch.clientY - gesture.y
          const quickEnough = performance.now() - gesture.startedAt <= 350
          if (
            quickEnough &&
            Math.abs(deltaY) >= 48 &&
            Math.abs(deltaY) >= Math.abs(deltaX) * 1.25
          ) {
            suppressDayClickUntil.current = Date.now() + 500
            if (event.cancelable) event.preventDefault()
            changeMonthAction.current(deltaY < 0 ? 1 : -1)
          }
        }
      }
      calendarTouch.current = null
    }

    function onTouchCancel() {
      calendarTouch.current = null
    }

    surface.addEventListener('touchstart', onTouchStart, { passive: true })
    surface.addEventListener('touchmove', onTouchMove, { passive: false })
    surface.addEventListener('touchend', onTouchEnd, { passive: false })
    surface.addEventListener('touchcancel', onTouchCancel, { passive: true })
    return () => {
      surface.removeEventListener('touchstart', onTouchStart)
      surface.removeEventListener('touchmove', onTouchMove)
      surface.removeEventListener('touchend', onTouchEnd)
      surface.removeEventListener('touchcancel', onTouchCancel)
      calendarTouch.current = null
    }
  }, [])

  function changeMonth(amount: number) {
    const next = new Date(Date.UTC(year, month - 1 + amount, 1))
    setMonthDirection(amount)
    setSelectedDate(null)
    setMonthKey(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`)
  }
  changeMonthAction.current = changeMonth

  function goToToday() {
    const todayMonthKey = currentMonthKey()
    setMonthDirection(todayMonthKey > monthKey ? 1 : -1)
    setSelectedDate(null)
    setMonthKey(todayMonthKey)
  }

  return (
    <div className="page-content">
      <section className="panel calendar-panel" ref={calendarGestureSurface}>
        <AnimatePresence initial={false} mode="wait">
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="calendar-month-reel"
            exit={{ opacity: 0.35, y: monthDirection > 0 ? -52 : 52 }}
            initial={{ opacity: 0.35, y: monthDirection > 0 ? 52 : -52 }}
            key={monthKey}
            transition={{ duration: 0.24, ease: 'easeInOut' }}
          >
            <div className="calendar-toolbar">
              <div>
                <span className="eyebrow">VISTA MENSUAL</span>
                <h2 className="month-title">{monthTitle}</h2>
                <span className="calendar-swipe-hint">Desliza en la cuadrícula ↑ / ↓</span>
              </div>
              <div className="calendar-controls">
                <button className="secondary-button" onClick={onShowEvents} type="button">Ver eventos</button>
                <button className="secondary-button" onClick={() => changeMonth(-1)} type="button">Anterior</button>
                <button className="secondary-button" onClick={goToToday} type="button">Hoy</button>
                <button className="secondary-button" onClick={() => changeMonth(1)} type="button">Siguiente</button>
              </div>
            </div>
            <div aria-label="Cuadrícula del calendario" className="calendar-grid" role="group">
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
                const dayReminders = reminders.filter((reminder) => dateKey(reminder.remind_at) === key)
                return (
                  <button
                    aria-label={`Abrir ${formatDate(new Date(`${key}T18:00:00.000Z`))}`}
                    aria-pressed={selectedDate === key}
                    className={`calendar-day${key.startsWith(monthKey) ? '' : ' outside-month'}${key === currentDateKey() ? ' is-today' : ''}`}
                    key={key}
                    onClick={(event) => {
                      if (Date.now() < suppressDayClickUntil.current) {
                        event.preventDefault()
                        suppressDayClickUntil.current = 0
                        return
                      }
                      setSelectedDate(key)
                    }}
                    type="button"
                  >
                    <span className="day-number">{day.getUTCDate()}</span>
                    <span className="day-items">
                        {dayEvents.map((event) => (
                          <span
                            className={`calendar-entry event-entry${event.is_all_day || dateKey(event.starts_at) !== dateKey(event.ends_at) ? ' event-entry-banner' : ''}`}
                            key={`event-${event.id}`}
                            title={`${event.name} · ${formatEventSchedule(event)}`}
                          >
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
                      {dayReminders.slice(0, 2).map((reminder) => (
                        <span
                          className="calendar-entry reminder-entry"
                          key={`reminder-${reminder.id}`}
                          title={reminder.task_id
                            ? `Recordatorio: ${tasks.find((task) => task.id === reminder.task_id)?.name ?? 'Tarea'}`
                            : `Recordatorio: ${milestoneById.get(reminder.milestone_id ?? '')?.name ?? 'Hito'}`}
                        >
                          Recordatorio
                        </span>
                      ))}
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="calendar-legend">
              <span><i className="legend-dot event-dot" />Eventos</span>
              <span><i className="legend-dot milestone-dot" />Hitos</span>
              <span><i className="legend-dot task-dot" />Tareas por materia</span>
              <span><i className="legend-dot reminder-dot" />Recordatorios</span>
            </div>
          </motion.div>
        </AnimatePresence>
      </section>
      <AnimatePresence>
        {selectedDate && (
          <DayPanel
            date={selectedDate}
            events={events}
            milestones={milestones}
            tasks={tasks}
            reminders={reminders}
            reminderTableReady={reminderTableReady}
            busy={busy}
            onClose={closeDayPanel}
            onCreateTask={onCreateTask}
            onUpdateTask={onUpdateTask}
            onToggleTask={onToggleTask}
            onDeleteTask={onDeleteTask}
            onCreateEvent={onCreateEvent}
            onUpdateEvent={onUpdateEvent}
            onDeleteEvent={onDeleteEvent}
            onCreateReminder={onCreateReminder}
            onUpdateReminder={onUpdateReminder}
            onToggleReminder={onToggleReminder}
            onDeleteReminder={onDeleteReminder}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

function DayPanel({
  date,
  tasks,
  events,
  milestones,
  reminders,
  reminderTableReady,
  busy,
  onClose,
  onCreateTask,
  onUpdateTask,
  onToggleTask,
  onDeleteTask,
  onCreateEvent,
  onUpdateEvent,
  onDeleteEvent,
  onCreateReminder,
  onUpdateReminder,
  onToggleReminder,
  onDeleteReminder,
}: {
  date: string
  tasks: TaskRow[]
  events: EventRow[]
  milestones: MilestoneRow[]
  reminders: ReminderRow[]
  reminderTableReady: boolean | null
  busy: boolean
  onClose: () => void
  onCreateTask: (form: DayTaskForm) => Promise<boolean>
  onUpdateTask: (taskId: string, form: DayTaskForm) => Promise<boolean>
  onToggleTask: (task: TaskRow) => void
  onDeleteTask: (task: TaskRow) => void
  onCreateEvent: (form: DayEventForm & { parent_event_id: null }) => Promise<boolean>
  onUpdateEvent: (eventId: string, form: DayEventForm) => Promise<boolean>
  onDeleteEvent: (event: EventRow) => void
  onCreateReminder: (form: DayReminderForm) => Promise<boolean>
  onUpdateReminder: (reminderId: string, form: DayReminderForm) => Promise<boolean>
  onToggleReminder: (reminder: ReminderRow) => void
  onDeleteReminder: (reminder: ReminderRow) => void
}) {
  const [formKind, setFormKind] = useState<'task' | 'event' | 'reminder' | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [startsAt, setStartsAt] = useState(`${date}T09:00`)
  const [endsAt, setEndsAt] = useState(`${date}T10:00`)
  const [isAllDay, setIsAllDay] = useState(false)
  const [targetKind, setTargetKind] = useState<'task' | 'milestone'>('task')
  const [targetId, setTargetId] = useState('')
  const availableTasks = tasks.filter((task) => task.status !== 'cancelled' && task.status !== 'completed')
  const dateLabel = formatDate(new Date(`${date}T18:00:00.000Z`))
  const eventById = new Map(events.map((event) => [event.id, event]))
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const milestoneById = new Map(milestones.map((milestone) => [milestone.id, milestone]))
  const dayEvents = events.filter(
    (event) => dateKey(event.starts_at) <= date && dateKey(event.ends_at) >= date,
  )
  const bannerEvents = dayEvents.filter(
    (event) => event.is_all_day || dateKey(event.starts_at) !== dateKey(event.ends_at),
  )
  const timedEvents = dayEvents.filter(
    (event) => !event.is_all_day && dateKey(event.starts_at) === dateKey(event.ends_at),
  )
  const timedEventPlacements = layoutTimedEvents(timedEvents.map((event) => ({
    event,
    startMinute: minutesFromTime(toDateTimeInput(event.starts_at).slice(11, 16)),
    endMinute: minutesFromTime(toDateTimeInput(event.ends_at).slice(11, 16)),
  })))
  const entries: CalendarDayEntry[] = [
    ...tasks
      .filter((task) => task.due_at && dateKey(task.due_at) === date && task.status !== 'cancelled')
      .map((item) => ({ kind: 'task' as const, item, time: toDateTimeInput(item.due_at).slice(11, 16) })),
    ...milestones
      .filter((milestone) => dateKey(milestone.occurs_at) === date)
      .map((item) => ({ kind: 'milestone' as const, item, time: toDateTimeInput(item.occurs_at).slice(11, 16) })),
    ...reminders
      .filter((reminder) => dateKey(reminder.remind_at) === date)
      .map((item) => ({ kind: 'reminder' as const, item, time: toDateTimeInput(item.remind_at).slice(11, 16) })),
  ].sort((first, second) => first.time.localeCompare(second.time))

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [onClose])

  function startCreate(kind: 'task' | 'event' | 'reminder') {
    setFormKind(kind)
    setEditingId(null)
    setName('')
    setDescription('')
    setStartsAt(`${date}T09:00`)
    setEndsAt(`${date}T10:00`)
    setIsAllDay(false)
    const firstTask = availableTasks[0]
    const firstMilestone = milestones[0]
    setTargetKind(firstTask ? 'task' : 'milestone')
    setTargetId(firstTask?.id ?? firstMilestone?.id ?? '')
  }

  function startEdit(entry: CalendarDayEntry) {
    setFormKind(entry.kind === 'milestone' ? null : entry.kind)
    setEditingId(entry.item.id)
    if (entry.kind === 'task') {
      setName(entry.item.name)
      setDescription(entry.item.description ?? '')
      setStartsAt(entry.item.due_at ? toDateTimeInput(entry.item.due_at) : `${date}T09:00`)
    } else if (entry.kind === 'reminder') {
      setStartsAt(toDateTimeInput(entry.item.remind_at))
      const nextTargetKind = entry.item.task_id ? 'task' : 'milestone'
      setTargetKind(nextTargetKind)
      setTargetId(entry.item.task_id ?? entry.item.milestone_id ?? '')
    }
  }

  function startEditEvent(event: EventRow) {
    setFormKind('event')
    setEditingId(event.id)
    setName(event.name)
    setStartsAt(toDateTimeInput(event.starts_at))
    setEndsAt(toDateTimeInput(event.ends_at))
    setIsAllDay(event.is_all_day)
  }

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    let saved = false
    if (formKind === 'task') {
      const form: DayTaskForm = {
        name: name.trim(),
        description: description.trim() || null,
        due_at: fromDateTimeInput(startsAt),
      }
      saved = editingId ? await onUpdateTask(editingId, form) : await onCreateTask(form)
    } else if (formKind === 'event') {
      const dates = validateAndBuildEventDates(startsAt, endsAt, isAllDay)
      if ('error' in dates) {
        window.alert(dates.error)
        return
      }
      const form = buildEventMutationPayload({
        name: name.trim(),
        ...dates,
        is_all_day: isAllDay,
      }, editingId ? events.find((item) => item.id === editingId) : undefined)
      saved = editingId
        ? await onUpdateEvent(editingId, form)
        : await onCreateEvent({ ...form, parent_event_id: null })
    } else if (formKind === 'reminder') {
      const form: DayReminderForm = {
        task_id: targetKind === 'task' ? targetId : null,
        milestone_id: targetKind === 'milestone' ? targetId : null,
        remind_at: fromDateTimeInput(startsAt),
      }
      saved = editingId
        ? await onUpdateReminder(editingId, form)
        : await onCreateReminder(form)
    }
    if (saved) {
      setFormKind(null)
      setEditingId(null)
    }
  }

  return (
    <motion.div
      animate={{ opacity: 1 }}
      className="day-panel-backdrop"
      exit={{ opacity: 0 }}
      initial={{ opacity: 0 }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      transition={{ duration: 0.18 }}
    >
      <motion.section
        animate={{ x: 0 }}
        aria-labelledby="day-panel-title"
        aria-modal="true"
        className="day-panel"
        exit={{ x: '100%' }}
        initial={{ x: '100%' }}
        role="dialog"
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <header className="day-panel-header">
          <div>
            <span className="eyebrow">AGENDA DEL DÍA</span>
            <h2 id="day-panel-title">{dateLabel}</h2>
          </div>
          <button aria-label="Cerrar agenda del día" className="icon-button" onClick={onClose} type="button">
            ×
          </button>
        </header>

        <div className="day-panel-content">
          {bannerEvents.length > 0 && (
            <div aria-label="Eventos de todo el día o de varios días" className="day-event-banners">
              {bannerEvents.map((event) => (
                <article className="day-event-banner" key={event.id}>
                  <div className="day-event-banner-copy">
                    <span className="eyebrow">{event.is_all_day ? 'TODO EL DÍA' : 'VARIOS DÍAS'}</span>
                    <strong>{event.name}</strong>
                    <span>{formatEventSchedule(event)}</span>
                  </div>
                  <div className="day-entry-buttons">
                    <button disabled={busy} onClick={() => startEditEvent(event)} type="button">Editar</button>
                    <button disabled={busy} onClick={() => onDeleteEvent(event)} type="button">Borrar</button>
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="day-panel-actions">
            <button className="primary-button" disabled={busy} onClick={() => startCreate('task')} type="button">
              + Tarea
            </button>
            <button className="secondary-button" disabled={busy} onClick={() => startCreate('event')} type="button">
              + Evento
            </button>
            <button
              className="secondary-button"
              disabled={busy || reminderTableReady !== true || (!availableTasks.length && !milestones.length)}
              onClick={() => startCreate('reminder')}
              title={reminderTableReady === false ? 'Aplica primero la migración de recordatorios' : undefined}
              type="button"
            >
              + Recordatorio
            </button>
          </div>

          {reminderTableReady === false && (
            <p className="day-panel-notice" role="status">
              Para usar recordatorios, aplica la migración <code>20261230224500_day_view_reminders.sql</code>.
            </p>
          )}
          {reminderTableReady === true && !availableTasks.length && !milestones.length && (
            <p className="day-panel-notice">Agrega una tarea o un hito antes de programar un recordatorio.</p>
          )}

          {formKind && (
            <form className="day-entry-form" onSubmit={(event) => void saveEntry(event)}>
              <div className="panel-heading">
                <h3>{editingId ? 'Editar' : 'Agregar'} {formKind === 'task' ? 'tarea' : formKind === 'event' ? 'evento' : 'recordatorio'}</h3>
                <button className="icon-button" onClick={() => setFormKind(null)} type="button" aria-label="Cancelar edición">×</button>
              </div>
              {formKind === 'task' && (
                <>
                  <label>Nombre<input maxLength={160} onChange={(event) => setName(event.target.value)} required value={name} /></label>
                  <label>Descripción <span className="optional">opcional</span><textarea onChange={(event) => setDescription(event.target.value)} rows={2} value={description} /></label>
                  <label>Fecha y hora<input onChange={(event) => setStartsAt(event.target.value)} required type="datetime-local" value={startsAt} /></label>
                </>
              )}
              {formKind === 'event' && (
                <>
                  <label>Nombre<input maxLength={160} onChange={(event) => setName(event.target.value)} required value={name} /></label>
                  <EventScheduleFields
                    startsAt={startsAt}
                    endsAt={endsAt}
                    isAllDay={isAllDay}
                    onStartsAtChange={setStartsAt}
                    onEndsAtChange={setEndsAt}
                    onAllDayChange={setIsAllDay}
                  />
                </>
              )}
              {formKind === 'reminder' && (
                <>
                  <label>Para
                    <select
                      onChange={(event) => {
                        const nextKind = event.target.value as 'task' | 'milestone'
                        setTargetKind(nextKind)
                        setTargetId(nextKind === 'task' ? availableTasks[0]?.id ?? '' : milestones[0]?.id ?? '')
                      }}
                      value={targetKind}
                    >
                      <option value="task" disabled={!availableTasks.length}>Tarea</option>
                      <option value="milestone" disabled={!milestones.length}>Hito</option>
                    </select>
                  </label>
                  <label>{targetKind === 'task' ? 'Tarea' : 'Hito'}
                    <select onChange={(event) => setTargetId(event.target.value)} required value={targetId}>
                      <option value="" disabled>Selecciona una opción</option>
                      {targetKind === 'task'
                        ? availableTasks.map((task) => <option key={task.id} value={task.id}>{task.name}</option>)
                        : milestones.map((milestone) => <option key={milestone.id} value={milestone.id}>{milestone.name}</option>)}
                    </select>
                  </label>
                  <label>Fecha y hora<input onChange={(event) => setStartsAt(event.target.value)} required type="datetime-local" value={startsAt} /></label>
                </>
              )}
              <div className="day-form-buttons">
                <button className="primary-button" disabled={busy || (formKind !== 'reminder' && !name.trim()) || (formKind === 'reminder' && !targetId)} type="submit">
                  {busy ? 'Guardando…' : 'Guardar'}
                </button>
                <button className="secondary-button" onClick={() => setFormKind(null)} type="button">Cancelar</button>
              </div>
            </form>
          )}

          {timedEventPlacements.length > 0 && (
            <section className="day-scheduled-events">
              <h3>Eventos con horario</h3>
              <div className="day-event-schedule">
                <div className="day-event-hour-labels">
                  {Array.from({ length: 24 }, (_, hour) => (
                    <span key={hour} style={{ top: `${hour * DAY_HOUR_HEIGHT}px` }}>
                      {String(hour).padStart(2, '0')}:00
                    </span>
                  ))}
                </div>
                <div className="day-event-grid">
                  {Array.from({ length: 24 }, (_, hour) => (
                    <span
                      aria-hidden="true"
                      className="day-event-hour-line"
                      key={hour}
                      style={{ top: `${hour * DAY_HOUR_HEIGHT}px` }}
                    />
                  ))}
                  {timedEventPlacements.map((placement) => {
                    const startTime = toDateTimeInput(placement.event.starts_at).slice(11, 16)
                    const endTime = toDateTimeInput(placement.event.ends_at).slice(11, 16)
                    const top = placement.startMinute * DAY_HOUR_HEIGHT / 60
                    const height = Math.min(
                      24 * DAY_HOUR_HEIGHT - top,
                      Math.max(24, (placement.endMinute - placement.startMinute) * DAY_HOUR_HEIGHT / 60),
                    )
                    return (
                      <article
                        className="day-scheduled-event"
                        key={placement.event.id}
                        style={{
                          top: `${top}px`,
                          height: `${height}px`,
                          left: `${placement.lane * 100 / placement.laneCount}%`,
                          width: `calc(${100 / placement.laneCount}% - 4px)`,
                        }}
                      >
                        <button
                          className="day-scheduled-event-main"
                          disabled={busy}
                          onClick={() => startEditEvent(placement.event)}
                          title={`${placement.event.name} · ${startTime}–${endTime}`}
                          type="button"
                        >
                          <strong>{placement.event.name}</strong>
                          <span>{startTime}–{endTime}</span>
                        </button>
                        <button
                          aria-label={`Borrar ${placement.event.name}`}
                          className="day-scheduled-event-delete"
                          disabled={busy}
                          onClick={() => onDeleteEvent(placement.event)}
                          type="button"
                        >
                          ×
                        </button>
                      </article>
                    )
                  })}
                </div>
              </div>
            </section>
          )}

          <section className="day-agenda">
            <h3>Tareas, hitos y recordatorios</h3>
            {entries.length ? (
              <div className="day-agenda-list">
                {entries.map((entry) => {
                  if (entry.kind === 'task') {
                    const completed = entry.item.status === 'completed'
                    return (
                      <article className={`day-entry day-task${completed ? ' is-complete' : ''}`} key={`task-${entry.item.id}`}>
                        <div className="day-entry-copy">
                          <span className="day-entry-time">{entry.time}</span>
                          <strong>{entry.item.name}</strong>
                          {entry.item.description && <p>{entry.item.description}</p>}
                        </div>
                        <div className="day-entry-buttons">
                          <button disabled={busy} onClick={() => onToggleTask(entry.item)} type="button">{completed ? 'Reabrir' : 'Completar'}</button>
                          <button disabled={busy} onClick={() => startEdit(entry)} type="button">Editar</button>
                          <button disabled={busy} onClick={() => onDeleteTask(entry.item)} type="button">Borrar</button>
                        </div>
                      </article>
                    )
                  }
                  if (entry.kind === 'milestone') {
                    return (
                      <article className="day-entry day-milestone" key={`milestone-${entry.item.id}`}>
                        <div className="day-entry-copy">
                          <span className="day-entry-time">{entry.time}</span>
                          <strong>{entry.item.name}</strong>
                          <p>{eventById.get(entry.item.event_id)?.name ?? 'Hito'}</p>
                        </div>
                      </article>
                    )
                  }
                  const reminderTarget = entry.item.task_id
                    ? taskById.get(entry.item.task_id)?.name ?? 'Tarea'
                    : milestoneById.get(entry.item.milestone_id ?? '')?.name ?? 'Hito'
                  return (
                    <article className={`day-entry day-reminder${entry.item.completed_at ? ' is-complete' : ''}`} key={`reminder-${entry.item.id}`}>
                      <div className="day-entry-copy">
                        <span className="day-entry-time">{entry.time}</span>
                        <strong>Recordatorio</strong>
                        <p>{reminderTarget}</p>
                      </div>
                      <div className="day-entry-buttons">
                        <button disabled={busy} onClick={() => onToggleReminder(entry.item)} type="button">{entry.item.completed_at ? 'Reabrir' : 'Completar'}</button>
                        <button disabled={busy} onClick={() => startEdit(entry)} type="button">Editar</button>
                        <button disabled={busy} onClick={() => onDeleteReminder(entry.item)} type="button">Borrar</button>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <p className="day-agenda-empty">No hay tareas, hitos ni recordatorios para este día.</p>
            )}
          </section>
        </div>
      </motion.section>
    </motion.div>
  )
}

function TaskRowView({
  task,
  subject,
  busy,
  onToggle,
  onEdit,
  onDelete,
}: {
  task: TaskRow
  subject?: SubjectRow
  busy: boolean
  onToggle: () => void
  onEdit?: () => void
  onDelete?: () => void
}) {
  const isComplete = task.status === 'completed'
  const lateCompletion = isComplete && task.due_at && task.completed_at && task.completed_at > task.due_at
  const overdue = !isComplete && task.due_at && new Date(task.due_at).getTime() < Date.now()
  const shouldReduceMotion = useReducedMotion()
  const [burstKey, setBurstKey] = useState(0)

  function toggleTask() {
    if (!isComplete && !shouldReduceMotion) setBurstKey((key) => key + 1)
    onToggle()
  }

  return (
    <div className={`task-row${isComplete ? ' is-complete' : ''}`}>
      <motion.button
        aria-label={isComplete ? `Reabrir ${task.name}` : `Completar ${task.name}`}
        className={`check-button${isComplete ? ' checked' : ''}`}
        disabled={busy}
        onClick={toggleTask}
        type="button"
        whileTap={{ scale: 0.82 }}
      >
        {isComplete ? '✓' : ''}
        <AnimatePresence>{burstKey > 0 && <PixelBurst key={burstKey} />}</AnimatePresence>
      </motion.button>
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
      {onEdit && (
        <button className="text-button" disabled={busy} onClick={onEdit} type="button">
          Editar
        </button>
      )}
      {onDelete && (
        <button className="icon-button" aria-label={`Eliminar ${task.name}`} onClick={onDelete} type="button">×</button>
      )}
    </div>
  )
}

function PixelBurst() {
  const [visible, setVisible] = useState(true)
  const particles = [
    { x: -11, y: -8 },
    { x: 0, y: -13 },
    { x: 11, y: -8 },
    { x: 13, y: 2 },
    { x: 6, y: 12 },
    { x: -6, y: 12 },
    { x: -13, y: 2 },
  ]

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setVisible(false), 380)
    return () => window.clearTimeout(timeoutId)
  }, [])

  return (
    <AnimatePresence>
      {visible && (
        <motion.span
          animate={{ opacity: 1 }}
          aria-hidden="true"
          className="pixel-burst"
          exit={{ opacity: 0 }}
          initial={{ opacity: 1 }}
          transition={{ duration: 0.1 }}
        >
          {particles.map((particle, index) => (
            <motion.i
              animate={{ x: particle.x, y: particle.y, scale: 1, opacity: 0 }}
              className="pixel-particle"
              initial={{ x: 0, y: 0, scale: 0.5, opacity: 1 }}
              key={index}
              transition={{ duration: 0.34, ease: 'easeOut' }}
            />
          ))}
        </motion.span>
      )}
    </AnimatePresence>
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
