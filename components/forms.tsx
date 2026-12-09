'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import type { FormState } from '@/lib/forms';
import { IconAlert, IconCheck } from './icons';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/** A form wired to a server action, showing its success or error message. Resets itself after success. */
export function ActionForm({ action, children, className = 'form', reset = true }: {
  action: Action; children: React.ReactNode; className?: string; reset?: boolean;
}) {
  const [state, formAction] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok && reset) ref.current?.reset(); }, [state, reset]);
  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      <FormMessage state={state} />
    </form>
  );
}

export function FormMessage({ state }: { state: FormState }) {
  if (state.error) return <p className="notice notice--error" role="alert"><IconAlert /><span>{state.error}</span></p>;
  if (state.ok) {
    return (
      <div className="notice" role="status">
        <IconCheck />
        <div className="notice__text">
          {state.ok}
          {state.link && <CopyLink url={state.link} />}
          {state.codes && <CodeList codes={state.codes} />}
        </div>
      </div>
    );
  }
  return null;
}

/**
 * A form's submit button. With `confirm`, the first click (or Enter in the form, which browsers turn into a
 * click on this button) asks the question inline instead, and only "Yes" submits.
 */
export function SubmitButton({ children, pending: pendingLabel, className = 'btn', name, value, confirm }: {
  children: React.ReactNode; pending?: string; className?: string; name?: string; value?: string; confirm?: string;
}) {
  const { pending } = useFormStatus();
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (!pending) setAsking(false); }, [pending]);
  if (confirm && asking) {
    return (
      <span className="confirm-ask" role="group" aria-label={confirm}>
        <span className="small">{confirm}</span>
        <button className={className} disabled={pending} name={name} value={value} autoFocus>
          {pending && pendingLabel ? pendingLabel : 'Yes'}
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setAsking(false)} disabled={pending}>Cancel</button>
      </span>
    );
  }
  return (
    <button className={className} disabled={pending} name={name} value={value}
      onClick={confirm ? (e) => { e.preventDefault(); setAsking(true); } : undefined}>
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}

/** A select that submits its form as soon as it changes (e.g. moving a task between columns). */
export function AutoSubmitSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const { pending } = useFormStatus();
  return <select {...props} disabled={pending || props.disabled} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

/** A small form for one-click actions like changing a status. Shows errors only. */
export function QuickForm({ action, children, className }: { action: Action; children: React.ReactNode; className?: string }) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className={className}>
      {children}
      {state.error && <p className="notice notice--error small" role="alert">{state.error}</p>}
    </form>
  );
}

export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-link">
      <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Link" />
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        onClick={async () => {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/** One-time codes shown once, with a button to copy them all. */
export function CodeList({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="codes">
      <ul className="codes__list mono">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        onClick={async () => {
          await navigator.clipboard.writeText(codes.join('\n'));
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? 'Copied' : 'Copy all'}
      </button>
    </div>
  );
}

export function PasswordInput({ id, name = 'password', autoComplete = 'current-password', minLength, required = true, placeholder }: {
  id: string; name?: string; autoComplete?: string; minLength?: number; required?: boolean; placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw">
      <input id={id} name={name} type={show ? 'text' : 'password'} autoComplete={autoComplete} required={required} minLength={minLength} placeholder={placeholder} />
      <button
        type="button"
        className="pw__toggle"
        onClick={() => setShow((s) => !s)}
        aria-pressed={show}
        aria-label={show ? 'Hide password' : 'Show password'}
        title={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  );
}

const iconProps = {
  viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2,
  strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false,
} as const;

function EyeIcon() {
  return (
    <svg {...iconProps}>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg {...iconProps}>
      <path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1" />
      <path d="M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
      <path d="M2 2l20 20" />
    </svg>
  );
}

/** A danger button that asks for confirmation inline before submitting. */
export function ConfirmButton({ children, confirm, name, value }: {
  children: React.ReactNode; confirm: string; name?: string; value?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className="btn btn--danger btn--sm" onClick={() => setAsking(true)}>{children}</button>;
  }
  return (
    <span className="row">
      <span className="small muted">{confirm}</span>
      <SubmitButton className="btn btn--danger btn--sm" name={name} value={value}>Yes</SubmitButton>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setAsking(false)}>Cancel</button>
    </span>
  );
}
