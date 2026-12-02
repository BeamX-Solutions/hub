import type { Monitor } from '@/lib/uptime';

/** Up / Down / Paused / Checking… for a monitored site. Clients see plainer words. */
export function UptimeBadge({ m, client = false }: { m: Pick<Monitor, 'status' | 'paused_at' | 'fail_streak'>; client?: boolean }) {
  if (m.paused_at) return <span className="badge badge--grey">Paused</span>;
  if (m.status === 'down') return <span className="badge badge--red"><span className="dot dot--down" />{client ? 'Having problems' : 'Down'}</span>;
  if (m.status === 'up' && m.fail_streak > 0 && !client) return <span className="badge badge--amber" title="The last check failed. One more failure marks it down."><span className="dot dot--warn" />Failing</span>;
  if (m.status === 'up') return <span className="badge badge--green"><span className="dot dot--up" />{client ? 'Online' : 'Up'}</span>;
  return <span className="badge badge--grey">{client ? 'Checking soon' : 'Waiting'}</span>;
}
