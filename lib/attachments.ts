import 'server-only';
import { randomUUID } from 'node:crypto';
import { db } from './db';
import { putObject } from './storage';

// File attachments on requests and their messages. Not server actions: callers check the session and the
// request's client first. Clients never get attachments on internal notes (listAttachments / getAttachment).

/** Vercel accepts at most 4.5 MB per request, so a message's files must fit in 4 MB together. */
export const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
export const MAX_FILES = 5;

// Allowed types, by extension. SVG and HTML are left out on purpose: they can carry scripts.
const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
};
export const ACCEPT = Object.keys(TYPES).map((e) => `.${e}`).join(',');
export const isImage = (contentType: string) => contentType.startsWith('image/');

export type Attachment = {
  id: number; request_id: number; comment_id: number | null; filename: string; content_type: string;
  size_bytes: number; internal: boolean; storage_path: string; created_at: Date; client_id: number;
};

/** Reads the "files" field of a form. Returns the files to save, or a message about what's wrong. */
export function readFiles(form: FormData): { files: File[] } | { error: string } {
  return checkFiles(form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0));
}

/** Whether a file of this name may be attached (by extension). */
export const allowedFile = (name: string) => !!TYPES[name.split('.').pop()?.toLowerCase() ?? ''];

/** The same limits for files from anywhere (a form, or an emailed reply). */
export function checkFiles(files: File[]): { files: File[] } | { error: string } {
  if (files.length > MAX_FILES) return { error: `Attach up to ${MAX_FILES} files at a time.` };
  let total = 0;
  for (const f of files) {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!TYPES[ext]) return { error: `${f.name}: that kind of file can't be attached. Images, PDF, Word, Excel, CSV, text and ZIP are fine.` };
    total += f.size;
  }
  if (total > MAX_TOTAL_BYTES) return { error: 'Those files are over 4 MB together. Attach fewer or smaller files, or share a Google Drive link instead.' };
  return { files };
}

/** A safe file name for storage and downloads: no folders, no odd characters, sensible length. */
const cleanName = (name: string) => {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.replace(/[^\w.\- ()]+/g, '_').replace(/\s+/g, ' ').trim().slice(-120);
  return cleaned || 'file';
};

/** Stores the files and records them. Returns how many could not be saved (the message itself is kept). */
export async function saveAttachments(files: File[], a: { requestId: number; commentId: number | null; userId: number; internal: boolean }): Promise<number> {
  let failed = 0;
  for (const f of files) {
    try { await saveOne(f, a); } catch (e) { failed++; console.error('attachment upload failed', f.name, e); }
  }
  return failed;
}

async function saveOne(f: File, a: { requestId: number; commentId: number | null; userId: number; internal: boolean }) {
  const sql = db();
  {
    const ext = f.name.split('.').pop()!.toLowerCase();
    const filename = cleanName(f.name);
    const storagePath = `requests/${a.requestId}/${randomUUID()}-${filename.replace(/ /g, '_')}`;
    await putObject(storagePath, new Uint8Array(await f.arrayBuffer()), TYPES[ext]);
    await sql`insert into request_attachments (request_id, comment_id, uploaded_by, filename, content_type, size_bytes, storage_path, internal)
              values (${a.requestId}, ${a.commentId}, ${a.userId}, ${filename}, ${TYPES[ext]}, ${f.size}, ${storagePath}, ${a.internal})`;
  }
}

const select = (sql: ReturnType<typeof db>) => sql`
  select a.*, r.client_id from request_attachments a join requests r on r.id = a.request_id`;

export async function listAttachments(requestId: number, includeInternal: boolean): Promise<Attachment[]> {
  const sql = db();
  return sql<Attachment[]>`${select(sql)} where a.request_id = ${requestId} ${includeInternal ? sql`` : sql`and not a.internal`} order by a.id`;
}

export async function getAttachment(id: number): Promise<Attachment | null> {
  const sql = db();
  const [row] = await sql<Attachment[]>`${select(sql)} where a.id = ${id}`;
  return row ?? null;
}

export const fmtSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
