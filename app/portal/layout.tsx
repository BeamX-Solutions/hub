import { PortalShell } from '@/components/PortalShell';
import { clientPage } from '@/lib/auth';

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const me = await clientPage();
  return <PortalShell me={me}>{children}</PortalShell>;
}
