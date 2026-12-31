import { dateKey, formatDate, formatDateTime, fromDateTimeInput, toDateTimeInput } from './dates.ts'
import type { EventRow } from '../types/database.ts'

export const DAY_HOUR_HEIGHT = 58
export const MIN_TIMED_EVENT_HEIGHT = 24
const MIN_VISUAL_MINUTES = Math.ceil((MIN_TIMED_EVENT_HEIGHT * 60) / DAY_HOUR_HEIGHT)

export type DayEventForm = Pick<EventRow, 'name' | 'starts_at' | 'ends_at' | 'is_all_day'>

export type TimedEventInput = {
  event: EventRow
  startMinute: number
  endMinute: number
}

export type TimedEventPlacement = TimedEventInput & {
  lane: number
  laneCount: number
}

export function isBannerEvent(event: Pick<EventRow, 'starts_at' | 'ends_at' | 'is_all_day'>) {
  return Boolean(event.is_all_day) || dateKey(event.starts_at) !== dateKey(event.ends_at)
}

export function eventOccursOnDate(
  event: Pick<EventRow, 'starts_at' | 'ends_at'>,
  targetDate: string,
) {
  return dateKey(event.starts_at) <= targetDate && dateKey(event.ends_at) >= targetDate
}

export function minutesFromTime(value: string) {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}

export function getTimedEventRange(event: Pick<EventRow, 'starts_at' | 'ends_at'>) {
  return {
    startMinute: minutesFromTime(toDateTimeInput(event.starts_at).slice(11, 16)),
    endMinute: minutesFromTime(toDateTimeInput(event.ends_at).slice(11, 16)),
  }
}

export function layoutTimedEvents(
  events: TimedEventInput[],
  minVisualMinutes = MIN_VISUAL_MINUTES,
): TimedEventPlacement[] {
  const normalized = events
    .map((entry) => ({
      ...entry,
      effectiveEndMinute: Math.max(entry.endMinute, entry.startMinute + minVisualMinutes),
    }))
    .sort(
      (first, second) =>
        first.startMinute - second.startMinute ||
        second.effectiveEndMinute - first.effectiveEndMinute ||
        first.event.name.localeCompare(second.event.name),
    )

  const groups: (typeof normalized)[] = []
  let group: typeof normalized = []
  let groupEnd = -1

  for (const entry of normalized) {
    if (group.length && entry.startMinute >= groupEnd) {
      groups.push(group)
      group = []
      groupEnd = -1
    }
    group.push(entry)
    groupEnd = Math.max(groupEnd, entry.effectiveEndMinute)
  }
  if (group.length) groups.push(group)

  return groups.flatMap((overlapGroup) => {
    const laneEnds: number[] = []
    const positioned = overlapGroup.map((entry) => {
      let lane = laneEnds.findIndex((endMinute) => endMinute <= entry.startMinute)
      if (lane === -1) {
        lane = laneEnds.length
        laneEnds.push(entry.effectiveEndMinute)
      } else {
        laneEnds[lane] = entry.effectiveEndMinute
      }
      return {
        event: entry.event,
        startMinute: entry.startMinute,
        endMinute: entry.endMinute,
        lane,
      }
    })
    return positioned.map((entry) => ({ ...entry, laneCount: laneEnds.length }))
  })
}

export function formatEventSchedule(
  event: Pick<EventRow, 'starts_at' | 'ends_at' | 'is_all_day'>,
) {
  const startDateKey = dateKey(event.starts_at)
  const endDateKey = dateKey(event.ends_at)
  if (Boolean(event.is_all_day)) {
    const dateRange =
      startDateKey === endDateKey
        ? formatDate(new Date(`${startDateKey}T18:00:00.000Z`))
        : `${formatDate(new Date(`${startDateKey}T18:00:00.000Z`))} — ${formatDate(new Date(`${endDateKey}T18:00:00.000Z`))}`
    return `${dateRange} · Todo el día`
  }
  const timeRange = `${formatDateTime(event.starts_at)} — ${formatDateTime(event.ends_at)}`
  return startDateKey === endDateKey ? timeRange : `${timeRange} · Varios días`
}

export function validateAndBuildEventDates(
  startsAt: string,
  endsAt: string,
  isAllDay: boolean,
): { error: string } | { starts_at: string; ends_at: string } {
  const startInput = isAllDay ? `${startsAt.slice(0, 10)}T00:00` : startsAt
  const endInput = isAllDay ? `${endsAt.slice(0, 10)}T23:59` : endsAt

  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(startInput)) {
    return { error: 'Indica una fecha de inicio válida.' }
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(endInput)) {
    return { error: 'Indica una fecha de fin válida.' }
  }

  const starts_at = fromDateTimeInput(startInput)
  const ends_at = fromDateTimeInput(endInput)
  if (new Date(ends_at).getTime() < new Date(starts_at).getTime()) {
    return { error: 'La fecha u hora de fin no puede ser anterior al inicio.' }
  }
  return { starts_at, ends_at }
}

export function buildEventMutationPayload(
  form: DayEventForm & { parent_event_id?: string | null },
  existingEvent?: Pick<EventRow, 'is_all_day'>,
) {
  const payload: {
    name: string
    starts_at: string
    ends_at: string
    is_all_day?: boolean
    parent_event_id?: string | null
  } = {
    name: form.name,
    starts_at: form.starts_at,
    ends_at: form.ends_at,
  }

  if (form.parent_event_id !== undefined) {
    payload.parent_event_id = form.parent_event_id
  }

  const nextAllDay = Boolean(form.is_all_day)
  if (existingEvent) {
    if (nextAllDay !== Boolean(existingEvent.is_all_day)) {
      payload.is_all_day = nextAllDay
    }
  } else if (nextAllDay) {
    payload.is_all_day = true
  }

  return payload
}

export function describeEventMutationError(message: string) {
  if (/is_all_day/i.test(message) && /schema cache|column|does not exist/i.test(message)) {
    return 'Para usar eventos de todo el día, aplica la migración supabase/migrations/20261231223700_event_schedule_and_tasks.sql en Supabase.'
  }
  return message
}
