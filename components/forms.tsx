'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import type { FormState } from '@/lib/forms';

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
  if (state.error) return <p className="notice notice--error" role="alert">{state.error}</p>;
  if (state.ok) {
    return (
      <div className="notice" role="status">
        {state.ok}
        {state.link && <CopyLink url={state.link} />}
        {state.codes && <CodeList codes={state.codes} />}
      </div>
    );
  }
  return null;
}

export function SubmitButton({ children, pending: pendingLabel, className = 'btn', name, value }: {
  children: React.ReactNode; pending?: string; className?: string; name?: string; value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending} name={name} value={value}>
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

export function PasswordInput({ id, name = 'password', autoComplete = 'current-password', minLength }: {
  id: string; name?: string; autoComplete?: string; minLength?: number;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw">
      <input id={id} name={name} type={show ? 'text' : 'password'} autoComplete={autoComplete} required minLength={minLength} />
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShow((s) => !s)} aria-pressed={show}>
        {show ? 'Hide' : 'Show'}
      </button>
    </div>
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
