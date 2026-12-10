'use client';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Markdown } from '@tiptap/markdown';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useRef, useState } from 'react';

// A document editor in the style of Word or Google Docs: a toolbar, a page, and pasting from Word or Google Docs keeps
// headings, lists and bold. What it saves is still Markdown (the form's `name` field), so reports and wiki pages are
// stored, read by Hub's rules and shown by components/Markdown.tsx exactly as before.
// Without JavaScript (and in the e2e tests) the plain text box it starts from is used as it is. So is a document with
// something the editor can't show (a table, say): editing it here would drop that part, so it opens as plain text.

/** Word sends lists as paragraphs styled "mso-list" with the bullet as text. This turns them back into real lists. */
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

function Toolbar({ editor, code }: { editor: Editor; code: boolean }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: e.isActive('heading', { level: 1 }) ? 'h1' : e.isActive('heading', { level: 2 }) ? 'h2' : e.isActive('heading', { level: 3 }) ? 'h3' : 'p',
      bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'), link: e.isActive('link'),
      bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), task: e.isActive('taskList'), quote: e.isActive('blockquote'),
      code: e.isActive('code'), codeBlock: e.isActive('codeBlock'),
      undo: e.can().undo(), redo: e.can().redo(),
    }),
  });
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
      {btn('❝', 'Quote', s.quote, () => run().toggleBlockquote().run())}
      {btn('―', 'Divider line', false, () => run().setHorizontalRule().run())}
      {code && <>
        <span className="doc-toolbar__sep" />
        {btn('</>', 'Code (in a line)', s.code, () => run().toggleCode().run(), { className: 'doc-toolbar__btn--code' })}
        {btn('{ }', 'Code block', s.codeBlock, () => run().toggleCodeBlock().run(), { className: 'doc-toolbar__btn--code' })}
      </>}
    </div>
  );
}

export function DocEditor({ name, id, defaultValue, placeholder = 'Start writing…', label, code = false, rows = 24 }: {
  name: string; id?: string; defaultValue: string; placeholder?: string; label?: string;
  /** Code buttons in the toolbar (for the wiki). */
  code?: boolean;
  rows?: number;
}) {
  const source = useRef<HTMLTextAreaElement>(null);
  const [ready, setReady] = useState(false);
  const [plain, setPlain] = useState(false);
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
      Markdown,
      Placeholder.configure({ placeholder }),
    ],
    editorProps: {
      attributes: { class: 'doc-editor__page doc-text', ...(label ? { 'aria-label': label } : {}) },
      transformPastedHTML: cleanWordHtml,
    },
    onCreate: ({ editor: e }) => {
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
      {plain && <p className="hint">This page has formatting the editor can&rsquo;t show (a table, for example), so it opens as plain text to keep all of it.</p>}
      <textarea ref={source} id={id} name={name} rows={rows} className="mono doc-editor__source" defaultValue={defaultValue} hidden={ready} readOnly={ready} />
      {editor && ready && <Toolbar editor={editor} code={code} />}
      <div className="doc-editor__desk" hidden={!ready}><EditorContent editor={editor} /></div>
    </div>
  );
}
