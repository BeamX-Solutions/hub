const tz = 'Africa/Lagos';

export const fmtDate = (d: Date | string) =>
  new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz });
export const fmtDateTime = (d: Date | string) =>
  new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz });

/** A date-only value (tasks.due_on) as "12 Dec". Postgres returns these as midnight UTC. */
export const fmtDay = (d: Date | string) =>
  new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** A date-only value with the year, e.g. "4 Dec 2026". */
export const fmtDayYear = (d: Date | string) =>
  new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** "in 3 days", "today", "2 days ago" for a number of days from today. */
export function daysFromNow(days: number): string {
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

/** Money as clients read it, e.g. "₦15,000" or "$120.50". */
export function fmtMoney(amount: number | string, currency = 'NGN'): string {
  const n = Number(amount);
  try {
    return new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
  } catch {
    return `${currency} ${n.toLocaleString('en-GB')}`;
  }
}

/** Today's date in Lagos as YYYY-MM-DD, for comparing with due dates. */
export const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: tz });
export const dayISO = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

export function timeAgo(d: Date | string) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days} d ago`;
  return fmtDate(d);
}

/** A length of time in hours, short: "40 min", "5 h", "2 d 3 h", "9 d". */
export function fmtHours(hours: number) {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 24) return `${Math.round(hours)} h`;
  const d = Math.floor(hours / 24), h = Math.round(hours - d * 24);
  return d < 3 && h > 0 ? `${d} d ${h} h` : `${Math.round(hours / 24)} d`;
}
