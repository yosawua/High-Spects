export let APP_TIME_ZONE = 'America/Monterrey'

export function setAppTimeZone(timeZone: string) {
  APP_TIME_ZONE = timeZone
}

function dateParts(date: Date, timeZone = APP_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
  }
}

function timeZoneOffset(date: Date, timeZone = APP_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]))
  return (
    Date.UTC(
      values.year,
      values.month - 1,
      values.day,
      values.hour,
      values.minute,
      values.second,
    ) - Math.floor(date.getTime() / 1000) * 1000
  )
}

export function toDateTimeInput(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]))
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`
}

export function fromDateTimeInput(value: string) {
  const [datePart, timePart] = value.split('T')
  const [year, month, day] = datePart.split('-').map(Number)
  const [hour, minute] = timePart.split(':').map(Number)
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute)
  const offset = timeZoneOffset(new Date(localAsUtc))
  return new Date(localAsUtc - offset).toISOString()
}

export function dateKey(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value)
  const { year, month, day } = dateParts(date)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function currentDateKey() {
  return dateKey(new Date())
}

export function currentMonthKey() {
  const { year, month } = dateParts(new Date())
  return `${year}-${String(month).padStart(2, '0')}`
}

export function formatDateTime(value: string | null) {
  if (!value) return 'Sin fecha'
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: APP_TIME_ZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function formatDate(value: Date) {
  const formatted = new Intl.DateTimeFormat('es-MX', {
    timeZone: APP_TIME_ZONE,
    dateStyle: 'full',
  }).format(value)
  return formatted.charAt(0).toUpperCase() + formatted.slice(1)
}
