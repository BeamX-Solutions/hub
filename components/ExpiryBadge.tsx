import { daysFromNow, fmtDayYear } from '@/lib/format';

/** An expiry date with urgency: red once expired, amber within 14 days, blue within 30. Used on both sides. */
export function ExpiryBadge({ r, stopped = false }: { r: { days_left: number; expires_on: Date }; stopped?: boolean }) {
  const tone = stopped ? 'plain' : r.days_left < 0 ? 'red' : r.days_left <= 14 ? 'amber' : r.days_left <= 30 ? 'blue' : 'plain';
  const label = r.days_left < 0 ? `Expired ${daysFromNow(r.days_left)}` : `Expires ${daysFromNow(r.days_left)}`;
  return (
    <span className="expiry">
      <span className="nowrap">{fmtDayYear(r.expires_on)}</span>
      {tone === 'plain' ? <span className="small faint">{label.toLowerCase()}</span> : <span className={`badge badge--${tone}`}>{label}</span>}
    </span>
  );
}
