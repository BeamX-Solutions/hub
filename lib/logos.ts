import 'server-only';
import { randomUUID } from 'node:crypto';
import { db } from './db';
import { putObject, removeObjects } from './storage';

// Client logos, for telling clients apart at a glance. Not server actions: callers check the session first.
// PNG, JPG and WebP only, recognised by their first bytes rather than the file name. SVG is left out on purpose:
// it can carry scripts.

export const MAX_LOGO_BYTES = 1024 * 1024;
export const LOGO_ACCEPT = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';

const TYPES = [
  { type: 'image/png', ext: 'png', magic: (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { type: 'image/jpeg', ext: 'jpg', magic: (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/webp', ext: 'webp', magic: (b: Uint8Array) => String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP' },
];

/** The content type for stored logo bytes, or null if they are not a PNG, JPG or WebP image. */
export const logoType = (bytes: Uint8Array) => TYPES.find((t) => t.magic(bytes))?.type ?? null;

/** Reads the "logo" field of a form: null if none was chosen, else the checked bytes or what's wrong. */
export async function readLogo(form: FormData): Promise<null | { error: string } | { bytes: Uint8Array; type: string; ext: string }> {
  const f = form.get('logo');
  if (!(f instanceof File) || f.size === 0) return null;
  if (f.size > MAX_LOGO_BYTES) return { error: 'That logo is over 1 MB. Use a smaller image (a 400 × 400 PNG is plenty).' };
  const bytes = new Uint8Array(await f.arrayBuffer());
  const t = TYPES.find((x) => x.magic(bytes));
  if (!t) return { error: 'The logo must be a PNG, JPG or WebP image.' };
  return { bytes, type: t.type, ext: t.ext };
}

/** Stores a new logo for the client and removes the old one. */
export async function setLogo(clientId: number, logo: { bytes: Uint8Array; type: string; ext: string }) {
  const storagePath = `logos/${clientId}/${randomUUID()}.${logo.ext}`;
  await putObject(storagePath, logo.bytes, logo.type);
  const [old] = await db()`select logo_path from clients where id = ${clientId}`;
  await db()`update clients set logo_path = ${storagePath} where id = ${clientId}`;
  if (old?.logo_path) await removeObjects([old.logo_path]).catch((e) => console.error('old logo not removed', e));
}

export async function removeLogo(clientId: number) {
  const [old] = await db()`select logo_path from clients where id = ${clientId}`;
  if (!old?.logo_path) return;
  await db()`update clients set logo_path = null where id = ${clientId}`;
  await removeObjects([old.logo_path]).catch((e) => console.error('logo not removed', e));
}
