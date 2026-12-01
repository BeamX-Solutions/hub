import { ACCEPT, MAX_FILES } from '@/lib/attachments';

/** "Attach files" picker for request forms. Checked again on the server (types, count, 4 MB in total). */
export function FileField({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? 'file-field file-field--compact' : 'field file-field'}>
      {!compact && <label htmlFor="files">Attach files (optional)</label>}
      <input id="files" name="files" type="file" multiple accept={ACCEPT} aria-label="Attach files" />
      <span className="hint">Screenshots, PDFs or documents: up to {MAX_FILES} files, 4 MB in total. For bigger files, paste a Google Drive link.</span>
    </div>
  );
}
