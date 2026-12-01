/** What every form action returns. `key` changes on success so forms can reset themselves. */
export type FormState = {
  ok?: string; error?: string; key?: number; link?: string; codes?: string[];
  /** A secret shown once after a logged Reveal (vault). secondsLeft is set for 2FA codes. */
  reveal?: { value: string; secondsLeft?: number };
};

export const fail = (error: string): FormState => ({ error });
export const success = (ok: string, extra: Partial<FormState> = {}): FormState => ({ ok, key: Date.now(), ...extra });

/** Reads a trimmed string field, or null if it is empty. */
export const str = (form: FormData, k: string) => {
  const v = String(form.get(k) ?? '').trim();
  return v === '' ? null : v;
};
/** Reads a positive integer id field, or null. */
export const intOrNull = (form: FormData, k: string) => {
  const n = Number(form.get(k));
  return Number.isInteger(n) && n > 0 ? n : null;
};
