'use client';
import { useRef, useState } from 'react';

/**
 * Six boxes for a 6-digit code (paste fills them all), or a single field for a recovery code.
 * Each box is its own form field (d1…d6), so the form still works without JavaScript;
 * the server joins them (lib/twofactor.ts codeFromForm).
 */
export function CodeInput({ allowRecovery = true, autoFocus = true }: { allowRecovery?: boolean; autoFocus?: boolean }) {
  const [recovery, setRecovery] = useState(false);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const fill = (start: number, text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, 6 - start).split('');
    digits.forEach((d, i) => { const el = boxes.current[start + i]; if (el) el.value = d; });
    boxes.current[Math.min(start + digits.length, 5)]?.focus();
  };

  if (recovery) {
    return (
      <div className="otp-wrap">
        <input name="code" required autoFocus autoComplete="off" spellCheck={false} className="code-input" placeholder="abcde-fghjk" aria-label="Recovery code" />
        <button type="button" className="btn btn--link small" style={{ justifySelf: 'start' }} onClick={() => setRecovery(false)}>Use the code from my app instead</button>
      </div>
    );
  }
  return (
    <div className="otp-wrap">
      <div className="otp" role="group" aria-label="6-digit code">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <input
            key={i}
            ref={(el) => { boxes.current[i] = el; }}
            name={`d${i + 1}`}
            inputMode="numeric"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            maxLength={1}
            required
            autoFocus={autoFocus && i === 0}
            aria-label={`Digit ${i + 1}`}
            onChange={(e) => {
              const v = e.currentTarget.value;
              if (v.length > 1 || /\D/.test(v)) { e.currentTarget.value = ''; fill(i, v); return; }
              if (v) boxes.current[i + 1]?.focus();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !e.currentTarget.value) boxes.current[i - 1]?.focus();
            }}
            onPaste={(e) => { e.preventDefault(); fill(i, e.clipboardData.getData('text')); }}
          />
        ))}
      </div>
      {allowRecovery && (
        <button type="button" className="btn btn--link small" style={{ justifySelf: 'start' }} onClick={() => setRecovery(true)}>
          Lost your phone? Use a recovery code instead.
        </button>
      )}
    </div>
  );
}
