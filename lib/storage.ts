import 'server-only';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Where uploaded files are kept.
//  - Production: Supabase Storage, private bucket "hub-attachments", reached with the service role key
//    (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, set on Vercel only). Files are never public: Hub checks who
//    is asking, then hands out a link that expires after a minute.
//  - Development without those settings: a local folder (.local-uploads, gitignored).

const BUCKET = 'hub-attachments';
const LOCAL_DIR = path.join(process.cwd(), '.local-uploads');

const supabase = () => {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
};
export const storageConfigured = () => !!supabase() || !process.env.VERCEL;

const headers = (key: string, extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${key}`, apikey: key, ...extra });
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

let bucketReady = false;
async function ensureBucket(s: { url: string; key: string }) {
  if (bucketReady) return;
  const r = await fetch(`${s.url}/storage/v1/bucket`, {
    method: 'POST',
    headers: headers(s.key, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: 5 * 1024 * 1024 }),
  });
  // 200 = created; 400/409 with "already exists" = fine.
  if (!r.ok && !/already exists|Duplicate/i.test(await r.text())) throw new Error(`Could not create the storage bucket (${r.status}).`);
  bucketReady = true;
}

export async function putObject(objectPath: string, bytes: Uint8Array, contentType: string) {
  const s = supabase();
  if (s) {
    await ensureBucket(s);
    const r = await fetch(`${s.url}/storage/v1/object/${BUCKET}/${encodePath(objectPath)}`, {
      method: 'POST',
      headers: headers(s.key, { 'Content-Type': contentType, 'x-upsert': 'false', 'cache-control': 'private, max-age=0' }),
      body: Buffer.from(bytes),
    });
    if (!r.ok) throw new Error(`Upload failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
    return;
  }
  if (process.env.VERCEL) throw new Error('File storage is not set up: add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  const full = path.join(LOCAL_DIR, objectPath);
  if (!full.startsWith(LOCAL_DIR)) throw new Error('Bad path');
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
}

/** A short-lived link to the file in Supabase, or null when files are stored locally. */
export async function signedUrl(objectPath: string, downloadAs?: string): Promise<string | null> {
  const s = supabase();
  if (!s) return null;
  const r = await fetch(`${s.url}/storage/v1/object/sign/${BUCKET}/${encodePath(objectPath)}`, {
    method: 'POST',
    headers: headers(s.key, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ expiresIn: 60 }),
  });
  if (!r.ok) throw new Error(`Could not sign the file link (${r.status}).`);
  const { signedURL } = (await r.json()) as { signedURL: string };
  const url = new URL(`${s.url}/storage/v1${signedURL}`);
  if (downloadAs) url.searchParams.set('download', downloadAs);
  return url.toString();
}

/** Reads a stored file's bytes, from Supabase or the local folder. */
export async function getObject(objectPath: string): Promise<Buffer> {
  const s = supabase();
  if (!s) return readLocal(objectPath);
  const r = await fetch(`${s.url}/storage/v1/object/authenticated/${BUCKET}/${encodePath(objectPath)}`, { headers: headers(s.key) });
  if (!r.ok) throw new Error(`Could not read the file (${r.status}).`);
  return Buffer.from(await r.arrayBuffer());
}

/** Deletes stored files. Best effort: a file that is already gone is not an error. */
export async function removeObjects(objectPaths: string[]) {
  if (objectPaths.length === 0) return;
  const s = supabase();
  if (s) {
    const r = await fetch(`${s.url}/storage/v1/object/${BUCKET}`, {
      method: 'DELETE',
      headers: headers(s.key, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: objectPaths }),
    });
    if (!r.ok) throw new Error(`Could not delete files (${r.status}).`);
    return;
  }
  for (const p of objectPaths) {
    const full = path.join(LOCAL_DIR, p);
    if (full.startsWith(LOCAL_DIR)) await rm(full, { force: true });
  }
}

/** Reads a locally stored file (development only). */
export async function readLocal(objectPath: string): Promise<Buffer> {
  const full = path.join(LOCAL_DIR, objectPath);
  if (!full.startsWith(LOCAL_DIR)) throw new Error('Bad path');
  return readFile(full);
}
