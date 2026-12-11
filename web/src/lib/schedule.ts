import type { Patient, Procedure, Timeline, TimelineVisit, Visit } from './types.ts'

export type VisitStatus = 'scheduled' | 'on-target' | 'in-window' | 'deviation'

export type DayVisit = { patient: Patient; visit: Visit }

export type StatusChange = { visit: Visit; from: VisitStatus; to: VisitStatus }

export type TicksByVisit = { [visitNumber: number]: string[] }

export function parseISO(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

export function toISO(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function longDate(iso: string): string {
  return parseISO(iso).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function shortDate(iso: string): string {
  return parseISO(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

export function weekdayName(iso: string): string {
  return parseISO(iso).toLocaleDateString('en-GB', { weekday: 'long' })
}

export function addDays(date: Date, days: number): Date {
  const out = new Date(date)
  out.setDate(out.getDate() + days)
  return out
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseISO(to).getTime() - parseISO(from).getTime()) / 86_400_000)
}

export function computeVisitDates(patientVisits: TimelineVisit[], anchorISO: string): Visit[] {
  if (patientVisits.length === 0) return []
  const anchorWeek = patientVisits[0].week
  const anchor = parseISO(anchorISO)
  return patientVisits.map((visit) => ({
    ...visit,
    procedures: [...visit.procedures],
    targetDate: toISO(addDays(anchor, (visit.week - anchorWeek) * 7)),
  }))
}

export function orderVisits(visits: TimelineVisit[]): TimelineVisit[] {
  return visits
    .toSorted((a, b) => a.week - b.week)
    .map((visit, index) => ({ ...visit, visitNumber: index + 1 }))
}

export function fixedStepVisits(
  count: number,
  everyWeeks: number,
  window: number,
  ticks: TicksByVisit,
): TimelineVisit[] {
  const visits: TimelineVisit[] = []
  for (let index = 0; index < count; index++) {
    const visitNumber = index + 1
    visits.push({ visitNumber, week: index * everyWeeks, window, procedures: ticks[visitNumber] ?? [] })
  }
  return visits
}

export function addProcedure(procedures: Procedure[], id: string): Procedure[] {
  return [...procedures, { id, name: '' }]
}

export function renameProcedure(procedures: Procedure[], id: string, name: string): Procedure[] {
  return procedures.map((procedure) => (procedure.id === id ? { ...procedure, name } : procedure))
}

export function removeProcedure(procedures: Procedure[], id: string): Procedure[] {
  return procedures.filter((procedure) => procedure.id !== id)
}

export function toggleTick(procedureIds: string[], procedureId: string): string[] {
  if (procedureIds.includes(procedureId)) return procedureIds.filter((id) => id !== procedureId)
  return [...procedureIds, procedureId]
}

export function dropRemovedTicks(visits: TimelineVisit[], procedures: Procedure[]): TimelineVisit[] {
  const listed = new Set(procedures.map((procedure) => procedure.id))
  return visits.map((visit) => ({ ...visit, procedures: visit.procedures.filter((id) => listed.has(id)) }))
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

export function repeatedName(names: string[]): string {
  for (let index = 0; index < names.length; index++) {
    if (names.slice(0, index).some((earlier) => sameName(earlier, names[index]))) return names[index].trim()
  }
  return ''
}

export function namesFromLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

export function appendNames(procedures: Procedure[], names: string[], newId: () => string): Procedure[] {
  const appended = [...procedures]
  for (const name of names) {
    if (appended.some((procedure) => sameName(procedure.name, name))) continue
    appended.push({ id: newId(), name })
  }
  return appended
}

export function copyProcedures(
  timeline: Timeline,
  newId: () => string,
): { procedures: Procedure[]; ticks: TicksByVisit } {
  const procedures = timeline.procedures.map((procedure) => ({ id: newId(), name: procedure.name }))
  const newIds = new Map(timeline.procedures.map((procedure, index) => [procedure.id, procedures[index].id]))
  const ticks: TicksByVisit = {}
  for (const visit of timeline.visits) {
    const ticked: string[] = []
    for (const oldId of visit.procedures) {
      const id = newIds.get(oldId)
      if (id) ticked.push(id)
    }
    ticks[visit.visitNumber] = ticked
  }
  return { procedures, ticks }
}

export function snapshotVisits(timeline: Timeline, anchorISO: string): Visit[] {
  return computeVisitDates(timeline.visits, anchorISO)
}

export function resnapshot(
  patientVisits: Visit[],
  timeline: Timeline,
  anchorISO: string,
): Visit[] {
  const previous = new Map(patientVisits.map((visit) => [visit.visitNumber, visit]))
  return snapshotVisits(timeline, anchorISO).map((visit) => {
    const recorded = previous.get(visit.visitNumber)
    if (!recorded) return visit
    const carried = { ...visit }
    if (recorded.actualDate) carried.actualDate = recorded.actualDate
    if (recorded.note) carried.note = recorded.note
    return carried
  })
}

export function droppedRecords(patientVisits: Visit[], timeline: Timeline): Visit[] {
  const kept = new Set(timeline.visits.map((visit) => visit.visitNumber))
  return patientVisits.filter((visit) => {
    if (kept.has(visit.visitNumber)) return false
    return Boolean(visit.actualDate || visit.note)
  })
}

export function windowDates(visit: Visit): { from: string; to: string } {
  const target = parseISO(visit.targetDate)
  return {
    from: toISO(addDays(target, -visit.window)),
    to: toISO(addDays(target, visit.window)),
  }
}

export function visitStatus(visit: Visit): VisitStatus {
  if (!visit.actualDate) return 'scheduled'
  if (visit.actualDate === visit.targetDate) return 'on-target'
  const { from, to } = windowDates(visit)
  return visit.actualDate >= from && visit.actualDate <= to ? 'in-window' : 'deviation'
}

export function isBooked(visit: Visit, today: string): boolean {
  if (!visit.actualDate) return false
  return visit.actualDate > today
}

export function statusWords(status: VisitStatus): string {
  if (status === 'on-target') return 'On the target day'
  if (status === 'in-window') return 'In window, not on the target day'
  if (status === 'deviation') return 'Deviation: outside the window'
  return 'Nothing recorded yet'
}

export function windowWords(visit: Visit, today: string): string {
  const { from, to } = windowDates(visit)
  if (visit.actualDate) {
    if (visit.actualDate < from) {
      const days = daysBetween(visit.actualDate, from)
      return days === 1 ? '1 day before the window' : `${days} days before the window`
    }
    if (visit.actualDate > to) {
      const days = daysBetween(to, visit.actualDate)
      return days === 1 ? '1 day after the window' : `${days} days after the window`
    }
    return ''
  }
  if (today < from) {
    const days = daysBetween(today, from)
    return days === 1 ? 'opens tomorrow' : `opens in ${days} days`
  }
  if (today <= to) {
    const days = daysBetween(today, to)
    if (days === 0) return 'closes today'
    if (days === 1) return 'closes tomorrow'
    return `closes in ${days} days`
  }
  const days = daysBetween(to, today)
  return days === 1 ? 'closed yesterday' : `closed ${days} days ago`
}

export function weekendOnly(visit: Visit): boolean {
  const target = parseISO(visit.targetDate)
  for (let offset = -visit.window; offset <= visit.window; offset++) {
    const weekday = addDays(target, offset).getDay()
    if (weekday !== 0 && weekday !== 6) return false
  }
  return true
}

export function changedStatuses(before: Visit[], after: Visit[]): StatusChange[] {
  const changes: StatusChange[] = []
  for (const visit of after) {
    const earlier = before.find((candidate) => candidate.visitNumber === visit.visitNumber)
    if (!earlier) continue
    const from = visitStatus(earlier)
    const to = visitStatus(visit)
    if (from !== to) changes.push({ visit, from, to })
  }
  return changes
}

export function recordActual(visit: Visit, dateISO: string | null): Visit {
  const updated = { ...visit }
  if (dateISO) updated.actualDate = dateISO
  else delete updated.actualDate
  return updated
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`
}

export function addMonths(monthISO: string, months: number): string {
  const date = parseISO(monthISO)
  return toISO(new Date(date.getFullYear(), date.getMonth() + months, 1, 12))
}

export function monthGrid(monthISO: string): string[] {
  const first = parseISO(monthISO)
  const daysBefore = first.getDay() === 0 ? 6 : first.getDay() - 1
  const start = addDays(first, -daysBefore)
  const days: string[] = []
  for (let index = 0; index < 42; index++) {
    days.push(toISO(addDays(start, index)))
  }
  return days
}

export function visitsOn(patients: Patient[], dayISO: string): DayVisit[] {
  const found: DayVisit[] = []
  for (const patient of patients) {
    for (const visit of patient.visits) {
      if (visit.targetDate === dayISO) found.push({ patient, visit })
    }
  }
  return found
}

export function windowsOn(patients: Patient[], dayISO: string): DayVisit[] {
  const found: DayVisit[] = []
  for (const patient of patients) {
    if (patient.visits.some((visit) => visit.targetDate === dayISO)) continue
    for (const visit of patient.visits) {
      if (visit.actualDate) continue
      const { from, to } = windowDates(visit)
      if (from <= dayISO && dayISO <= to) found.push({ patient, visit })
    }
  }
  return found
}

export function attendedOn(patients: Patient[], dayISO: string): DayVisit[] {
  const found: DayVisit[] = []
  for (const patient of patients) {
    for (const visit of patient.visits) {
      if (visit.actualDate === dayISO && visit.actualDate !== visit.targetDate) found.push({ patient, visit })
    }
  }
  return found
}

export function plannedProcedures(patient: Patient, visit: Visit): Procedure[] {
  return patient.procedures.filter((procedure) => visit.procedures.includes(procedure.id))
}

function goldenAngleColor(n: number): string {
  return `hsl(${(n * 137.5) % 360} 70% 50%)`
}

export function nextColor(usedColors: (string | null)[]): string {
  let n = 0
  while (n < usedColors.length && usedColors.includes(goldenAngleColor(n))) n++
  return goldenAngleColor(n)
}
