import Link from 'next/link';

/**
 * The BeamX "X" mark, redrawn as SVG from the logo on beamxsolutions.com so it stays sharp at any size.
 * The long stroke uses --brand-navy, which lightens in dark mode so it stays visible.
 * tone="light" makes the long stroke white, for use on the brand-blue panel.
 */
export function BrandMark({ size = 28, tone = 'auto', className = 'brand__mark' }: {
  size?: number; tone?: 'auto' | 'light'; className?: string;
}) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 180 180" aria-hidden focusable="false">
      <polygon points="22,166 89.6,93.8 148,14 80.4,86.2" fill={tone === 'light' ? '#ffffff' : 'var(--brand-navy)'} />
      <polygon points="57,14 102.9,61.8 141,116 95.1,68.2" fill="#008BD8" />
      <polygon points="73,14 119.4,62.8 158,118 111.6,69.2" fill="#F27900" />
    </svg>
  );
}

export function Brand({ href = '/', sub, tone = 'auto' }: { href?: string; sub?: string; tone?: 'auto' | 'light' }) {
  return (
    <Link href={href} className="brand">
      <BrandMark tone={tone} />
      <span>
        Hub
        {sub && <span className="brand__sub">{sub}</span>}
      </span>
    </Link>
  );
}
