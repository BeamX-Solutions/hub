import 'server-only';
import { randomBytes } from 'node:crypto';
import { db } from './db';
import { putObject } from './storage';

// Images in weekly reports and wiki pages (components/DocEditor.tsx uploads them; components/Markdown.tsx shows
// them). Not server actions: the caller checks that a staff member is asking. Only PNG, JPEG, GIF and WebP, told
// apart by their first bytes rather than the name or the browser's word, so nothing else (an SVG with a script,
// say) can be stored as an "image".

/** Under Vercel's 4.5 MB request limit. The editor shrinks large photos before sending them. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** The Markdown address of an image: the only image source Hub's pages show. */
export const DOC_IMAGE_PATH = /^\/files\/doc\/[A-Za-z0-9_-]{16,64}$/;

function sniff(b: Uint8Array): { type: string; ext: string } | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: 'image/png', ext: 'png' };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  const head6 = String.fromCharCode(...b.slice(0, 6));
  if (b.length > 6 && (head6 === 'GIF87a' || head6 === 'GIF89a')) return { type: 'image/gif', ext: 'gif' };
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return { type: 'image/webp', ext: 'webp' };
  return null;
}

/** Stores an image and returns its address, or a message about what's wrong with it. */
export async function saveDocImage(file: Blob, userId: number): Promise<{ src: string } | { error: string }> {
  if (file.size === 0) return { error: 'That image is empty.' };
  if (file.size > MAX_IMAGE_BYTES) return { error: 'That image is over 4 MB. Use a smaller one, or a screenshot of the part you need.' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) return { error: 'Only PNG, JPEG, GIF and WebP images can go in a document.' };
  const key = randomBytes(16).toString('base64url');
  const storagePath = `doc-images/${key}.${kind.ext}`;
  await putObject(storagePath, bytes, kind.type);
  await db()`insert into doc_images (key, storage_path, content_type, size_bytes, uploaded_by)
    values (${key}, ${storagePath}, ${kind.type}, ${bytes.length}, ${userId})`;
  return { src: `/files/doc/${key}` };
}

export async function getDocImage(key: string): Promise<{ storage_path: string; content_type: string } | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) return null;
  const [row] = await db()`select storage_path, content_type from doc_images where key = ${key}`;
  return (row as { storage_path: string; content_type: string } | undefined) ?? null;
}
