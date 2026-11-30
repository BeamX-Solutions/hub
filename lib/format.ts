const tz = 'Africa/Lagos';

export const fmtDate = (d: Date | string) =>
  new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz });
export const fmtDateTime = (d: Date | string) =>
  new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz });

/** A date-only value (tasks.due_on) as "12 Dec". Postgres returns these as midnight UTC. */
export const fmtDay = (d: Date | string) =>
  new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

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
