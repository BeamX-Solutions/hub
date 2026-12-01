'use client';
import { useActionState, useEffect, useState } from 'react';
import { revealCredential } from '@/app/team/vault/actions';
import type { FormState } from '@/lib/forms';

const SHOW_FOR = 30; // seconds a revealed password or note stays on screen

/**
 * A "Reveal" button for one secret of one login. Clicking it asks the server, which logs the reveal
 * before answering. The value then shows with a Copy button and hides itself again; a 2FA code
 * shows until it expires.
 */
export function Reveal({ id, kind, label }: { id: number; kind: 'password' | 'notes' | 'code'; label: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(revealCredential, {});
  const [shown, setShown] = useState<{ value: string; ttl: number; at: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (state.reveal) setShown({ value: state.reveal.value, ttl: state.reveal.secondsLeft ?? SHOW_FOR, at: Date.now() });
  }, [state]);
  useEffect(() => {
    if (!shown) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [shown]);

  const left = shown ? Math.max(0, shown.ttl - Math.floor((now - shown.at) / 1000)) : 0;
  useEffect(() => { if (shown && left === 0) setShown(null); }, [shown, left]);

  if (shown && left > 0) {
    return (
      <div className={kind === 'notes' ? 'secret secret--block' : 'secret'}>
        {kind === 'notes' ? <pre className="secret__value">{shown.value}</pre> : <code className="secret__value">{shown.value}</code>}
        <span className="secret__tools">
          <CopyButton value={shown.value} />
          <button type="button" className="btn btn--link btn--sm" onClick={() => setShown(null)}>Hide</button>
          <span className="small faint">{kind === 'code' ? `changes in ${left}s` : `hides in ${left}s`}</span>
        </span>
      </div>
    );
  }
  return (
    <form action={action} className="secret-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kind" value={kind} />
      <button className="btn btn--ghost btn--sm" disabled={pending}>{pending ? 'Checking…' : label}</button>
      {state.error && <span className="small" style={{ color: 'var(--danger)' }} role="alert">{state.error}</span>}
    </form>
  );
}

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn--ghost btn--sm"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? 'Copied' : label}
    </button>
  );
}
