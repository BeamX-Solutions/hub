'use server';
import { revalidatePath } from 'next/cache';
import { requireStaff } from '@/lib/auth';
import { SheetError } from '@/lib/sheet';
import { applyImport, planImport, type ImportRow } from '@/lib/vault-import';

export type ImportState = {
  error?: string;
  ok?: string;
  key?: number;
  /** What the file holds, without any secret: only whether each row has one. */
  preview?: { rows: ImportRow[]; columns: string[]; unknownColumns: string[] };
};

const MAX_BYTES = 2 * 1024 * 1024;

/** Reads a spreadsheet of logins. "check" shows what would be added; "import" adds the new ones. */
export async function importLogins(_prev: ImportState, form: FormData): Promise<ImportState> {
  const me = await requireStaff();
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) return { error: 'Choose your spreadsheet (.xlsx or .csv) first.' };
  if (file.size > MAX_BYTES) return { error: 'That file is over 2 MB. Keep it to the logins only.' };

  let plan;
  try {
    plan = await planImport(Buffer.from(await file.arrayBuffer()), file.name);
  } catch (e) {
    if (e instanceof SheetError) return { error: e.message };
    console.error('vault import: reading failed', e);
    return { error: 'Hub couldn\'t read that file. Save it from Excel as .xlsx or .csv and try again.' };
  }
  if (plan.rows.length === 0) {
    return { error: 'No logins found. The sheet needs a heading row naming its columns, e.g. Name, Client, Website, Username, Password.' };
  }
  const preview = { rows: plan.rows, columns: plan.columns, unknownColumns: plan.unknownColumns };
  const fresh = plan.rows.filter((r) => r.status === 'new').length;
  if (form.get('mode') !== 'import') return { preview, key: Date.now() };
  if (fresh === 0) return { preview, error: 'Nothing new to add: every row is already in the vault or was skipped.' };

  try {
    const added = await applyImport(plan, me.id);
    revalidatePath('/team/vault');
    return { ok: `Added ${added} login${added === 1 ? '' : 's'} to the vault.`, key: Date.now() };
  } catch (e) {
    console.error('vault import: saving failed', e);
    revalidatePath('/team/vault');
    return { preview, error: 'Saving stopped part-way. Check the vault, then import the file again: logins already added are skipped.' };
  }
}
