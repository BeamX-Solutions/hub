'use client';
import { uploadDocImage } from '@/app/team/doc-images/actions';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Markdown } from '@tiptap/markdown';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useRef, useState } from 'react';

// A document editor in the style of Word or Google Docs: a toolbar, a page, tables and images, and pasting from Word
// or Google Docs keeps headings, lists, tables and bold. What it saves is still Markdown (the form's `name` field), so
// reports and wiki pages are stored, read by Hub's rules and shown by components/Markdown.tsx exactly as before.
// Without JavaScript (and in the e2e tests) the plain text box it starts from is used as it is. So is a document with
// something the editor can't show: editing it here would drop that part, so it opens as plain text.
// Images are uploaded as soon as they are added (app/team/doc-images/actions.ts) and written as
// ![name](/files/doc/<key>). Images pasted from other documents point at other sites, which Hub's pages don't load,
// so they are left out of a paste; the person adds them with the image button instead.

const DOC_IMAGE = /^\/files\/doc\/[A-Za-z0-9_-]{16,64}$/;
const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp)$/;

/** Word sends lists as paragraphs styled "mso-list" with the bullet as text. This turns them back into real lists. */
function cleanPastedHtml(html: string): string {
  if (!/<img|<table/i.test(html)) return cleanWordHtml(html);
  const doc = new DOMParser().parseFromString(cleanWordHtml(html), 'text/html');
  for (const img of Array.from(doc.querySelectorAll('img'))) if (!DOC_IMAGE.test(img.getAttribute('src') ?? '')) img.remove();
  // A Markdown table always has a header row. Word and Google Docs tables usually don't mark one, so the first row
  // becomes it (otherwise an empty header row would be added above the table).
  for (const table of Array.from(doc.querySelectorAll('table'))) {
    if (table.querySelector('th')) continue;
    const first = table.querySelector('tr');
    for (const td of Array.from(first?.querySelectorAll(':scope > td') ?? [])) {
      const th = doc.createElement('th');
      th.append(...Array.from(td.childNodes));
      td.replaceWith(th);
    }
  }
  return doc.body.innerHTML;
}

/** Large photos are made smaller in the browser before they are sent (under 4 MB, at most 2000 px across). */
async function shrink(file: File): Promise<File> {
  if (file.type === 'image/gif' || typeof createImageBitmap !== 'function') return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size <= 1.5 * 1024 * 1024) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const encode = (type: string) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, 0.85));
  // Screenshots stay PNG (sharp text) unless that is still too big; photos become JPEG.
  let blob = file.type === 'image/png' ? await encode('image/png') : null;
  if (!blob || blob.size > 3.5 * 1024 * 1024) blob = await encode('image/jpeg');
  if (!blob) return file;
  const name = file.name.replace(/\.[a-z0-9]+$/i, '') + (blob.type === 'image/png' ? '.png' : '.jpg');
  return new File([blob], name, { type: blob.type });
}

/** The words of a file name, as the image's description ("site-home_v2.png" → "site home v2"). */
const altFrom = (name: string) => name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/[[\]()]/g, '').trim().slice(0, 100) || 'Image';

function cleanWordHtml(html: string): string {
  if (!/mso-list|MsoListParagraph/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const isItem = (el: Element | null): el is HTMLElement =>
    !!el && el.tagName === 'P' && (/MsoListParagraph/i.test(el.className) || /mso-list:\s*l\d/i.test(el.getAttribute('style') ?? ''));
  const parents = new Set(Array.from(doc.querySelectorAll('p')).filter(isItem).map((p) => p.parentElement!));
  for (const parent of parents) {
    let stack: { level: number; list: HTMLElement }[] = [];
    for (const el of Array.from(parent.children)) {
      if (!isItem(el)) { stack = []; continue; }
      const level = Number((el.getAttribute('style') ?? '').match(/level(\d+)/i)?.[1] ?? 1);
      const marker = Array.from(el.querySelectorAll('span')).find((s) => /mso-list:\s*ignore/i.test(s.getAttribute('style') ?? ''));
      const ordered = /^\s*(\d+|[a-z]|[ivxlc]+)[.)]/i.test(marker?.textContent ?? '');
      marker?.remove();
      while (stack.length && stack[stack.length - 1].level > level) stack.pop();
      let top = stack[stack.length - 1];
      if (!top || top.level < level) {
        const list = doc.createElement(ordered ? 'ol' : 'ul');
        if (top?.list.lastElementChild) top.list.lastElementChild.append(list);
        else parent.insertBefore(list, el);
        top = { level, list };
        stack.push(top);
      }
      const li = doc.createElement('li');
      const p = doc.createElement('p');
      p.append(...Array.from(el.childNodes));
      li.append(p);
      top.list.append(li);
      el.remove();
    }
  }
  return doc.body.innerHTML;
}

const SAFE_LINK = /^(https?:\/\/|mailto:)/i;

/**
 * Tidies the editor's Markdown before it is saved: an empty line in the editor comes out as "&nbsp;", which would show
 * as text; and the editor escapes [ and ] in text, but wiki links ([[Page title]] or [[Page|label]]) must stay as typed.
 */
const tidy = (md: string) => md
  .replace(/^[ \t]*(&nbsp;|\u00a0)[ \t]*$/gm, '')
  .replace(/\\\[\\\[((?:\\.|[^\]\n\\])+?)\\\]\\\]/g, (_, inner: string) => `[[${inner.replace(/\\(.)/g, '$1')}]]`);

/** Words of a document, to check the editor kept all of them. Links may gain words (a bare URL becomes [url](url)), never lose any. */
const words = (md: string) => md.toLowerCase().replace(/\\(.)/g, '$1').match(/[\p{L}\p{N}]+/gu) ?? [];
function keepsEverything(before: string, after: string): boolean {
  const left = new Map<string, number>();
  for (const w of words(after)) left.set(w, (left.get(w) ?? 0) + 1);
  for (const w of words(before)) {
    const n = left.get(w) ?? 0;
    if (!n) return false;
    left.set(w, n - 1);
  }
  return true;
}

function Toolbar({ editor, code, onImage, uploading }: { editor: Editor; code: boolean; onImage: () => void; uploading: boolean }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: e.isActive('heading', { level: 1 }) ? 'h1' : e.isActive('heading', { level: 2 }) ? 'h2' : e.isActive('heading', { level: 3 }) ? 'h3' : 'p',
      bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'), link: e.isActive('link'),
      bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), task: e.isActive('taskList'), quote: e.isActive('blockquote'),
      code: e.isActive('code'), codeBlock: e.isActive('codeBlock'), table: e.isActive('table'),
      indent: e.can().sinkListItem('listItem') || e.can().sinkListItem('taskItem'),
      outdent: e.can().liftListItem('listItem') || e.can().liftListItem('taskItem'),
      undo: e.can().undo(), redo: e.can().redo(),
    }),
  });
  const item = () => (editor.isActive('taskItem') ? 'taskItem' : 'listItem');
  const run = () => editor.chain().focus();
  const btn = (label: string, title: string, active: boolean, onClick: () => void, opts: { disabled?: boolean; className?: string } = {}) => (
    <button type="button" title={title} aria-label={title} aria-pressed={active} disabled={opts.disabled}
      className={`doc-toolbar__btn ${opts.className ?? ''}`} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{label}</button>
  );
  const setLink = () => {
    if (s.link) { run().unsetLink().run(); return; }
    const url = window.prompt('Link address (https://…)', 'https://');
    if (!url || url === 'https://') return;
    const href = SAFE_LINK.test(url) ? url : `https://${url.replace(/^\/+/, '')}`;
    run().extendMarkRange('link').setLink({ href }).run();
  };
  return (
    <div className="doc-toolbar" role="toolbar" aria-label="Formatting">
      {btn('↶', 'Undo (Ctrl+Z)', false, () => run().undo().run(), { disabled: !s.undo })}
      {btn('↷', 'Redo (Ctrl+Y)', false, () => run().redo().run(), { disabled: !s.redo })}
      <span className="doc-toolbar__sep" />
      <select aria-label="Text style" value={s.block} onChange={(e) => {
        const v = e.target.value;
        if (v === 'p') run().setParagraph().run();
        else run().setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 }).run();
      }}>
        <option value="p">Normal text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>
      <span className="doc-toolbar__sep" />
      {btn('B', 'Bold (Ctrl+B)', s.bold, () => run().toggleBold().run(), { className: 'doc-toolbar__btn--b' })}
      {btn('I', 'Italic (Ctrl+I)', s.italic, () => run().toggleItalic().run(), { className: 'doc-toolbar__btn--i' })}
      {btn('S', 'Strikethrough', s.strike, () => run().toggleStrike().run(), { className: 'doc-toolbar__btn--s' })}
      {btn('🔗', s.link ? 'Remove link' : 'Add link', s.link, setLink)}
      <span className="doc-toolbar__sep" />
      {btn('•≡', 'Bulleted list', s.bullet, () => run().toggleBulletList().run())}
      {btn('1≡', 'Numbered list', s.ordered, () => run().toggleOrderedList().run())}
      {btn('☑', 'Checklist', s.task, () => run().toggleTaskList().run())}
      {btn('⇤', 'Decrease indent (Shift+Tab)', false, () => run().liftListItem(item()).run(), { disabled: !s.outdent })}
      {btn('⇥', 'Increase indent (Tab)', false, () => run().sinkListItem(item()).run(), { disabled: !s.indent })}
      {btn('❝', 'Quote', s.quote, () => run().toggleBlockquote().run())}
      {btn('―', 'Divider line', false, () => run().setHorizontalRule().run())}
      <span className="doc-toolbar__sep" />
      {btn('▦', 'Insert table', false, () => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), { disabled: s.table })}
      {btn(uploading ? '…' : '🖼', uploading ? 'Adding the image…' : 'Insert image (or paste or drag one in)', false, onImage, { disabled: uploading })}
      {btn('Tₓ', 'Clear formatting', false, () => run().unsetAllMarks().clearNodes().run(), { className: 'doc-toolbar__btn--clear' })}
      {code && <>
        <span className="doc-toolbar__sep" />
        {btn('</>', 'Code (in a line)', s.code, () => run().toggleCode().run(), { className: 'doc-toolbar__btn--code' })}
        {btn('{ }', 'Code block', s.codeBlock, () => run().toggleCodeBlock().run(), { className: 'doc-toolbar__btn--code' })}
      </>}
      {s.table && (
        <div className="doc-toolbar__table" role="group" aria-label="Table">
          <span className="small muted">Table:</span>
          {btn('+ Row', 'Add a row below', false, () => run().addRowAfter().run(), { className: 'doc-toolbar__btn--text' })}
          {btn('+ Column', 'Add a column to the right', false, () => run().addColumnAfter().run(), { className: 'doc-toolbar__btn--text' })}
          {btn('− Row', 'Delete this row', false, () => run().deleteRow().run(), { className: 'doc-toolbar__btn--text' })}
          {btn('− Column', 'Delete this column', false, () => run().deleteColumn().run(), { className: 'doc-toolbar__btn--text' })}
          {btn('Delete table', 'Delete the whole table', false, () => run().deleteTable().run(), { className: 'doc-toolbar__btn--text' })}
        </div>
      )}
    </div>
  );
}

/** Words in the document, shown under the page like Word's status bar. */
function WordCount({ editor }: { editor: Editor }) {
  const n = useEditorState({ editor, selector: ({ editor: e }) => e.getText().match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)?.length ?? 0 });
  return <div className="doc-editor__status small muted" aria-live="off">{n === 1 ? '1 word' : `${n.toLocaleString('en-GB')} words`}</div>;
}

export function DocEditor({ name, id, defaultValue, placeholder = 'Start writing…', label, code = false, rows = 24 }: {
  name: string; id?: string; defaultValue: string; placeholder?: string; label?: string;
  /** Code buttons in the toolbar (for the wiki). */
  code?: boolean;
  rows?: number;
}) {
  const source = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const live = useRef<Editor | null>(null); // the editor, for the paste and drop handlers (set up before it exists)
  const [ready, setReady] = useState(false);
  const [plain, setPlain] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [problem, setProblem] = useState('');

  /** Uploads images and puts them in the document at `at` (a position), or where the cursor is. */
  const addImages = async (e: Editor, files: File[], at?: number) => {
    const images = files.filter((f) => IMAGE_TYPES.test(f.type));
    if (!images.length) { if (files.length) setProblem('Only PNG, JPEG, GIF and WebP images can go in a document.'); return; }
    setProblem('');
    setUploading((n) => n + images.length);
    for (const file of images) {
      try {
        const form = new FormData();
        form.set('image', await shrink(file));
        const r = await uploadDocImage(form);
        if (r.error || !r.src) { setProblem(r.error ?? 'The image couldn’t be added.'); continue; }
        const image = { type: 'image', attrs: { src: r.src, alt: altFrom(file.name) } };
        // Dropped: where it was dropped. Otherwise on its own line, unless the cursor is on an empty line already.
        if (at != null) { e.chain().focus().insertContentAt(at, image).run(); at += 1; }
        else if (e.state.selection.$from.parent.textContent.trim()) e.chain().focus().insertContent({ type: 'paragraph', content: [image] }).run();
        else e.chain().focus().insertContent(image).run();
      } catch {
        setProblem('The image couldn’t be added. Check your connection, or reload the page if Hub was just updated.');
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        underline: false, // Markdown has no underline: it would be saved as raw HTML
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https', protocols: ['mailto'] },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      // Markdown tables hold one line of text per cell (line breaks are kept), so cells take paragraphs only.
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader.extend({ content: 'paragraph+' }),
      TableCell.extend({ content: 'paragraph+' }),
      Image.configure({ inline: true, allowBase64: false }),
      Markdown,
      Placeholder.configure({ placeholder }),
    ],
    editorProps: {
      attributes: { class: 'doc-editor__page doc-text', ...(label ? { 'aria-label': label } : {}) },
      transformPastedHTML: cleanPastedHtml,
      // An image on its own (a screenshot, "Copy image"): upload it. Word and Google Docs also put a picture of the
      // copied text on the clipboard; when the paste has text, that is ignored and the text is pasted as usual.
      handlePaste: (view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []).filter((f) => IMAGE_TYPES.test(f.type));
        if (!files.length || !live.current) return false;
        const html = event.clipboardData?.getData('text/html') ?? '';
        const text = html ? new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '' : event.clipboardData?.getData('text/plain') ?? '';
        if (text.trim()) return false;
        void addImages(live.current, files);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (moved || !files.length || !live.current) return false;
        event.preventDefault();
        void addImages(live.current, files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    },
    onCreate: ({ editor: e }) => {
      live.current = e;
      // Start from what is in the text box: someone may have typed before the editor loaded.
      const start = source.current?.value ?? defaultValue;
      e.commands.setContent(start, { contentType: 'markdown', emitUpdate: false });
      if (!keepsEverything(start, tidy(e.getMarkdown()))) { setPlain(true); return; }
      setReady(true);
    },
    onUpdate: ({ editor: e }) => { if (source.current) source.current.value = tidy(e.getMarkdown()); },
  });

  return (
    <div className={ready ? 'doc-editor doc-editor--ready' : 'doc-editor'}>
      {plain && <p className="hint">This page has formatting the editor can&rsquo;t show, so it opens as plain text to keep all of it.</p>}
      <textarea ref={source} id={id} name={name} rows={rows} className="mono doc-editor__source" defaultValue={defaultValue} hidden={ready} readOnly={ready} />
      {editor && ready && <Toolbar editor={editor} code={code} onImage={() => picker.current?.click()} uploading={uploading > 0} />}
      {ready && problem && <p className="notice notice--error doc-editor__problem" role="alert">{problem}</p>}
      <input ref={picker} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden
        onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; if (editor) void addImages(editor, files); }} />
      <div className="doc-editor__desk" hidden={!ready}><EditorContent editor={editor} /></div>
      {editor && ready && <WordCount editor={editor} />}
    </div>
  );
}
