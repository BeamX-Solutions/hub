'use client';
import { useEffect, useState } from 'react';
import { THEME_COOKIE } from '@/lib/theme';
type Theme = 'light' | 'dark' | null; // null = follow the device

function apply(theme: Theme) {
  const root = document.documentElement;
  if (theme) root.dataset.theme = theme;
  else delete root.dataset.theme;
  // A year; not secret, so readable by the page. The root layout reads it to render the right theme first time.
  document.cookie = theme
    ? `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`
    : `${THEME_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

/**
 * Sun and moon buttons. Pressing one forces that theme; pressing it again goes back to the device setting.
 */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(null);
  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    setTheme(t === 'light' || t === 'dark' ? t : null);
  }, []);

  const pick = (t: 'light' | 'dark') => {
    const next = theme === t ? null : t;
    setTheme(next);
    apply(next);
  };

  return (
    <div className="theme-switch" role="group" aria-label="Colour theme">
      <button
        type="button" className="theme-switch__btn" aria-pressed={theme === 'light'} onClick={() => pick('light')}
        title={theme === 'light' ? 'Light theme (click to follow your device)' : 'Light theme'}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden focusable="false">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
        <span className="sr-only">Light theme</span>
      </button>
      <button
        type="button" className="theme-switch__btn" aria-pressed={theme === 'dark'} onClick={() => pick('dark')}
        title={theme === 'dark' ? 'Dark theme (click to follow your device)' : 'Dark theme'}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
          <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
        </svg>
        <span className="sr-only">Dark theme</span>
      </button>
    </div>
  );
}
