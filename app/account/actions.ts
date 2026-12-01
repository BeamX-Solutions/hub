'use server';
import { revalidatePath } from 'next/cache';
import { requireStaff } from '@/lib/auth';
import { fail, success, type FormState } from '@/lib/forms';
import { newRecoveryCodes } from '@/lib/twofactor';

/** Replaces the signed-in staff member's recovery codes and shows the new ones once. */
export async function createRecoveryCodes(_prev: FormState, _form: FormData): Promise<FormState> {
  const me = await requireStaff();
  let codes: string[];
  try {
    codes = await newRecoveryCodes(me.id);
  } catch (e) {
    console.error('recovery codes failed', e);
    return fail('Could not create codes. Please try again.');
  }
  revalidatePath('/account');
  return success(
    'Save these somewhere safe, like your password manager. Each one works once. They will not be shown again, and any older codes have stopped working.',
    { codes },
  );
}
