'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { firstError } from '@/lib/validation';
import { createPage, deletePage, getPage, getRevision, pageIdByTitle, setPinned, updatePage } from '@/lib/wiki';

const fields = z.object({
  title: z.string().trim().min(1, 'Give the page a title.').max(160, 'Keep the title under 160 characters.')
    .refine((s) => !/[[\]|]/.test(s), 'Titles can’t contain [ ] or |, which are used for links between pages.'),
  body: z.string().max(100_000, 'That page is too long. Split it into several pages.'),
  section: z.string().trim().max(60, 'Keep the section name under 60 characters.').transform((s) => s || null),
});

// Logins belong in the Vault, which is encrypted and logs every reveal. Catch the obvious "password: hunter2".
// The value must be one word with a digit or symbol in it, so "Password: in the Vault" or "token: rotate monthly" pass.
const SECRET = /\b(password|passwd|pwd|passcode|api[ _-]?key|secret[ _-]?key|token)\s*[:=]\s*(?!.*vault)(?=\S*[\d!@#$%^&*_+=~?])\S{6,}(\s|$)/im;

const revalidate = (id: number, clientIds: (number | null)[]) => {
  revalidatePath('/team/wiki');
  revalidatePath(`/team/wiki/${id}`);
  for (const c of new Set(clientIds)) if (c) revalidatePath(`/team/clients/${c}`);
};

/** Creates a page, or saves an edit (when the form has an id and the version it was loaded at). */
export async function saveWikiPage(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const parsed = fields.safeParse({ title: form.get('title') ?? '', body: String(form.get('body') ?? '').replace(/\r\n?/g, '\n'), section: form.get('section') ?? '' });
  if (!parsed.success) return fail(firstError(parsed.error));
  const d = parsed.data;
  if (SECRET.test(d.body)) return fail('This looks like it contains a password or key. Put logins in the Vault and write “in the Vault” here instead.');
  const clientId = intOrNull(form, 'clientId');
  if (clientId && !(await getClient(clientId))) return fail('That client no longer exists.');
  const input = { ...d, clientId, pinned: form.get('pinned') === 'on' };

  const id = intOrNull(form, 'id');
  if (await pageIdByTitle(d.title, id ?? undefined)) return fail('Another page already has that title. Pick a different one.');
  if (!id) {
    const newId = await createPage(input, me.id);
    revalidate(newId, [clientId]);
    redirect(`/team/wiki/${newId}?saved=1`);
  }
  const page = await getPage(id);
  if (!page) return fail('That page has been deleted.');
  const saved = await updatePage(id, Number(form.get('version')), input, me.id);
  if (!saved) {
    return fail(`${page.updated_by_name ?? 'Someone'} saved this page while you were editing. Copy your changes, reload the page, and add them again.`);
  }
  revalidate(id, [clientId, page.client_id]);
  redirect(`/team/wiki/${id}?saved=1`);
}

/** Pin, unpin or delete (admins only). */
export async function manageWikiPage(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const page = await getPage(Number(form.get('id')));
  if (!page) return fail('That page has been deleted.');
  const op = String(form.get('op') ?? '');
  if (op === 'pin' || op === 'unpin') {
    await setPinned(page.id, op === 'pin');
    revalidate(page.id, [page.client_id]);
    return success(op === 'pin' ? 'Pinned to the top of the wiki.' : 'Unpinned.');
  }
  if (op === 'delete') {
    if (!me.isAdmin) return fail('Only admins can delete wiki pages.');
    await deletePage(page.id);
    revalidate(page.id, [page.client_id]);
    redirect('/team/wiki?deleted=1');
  }
  return fail('Unknown action.');
}

/** Puts an earlier version back. This is saved as a new version, so nothing is lost. */
export async function restoreRevision(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const page = await getPage(Number(form.get('id')));
  if (!page) return fail('That page has been deleted.');
  const rev = await getRevision(page.id, Number(form.get('revId')));
  if (!rev) return fail('That version could not be found.');
  if (rev.title !== page.title && (await pageIdByTitle(rev.title, page.id))) return fail(`Another page is now called “${rev.title}”, so this version can’t be restored as is.`);
  const ok = await updatePage(page.id, page.version, { title: rev.title, body: rev.body, section: page.section, clientId: page.client_id, pinned: page.pinned }, me.id);
  if (!ok) return fail('The page changed just now. Reload and try again.');
  revalidate(page.id, [page.client_id]);
  revalidatePath(`/team/wiki/${page.id}/history`);
  redirect(`/team/wiki/${page.id}?restored=1`);
}
