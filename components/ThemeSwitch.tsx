'use client';
import { useEffect, useState } from 'react';
import { THEME_COOKIE } from '@/lib/theme';

type Theme = 'light' | 'dark';

/** The theme on screen: a saved choice (html[data-theme]) or, without one, the device setting. */
function current(): Theme {
  const saved = document.documentElement.dataset.theme;
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function save(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  // A year; not secret. The root layout reads it so the next page renders in this theme straight away.
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * Sun and moon buttons. The one matching the theme on screen is always highlighted.
 * Until someone picks, the device setting decides (and the highlight follows it if it changes).
 */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => {
    setTheme(current());
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setTheme(current());
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const pick = (t: Theme) => { save(t); setTheme(t); };

  return (
    <div className="theme-switch" role="group" aria-label="Colour theme">
      <button type="button" className="theme-switch__btn" aria-pressed={theme === 'light'} onClick={() => pick('light')} title="Light theme">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden focusable="false">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
        <span className="sr-only">Light theme</span>
      </button>
      <button type="button" className="theme-switch__btn" aria-pressed={theme === 'dark'} onClick={() => pick('dark')} title="Dark theme">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
          <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
        </svg>
        <span className="sr-only">Dark theme</span>
      </button>
    </div>
  );
}
