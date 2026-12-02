'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Highlights itself on its own page and on pages below it (unless exact). `also` lists other paths that count. */
export function NavLink({ href, children, exact = false, also = [], className = 'nav-link' }: {
  href: string; children: React.ReactNode; exact?: boolean; also?: string[]; className?: string;
}) {
  const path = usePathname();
  const under = (p: string) => path === p || path.startsWith(`${p}/`);
  const active = exact ? path === href : under(href) || also.some(under);
  return <Link href={href} className={className} aria-current={active ? 'page' : undefined}>{children}</Link>;
}
