import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { homeFor } from '@/lib/session';

// Middleware normally redirects "/" already; this covers the case where the cookie is valid but the account is not.
export default async function Home() {
  const s = await getSession();
  redirect(s ? homeFor(s.kind) : '/login');
}
