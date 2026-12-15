'use server';
import { requireStaff } from '@/lib/auth';
import { saveDocImage } from '@/lib/doc-images';
import { recordErrorSafely } from '@/lib/errors';

/** Uploads one image from the document editor (weekly reports, wiki). Returns its address for the Markdown. */
export async function uploadDocImage(form: FormData): Promise<{ src?: string; error?: string }> {
  const me = await requireStaff();
  const file = form.get('image');
  if (!(file instanceof Blob)) return { error: 'No image was sent.' };
  try {
    return await saveDocImage(file, me.id);
  } catch (e) {
    await recordErrorSafely({ source: 'server', name: 'DocImage', message: (e as Error).message, route: '/team/doc-images', method: 'POST' });
    return { error: 'The image couldn’t be saved. Try again in a moment.' };
  }
}
