'use client';
import { useActionState, useEffect, useState } from 'react';
import { revealCredential } from '@/app/team/vault/actions';
import type { FormState } from '@/lib/forms';

const SHOW_FOR = 30; // seconds a revealed password or note stays on screen

/**
 * Reveals one secret of one login. The server logs the reveal before answering. The value then shows
 * with Copy and hides itself again; a 2FA code shows with a countdown ring until it changes.
 *  - variant "field": a masked field with a Reveal button beside it (passwords)
 *  - variant "ring":  a "Show code" button, then the code with a countdown ring (2FA)
 *  - variant "block": a button, then the text as a block (notes)
 */
export function Reveal({ id, kind, label, variant = 'field' }: {
  id: number; kind: 'password' | 'notes' | 'code'; label: string; variant?: 'field' | 'ring' | 'block';
}) {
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

  const form = (button: React.ReactNode) => (
    <form action={action} className="secret-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kind" value={kind} />
      {button}
      {state.error && <span className="small" style={{ color: 'var(--danger)' }} role="alert">{state.error}</span>}
    </form>
  );
  const button = <button className="btn btn--ghost" disabled={pending}>{pending ? 'Checking…' : label}</button>;
  const open = shown && left > 0;

  if (variant === 'field') {
    return (
      <div className="ro-field">
        {open
          ? <code className="ro-field__value">{shown.value}</code>
          : <span className="ro-field__value ro-field__value--masked" aria-label="Hidden">••••••••••••</span>}
        {open ? (
          <span className="secret__tools">
            <CopyButton value={shown.value} />
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShown(null)}>Hide</button>
            <span className="small faint nowrap">{left}s</span>
          </span>
        ) : form(button)}
      </div>
    );
  }

  if (variant === 'ring') {
    if (!open) return form(button);
    const r = 24, c = 2 * Math.PI * r, frac = left / 30;
    return (
      <div className="code-ring">
        <svg viewBox="0 0 56 56" role="img" aria-label={`${left} seconds left`}>
          <circle cx="28" cy="28" r={r} fill="none" stroke="var(--border)" strokeWidth="4" />
          <circle cx="28" cy="28" r={r} fill="none" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform="rotate(-90 28 28)" />
          <text x="28" y="33" textAnchor="middle" fontSize="14" fontWeight="700" fill="var(--accent)">{left}</text>
        </svg>
        <div>
          <div className="code-ring__value">{shown.value.slice(0, 3)} {shown.value.slice(3)}</div>
          <div className="code-ring__hint">Refreshes every 30s · <CopyButton value={shown.value} /></div>
        </div>
      </div>
    );
  }

  // block (notes)
  if (!open) return form(button);
  return (
    <div className="secret secret--block">
      <pre className="secret__value">{shown.value}</pre>
      <span className="secret__tools">
        <CopyButton value={shown.value} />
        <button type="button" className="btn btn--link btn--sm" onClick={() => setShown(null)}>Hide</button>
        <span className="small faint">hides in {left}s</span>
      </span>
    </div>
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
