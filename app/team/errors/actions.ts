'use server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth';
import { deleteFixedErrors, setResolved } from '@/lib/errors';
import { fail, success, type FormState } from '@/lib/forms';

/** Mark one error (or all) fixed, reopen one, or clear the fixed list. Admins only. */
export async function manageErrors(_prev: FormState, form: FormData): Promise<FormState> {
  await requireAdmin();
  const op = String(form.get('op') ?? '');
  const id = Number(form.get('id'));
  if (op === 'resolve' && id > 0) await setResolved(id, true);
  else if (op === 'reopen' && id > 0) await setResolved(id, false);
  else if (op === 'resolve-all') await setResolved('all', true);
  else if (op === 'clear-fixed') await deleteFixedErrors();
  else return fail('Unknown action.');
  revalidatePath('/team', 'layout');
  return success(op === 'resolve' ? 'Marked fixed. You will be emailed if it happens again.'
    : op === 'reopen' ? 'Moved back to open.' : op === 'resolve-all' ? 'All marked fixed.' : 'Fixed errors cleared.');
}
