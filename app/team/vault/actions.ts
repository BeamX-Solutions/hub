'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth';
import { getClient, getProject } from '@/lib/clients';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { parseTotpKey } from '@/lib/totp';
import { listStaff } from '@/lib/users';
import { firstError, v } from '@/lib/validation';
import {
  CATEGORIES, createCredential, deleteCredential, getCredential, revealSecret, setAccess, setArchived, updateCredential,
  type RevealKind, type SecretInput,
} from '@/lib/vault';

const fields = z.object({
  label: z.string().trim().min(1, 'Give the login a label, e.g. "Truehost cPanel".').max(120, 'Keep the label under 120 characters.'),
  category: z.enum(CATEGORIES, { message: 'Choose a category.' }),
  url: v.optionalUrl,
  username: v.optionalText(200),
});

/** Adds a login, or saves changes to one (when the form has an id). */
export async function saveCredential(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const id = intOrNull(form, 'id');
  const existing = id ? await getCredential(id, me) : null;
  if (id && !existing) return fail('That login no longer exists.');

  const parsed = fields.safeParse({
    label: form.get('label'), category: form.get('category'), url: form.get('url'), username: form.get('vaultUsername'),
  });
  if (!parsed.success) return fail(firstError(parsed.error));

  // "internal" = BeamX's own account; otherwise a client, and the project must be one of theirs.
  const clientId = intOrNull(form, 'clientId');
  if (clientId && !(await getClient(clientId))) return fail('That client no longer exists.');
  const projectId = intOrNull(form, 'projectId');
  if (projectId) {
    const p = await getProject(projectId);
    if (!p || p.client_id !== clientId) return fail('That project belongs to a different client. Pick the client first.');
  }

  // Secrets: on edit, an empty box keeps what's stored; "remove" ticks clear it.
  const s: SecretInput = {};
  // Field names avoid "password"/"username" so browsers don't autofill or save the team member's own Hub login here.
  const password = String(form.get('vaultPassword') ?? '');
  if (password.length > 500) return fail('That password is too long.');
  if (password) s.password = password;
  else if (!existing || form.get('removePassword')) s.password = null;

  const totpRaw = String(form.get('totpSecret') ?? '').trim();
  if (totpRaw) {
    const key = parseTotpKey(totpRaw);
    if (!key) return fail('That 2FA setup key doesn\'t look right. Paste the key (letters A–Z and 2–7) or the whole otpauth:// link.');
    s.totpSecret = key;
  } else if (!existing || form.get('removeTotp')) s.totpSecret = null;

  const notes = String(form.get('notes') ?? '').trim();
  if (notes.length > 5000) return fail('Keep the notes under 5,000 characters.');
  if (notes) s.notes = notes;
  else if (!existing || form.get('removeNotes')) s.notes = null;

  const input = { clientId, projectId, ...parsed.data };
  let savedId = id;
  try {
    if (existing && id) await updateCredential(id, input, s, me.id);
    else savedId = await createCredential(input, s, me.id, form.get('restricted') !== 'on');
  } catch (e) {
    console.error('save credential failed', e);
    return fail('Could not save. Please try again.');
  }
  revalidatePath('/team/vault');
  redirect(`/team/vault/${savedId}?saved=1`);
}

const KINDS: RevealKind[] = ['password', 'notes', 'code'];

/** Shows one secret to the person who asked, after logging it. */
export async function revealCredential(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const id = intOrNull(form, 'id');
  const kind = String(form.get('kind')) as RevealKind;
  if (!id || !KINDS.includes(kind)) return fail('Nothing to reveal.');
  try {
    const r = await revealSecret(id, kind, me);
    if (!r) return fail(kind === 'code' ? 'This login has no 2FA key saved.' : `This login has no ${kind} saved.`);
    revalidatePath(`/team/vault/${id}`);
    return success('', { reveal: r });
  } catch (e) {
    console.error('reveal failed', e);
    return fail('Could not reveal it. If this keeps happening, check ENCRYPTION_KEY hasn\'t changed.');
  }
}

/** Archive, restore or (admins only) delete a login. */
export async function manageCredential(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const id = intOrNull(form, 'id');
  const c = id ? await getCredential(id, me) : null;
  if (!id || !c) return fail('That login no longer exists.');
  switch (String(form.get('op'))) {
    case 'archive':
      await setArchived(id, true, me.id);
      break;
    case 'restore':
      await setArchived(id, false, me.id);
      break;
    case 'delete':
      if (!me.isAdmin) return fail('Only admins can delete a login. Archive it instead.');
      await deleteCredential(id, me.id);
      revalidatePath('/team/vault');
      redirect('/team/vault?deleted=1');
    // eslint-disable-next-line no-fallthrough -- redirect() never returns
    default:
      return fail('Unknown change.');
  }
  revalidatePath('/team/vault');
  revalidatePath(`/team/vault/${id}`);
  return success(c.archived_at ? `${c.label} is back in the vault.` : `${c.label} is archived. Find it under "Archived".`);
}

/** Admins only: share a login with everyone on the team, or only with admins and the people ticked. */
export async function setCredentialAccess(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  if (!me.isAdmin) return fail('Only admins can change who sees a login.');
  const id = intOrNull(form, 'id');
  const c = id ? await getCredential(id, me) : null;
  if (!id || !c) return fail('That login no longer exists.');
  const everyone = form.get('everyone') === 'yes';
  // Only active team members who aren't admins (admins see everything anyway).
  const allowed = new Set((await listStaff()).filter((u) => u.active && u.role !== 'admin').map((u) => u.id));
  const picked = [...new Set(form.getAll('people').map(Number))].filter((n) => allowed.has(n));
  await setAccess(id, everyone, picked, me.id);
  revalidatePath('/team/vault');
  revalidatePath(`/team/vault/${id}`);
  return success(everyone ? 'Everyone on the team can see this login.'
    : picked.length ? `Only admins and ${picked.length === 1 ? '1 other person' : `${picked.length} other people`} can see this login.`
    : 'Only admins can see this login.');
}
