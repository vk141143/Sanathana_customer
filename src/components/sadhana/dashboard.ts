import { DAILY_COMPLETION_THRESHOLD, PRACTICE_WEIGHTS } from '../../services/sadhana/progressConfig';

export type DashboardCategory = 'meditation' | 'japa' | 'mantra' | 'gratitude' | 'scripture_reading';

export function dateInTimezone(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const part = (type: 'year' | 'month' | 'day') => parts.find(item => item.type === type)?.value;
  const year = part('year'), month = part('month'), day = part('day');
  if (!year || !month || !day) throw new Error(`Could not format a date in timezone "${timeZone}".`);
  return `${year}-${month}-${day}`;
}

export function shiftDate(date: string, days: number): string {
  const shifted = new Date(`${date}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

export function shiftMonth(month: string, offset: number): string {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error(`Invalid calendar month "${month}".`);
  const [year, monthNumber] = month.split('-').map(Number);
  if (monthNumber < 1 || monthNumber > 12) throw new Error(`Invalid calendar month "${month}".`);
  return new Date(Date.UTC(year, monthNumber - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function weightedCompletion(
  completed: Partial<Record<Exclude<DashboardCategory, 'scripture_reading'>, boolean>>,
): { percent: number; complete: boolean } | null {
  const categories = ['meditation', 'japa', 'mantra', 'gratitude'] as const;
  if (categories.some(category => typeof completed[category] !== 'boolean')) return null;
  const score = categories.reduce((total, category) =>
    total + (completed[category] ? PRACTICE_WEIGHTS[category] : 0), 0);
  return { percent: Math.round(score * 100), complete: score >= DAILY_COMPLETION_THRESHOLD };
}

export interface CalendarCell {
  date: string;
  inMonth: boolean;
}

export function buildMonthCalendar(today: string): CalendarCell[] {
  const [, month] = today.split('-').map(Number);
  const first = `${today.slice(0, 7)}-01`;
  const leading = new Date(`${first}T12:00:00Z`).getUTCDay();
  const daysInMonth = new Date(Date.UTC(Number(today.slice(0, 4)), month, 0)).getUTCDate();
  const cells: CalendarCell[] = [];
  for (let index = 0; index < leading; index++) {
    cells.push({ date: shiftDate(first, index - leading), inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ date: `${today.slice(0, 7)}-${String(day).padStart(2, '0')}`, inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ date: shiftDate(cells[cells.length - 1].date, 1), inMonth: false });
  }
  return cells;
}
