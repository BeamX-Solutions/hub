'use server';
import { revalidatePath } from 'next/cache';
import { requireClient } from '@/lib/auth';
import { fail, success, type FormState } from '@/lib/forms';
import { setPublicStatus } from '@/lib/status';

/** The client admin turns their public status page on (with a new link) or off. Only ever their own client. */
export async function setOwnPublicStatus(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireClient();
  if (me.role !== 'client_admin') return fail('Only your account admin can change the public status page.');
  const on = form.get('op') === 'on';
  await setPublicStatus(me.clientId, on);
  revalidatePath('/portal/status');
  revalidatePath(`/team/clients/${me.clientId}`);
  return success(on ? 'Your public status page is on. Share the link below.' : 'Your public status page is off. The old link no longer works.');
}
