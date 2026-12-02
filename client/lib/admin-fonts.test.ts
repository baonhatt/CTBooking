import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// The admin has one font, Inter (tailwind.config.ts fontFamily.sans, global.css body). A code staff read character by
// character uses CodeText (components/admin/common/CodeText.tsx), the one place with a monospace font.
// This test fails when a font is set anywhere else in client/** (toys excluded): a font-mono or font-[...] class,
// a fontFamily / font-family, or a <pre> / <code> / <kbd> / <samp> element (the browser draws those in monospace).

const CLIENT_DIR = fileURLToPath(new URL('..', import.meta.url));
const THIS_FILE = 'lib/admin-fonts.test.ts';

const FONT_PATTERN = /font-mono|font-serif|font-\[|fontFamily|font-family|<(pre|code|kbd|samp)[\s>]/;

// The places allowed to set a font: file (from client/) and a piece of the line
const ALLOWED = [
  // The one code style
  { file: 'components/admin/common/CodeText.tsx', snippet: "export const CODE_TEXT = 'font-mono" },
  // The HTML source of an email template (a developer view of markup)
  { file: 'pages/admin/EmailPreview.tsx', snippet: '<pre className="text-xs font-mono' },
  // Inter itself: the font file and the body font
  { file: 'global.css', snippet: "font-family: 'Inter';" },
  { file: 'global.css', snippet: 'font-family: "Inter", -apple-system' },
  // Inline code inside an article (post content written by editors)
  { file: 'global.css', snippet: 'font-family: ui-monospace, monospace;' },
  // The Excel file the export writes (opened in Excel, where Inter may not be installed)
  { file: 'lib/exportUtils.ts', snippet: "font-family: 'Segoe UI'" },
  // The editor's own "font" button for article text
  { file: 'components/admin/content/PostRichTextEditor.tsx', snippet: "'fontFamily'" }
];

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.css', '.html'];

function list_source_files(dir: string): string[] {
  const file_list: string[] = [];
  for (const entry_name of readdirSync(dir)) {
    if (entry_name === 'node_modules') continue;
    const entry_path = join(dir, entry_name);
    if (statSync(entry_path).isDirectory()) {
      file_list.push(...list_source_files(entry_path));
    } else if (SOURCE_EXTENSIONS.some((extension) => entry_name.endsWith(extension))) {
      file_list.push(entry_path);
    }
  }
  return file_list;
}

function find_font_lines(): string[] {
  const hit_list: string[] = [];
  for (const file_path of list_source_files(CLIENT_DIR)) {
    const file_name = relative(CLIENT_DIR, file_path).split(sep).join('/');
    if (file_name === THIS_FILE || /toy/i.test(file_name)) continue;
    readFileSync(file_path, 'utf8')
      .split(/\r?\n/)
      .forEach((line_text, line_index) => {
        if (!FONT_PATTERN.test(line_text)) return;
        const allowed = ALLOWED.some((item) => item.file === file_name && line_text.includes(item.snippet));
        if (!allowed) hit_list.push(`client/${file_name}:${line_index + 1}: ${line_text.trim()}`);
      });
  }
  return hit_list;
}

describe('admin fonts', () => {
  it('sets a font only in CodeText and the listed exceptions', () => {
    expect(find_font_lines()).toEqual([]);
  });

  it('still finds every listed exception (remove an entry when its place is gone)', () => {
    for (const item of ALLOWED) {
      const text = readFileSync(join(CLIENT_DIR, item.file), 'utf8');
      expect(text.includes(item.snippet), `${item.file}: ${item.snippet}`).toBe(true);
    }
  });
});
