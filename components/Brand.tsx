import Link from 'next/link';

export function Brand({ href = '/', sub }: { href?: string; sub?: string }) {
  return (
    <Link href={href} className="brand">
      <span className="brand__mark" aria-hidden>R</span>
      <span>
        Relay
        {sub && <span className="brand__sub">{sub}</span>}
      </span>
    </Link>
  );
}
