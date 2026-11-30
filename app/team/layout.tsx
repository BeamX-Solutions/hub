import { TeamShell } from '@/components/TeamShell';
import { staffPage } from '@/lib/auth';

export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  const me = await staffPage();
  return <TeamShell me={me}>{children}</TeamShell>;
}
