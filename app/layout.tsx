import type { Metadata, Viewport } from 'next';
import { Montserrat } from 'next/font/google';
import { cookies } from 'next/headers';
import { THEME_COOKIE } from '@/lib/theme';
import './globals.css';

// Self-hosted by Next at build time: no request to Google when people use Hub.
const montserrat = Montserrat({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Hub', template: '%s · Hub' },
  description: 'BeamX Solutions client portal and team workspace.',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0f131a' },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // A saved light/dark choice (components/ThemeSwitch.tsx); without one, the device setting decides.
  const theme = (await cookies()).get(THEME_COOKIE)?.value;
  return (
    <html lang="en" className={montserrat.variable} data-theme={theme === 'light' || theme === 'dark' ? theme : undefined}>
      <body>{children}</body>
    </html>
  );
}
