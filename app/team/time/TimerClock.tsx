'use client';
import { useEffect, useState } from 'react';

/** Elapsed time since `startedAt`, ticking every second (h:mm:ss). */
export function TimerClock({ startedAt }: { startedAt: string }) {
  const start = Date.parse(startedAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - start) / 1000));
  const text = `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return <span className="timer__clock" aria-live="off" suppressHydrationWarning>{text}</span>;
}
