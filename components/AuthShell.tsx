import { BrandMark } from './Brand';
import { ThemeSwitch } from './ThemeSwitch';

const points = [
  { title: 'Send requests', text: 'Ask for a change or report a problem, and talk it through with the team.' },
  { title: 'Follow progress', text: "See what we're working on, and anything that's waiting on you." },
  { title: 'See the work done', text: "A running log of everything we've done for you." },
];

/** Layout for the sign-in pages: a BeamX welcome panel on the left, the form on the right. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="auth">
      <aside className="auth__panel">
        <BrandMark size={460} tone="light" className="auth__watermark" />
        <a href="https://beamxsolutions.com" className="auth__back">← beamxsolutions.com</a>
        <div className="auth__pitch">
          <BrandMark size={52} tone="light" className="auth__mark" />
          <h2>Your projects with BeamX, in one place.</h2>
          <ul className="auth__points">
            {points.map((p) => (
              <li key={p.title}>
                <span className="auth__tick" aria-hidden>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                </span>
                <span><strong>{p.title}</strong><span>{p.text}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <p className="auth__foot">Hub is BeamX Solutions&rsquo; client portal and team workspace.</p>
      </aside>
      <div className="auth__form">
        <div className="auth__card">
          <div className="auth__theme"><ThemeSwitch /></div>
          {children}
        </div>
      </div>
    </main>
  );
}
