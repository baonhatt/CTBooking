// ============================================================
// CINESPHERE - Email layout kit
//
// In this file, in order:
//   1. ESCAPING          escapeHtml / escapeAttr (every outside value goes through these)
//   2. BRAND CONFIG      support email, hotline, company, customer site and admin site (set once per request from the env)
//   3. LOOK              the colours and fonts every mail uses (one accent colour, C25)
//   4. FORMATTING        money ("300.000 ₫"), date and time ("05/12/2026 14:14", Vietnam time), tel: links
//   5. SHELL             renderEmailShell: the one page frame every mail uses (accent stripe, logo, title, body, footer)
//   6. COMPONENTS        greeting, paragraph, code box, info table, note, button, link fallback, order summary
//
// HOW TO ADD A MAIL: build the body with the components below and wrap it with renderEmailShell().
// Never write a new <html> page by hand, and never rely on <style> classes for anything that matters:
// Gmail app and Outlook strip or ignore them, so every rule is written inline and the default sizes already fit a phone.
// The look (C25, email review of 02/12/2026): white card at most 600px wide with a thin accent stripe on top, blocks one
// under the other, black and grey text, ONE accent colour (#0369a1) for buttons and links, no gradient, no emoji, no
// red / green / yellow boxes, amounts in black. Every text and background colour is written out (mail apps in dark
// mode then invert it predictably), buttons are at least 44px high, and every footer says who sends the mail and why.
// ============================================================

// ---- ESCAPING ----

/** Makes a value safe to put in HTML text or in a quoted attribute. Missing values become an empty string. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** A link for href="...": only https (or http on localhost for development). Anything else becomes "#". */
export function escapeAttr(url: unknown): string {
  const text = String(url ?? '').trim();
  const allowed = /^https:\/\//i.test(text) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(text);
  return allowed ? escapeHtml(text) : '#';
}

// ---- BRAND CONFIG ----

export interface EmailBrand {
  /** Shown in the footer and used as the Reply-To address */
  supportEmail: string;
  /** The hotline of customer mails without a branch; never empty (falls back to the site-wide number, as on the web) */
  hotline: string;
  /** The company and its address, in every footer (as in the customer site's footer) */
  companyName: string;
  companyAddress: string;
  /** Public website, used for buttons such as "Xem vé của tôi" and for the logo picture */
  clientBaseUrl: string;
  /** The admin site, where the sign-in link of staff mails points when the request gives no admin address */
  adminBaseUrl: string;
}

const DEFAULT_SUPPORT_EMAIL = 'cinesphere0629@gmail.com';
const DEFAULT_CLIENT_BASE_URL = 'https://cinesphere.com.vn';
const DEFAULT_ADMIN_BASE_URL = 'https://admin.cinesphere.com.vn';
/** The company the customer site's footer names when a branch sets none (next-client Footer.tsx) */
const DEFAULT_COMPANY_NAME = 'Công ty TNHH CÔNG NGHỆ VR VIỆT NAM';
const DEFAULT_COMPANY_ADDRESS = 'Vạn Hạnh Mall, số 11 đường Sư Vạn Hạnh, Quận 10, Thành phố Hồ Chí Minh';

/** The site-wide hotline, the last fallback (the same number as DEFAULT_HOTLINE of next-client/src/lib/branch-hotline.ts) */
export const DEFAULT_HOTLINE = '036 643 1179';

function read_process_env(key: string): string {
  if (typeof process === 'undefined' || !process.env) return '';
  return String(process.env[key] || '').trim();
}

/** Contact details taken from the default branch (Quản lý chi nhánh). Used when the env does not set them. */
export type BranchBrandFallback = Partial<Pick<EmailBrand, 'supportEmail' | 'hotline' | 'companyName' | 'companyAddress'>>;

let branch_fallback: BranchBrandFallback = {};

/** Remembers the default branch's contact details for the next configureEmailBrand() call. */
export function setBranchBrandFallback(fallback: BranchBrandFallback): void {
  branch_fallback = { ...fallback };
}

/** Order of preference: env setting, then the default branch, then the built-in default. */
function read_brand(env?: any): EmailBrand {
  const pick = (key: string) => String(env?.[key] || '').trim() || read_process_env(key);
  return {
    supportEmail: pick('SUPPORT_EMAIL') || branch_fallback.supportEmail || DEFAULT_SUPPORT_EMAIL,
    hotline: pick('SUPPORT_HOTLINE') || branch_fallback.hotline || DEFAULT_HOTLINE,
    companyName: pick('COMPANY_NAME') || branch_fallback.companyName || DEFAULT_COMPANY_NAME,
    companyAddress: pick('COMPANY_ADDRESS') || branch_fallback.companyAddress || DEFAULT_COMPANY_ADDRESS,
    clientBaseUrl: (pick('VITE_CLIENT_BASE_URL') || DEFAULT_CLIENT_BASE_URL).replace(/\/+$/, ''),
    adminBaseUrl: (pick('ADMIN_BASE_URL') || DEFAULT_ADMIN_BASE_URL).replace(/\/+$/, '')
  };
}

let current_brand: EmailBrand = read_brand();

/**
 * Reads the brand settings from the worker env (c.env). Call it once per request, before a template is built.
 * On Cloudflare Workers the settings are not always in process.env, so the worker passes its env here.
 */
export function configureEmailBrand(env?: any): EmailBrand {
  current_brand = read_brand(env);
  return current_brand;
}

export function getEmailBrand(): EmailBrand {
  return current_brand;
}

// ---- LOOK ----

/** The colours of every mail: one accent colour, the rest black and greys */
export const EMAIL_COLORS = {
  // the grey around the card
  page: '#f4f4f5',
  // the card, and the light box of a code or a note
  card: '#ffffff',
  soft: '#fafafa',
  // every border and dividing line
  border: '#e4e4e7',
  // headings, amounts and codes
  strong: '#18181b',
  // body text
  text: '#3f3f46',
  // labels, notes, the footer
  muted: '#71717a',
  // buttons and links (white text on it reads at about 5.9:1)
  accent: '#0369a1'
};

const FONT_STACK = "'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/**
 * Codes read character by character (booking code, OTP, temporary password): the same font as the customer site's
 * code-text (Roboto Mono) where the reader has it, then the usual monospace fonts; Courier only as the very last one.
 */
const CODE_FONT_STACK = "'Roboto Mono', Consolas, 'SF Mono', Menlo, 'Courier New', monospace";

/**
 * The logo picture (next-client/public/email/logo.png: logo.svg drawn at 170 x 88 inside a 176 x 94 transparent picture,
 * with a soft white edge so it can be read on a dark background; Gmail does not show SVG). Shown at half size: the mark
 * is 44px high (the name under the mark would be about 5px high at 28px and could not be read).
 */
const LOGO_PATH = '/email/logo.png';
const LOGO_HEIGHT = 47;
const LOGO_WIDTH = 88;

export type EmailTheme = 'customer' | 'staff';

// ---- FORMATTING ----

/** 300000 -> "300.000 ₫" (as on the customer site). Text that is already a number ("300.000") is read too. */
export function formatMoney(amount: unknown): string {
  return `${Math.round(read_amount(amount)).toLocaleString('vi-VN')} ₫`;
}

/** A number out of 300000, "300000" or "300.000" (Vietnamese thousands dots); anything else is 0 */
function read_amount(amount: unknown): number {
  if (typeof amount === 'number') return Number.isFinite(amount) ? amount : 0;
  const text = String(amount ?? '').trim().replace(/[.\s₫đ]/g, '').replace(',', '.');
  const value = Number(text);
  return Number.isFinite(value) ? value : 0;
}

/** A date and time as "05/12/2026 14:14", Vietnam time; '' when the value is not a date */
export function formatDateTimeVn(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || '';
  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}

/** A hotline as a tel: link target (digits and a leading +) */
export function telHref(hotline: string): string {
  return `tel:${String(hotline || '').replace(/[^0-9+]/g, '')}`;
}

/** A hotline as a link the reader can tap to call */
export function emailTelLink(hotline: string): string {
  return `<a href="${escapeHtml(telHref(hotline))}" style="color:${EMAIL_COLORS.accent};text-decoration:none;white-space:nowrap;">${escapeHtml(hotline)}</a>`;
}

// ---- SHELL ----

export interface EmailShellOptions {
  theme: EmailTheme;
  /** The heading at the top of the body ("Đặt vé thành công"), also the page <title> */
  title: string;
  /** Hidden text that mail apps show next to the subject in the inbox list */
  preheader?: string;
  bodyHtml: string;
  /** Why the reader gets this mail, one sentence for the footer ("Bạn nhận email này vì đã đặt vé tại Cinesphere.") */
  reason: string;
  /** The hotline of the branch the booking was made at; the footer then says "hotline chi nhánh" */
  branchHotline?: string;
  /** The company of the booking's branch (its settings), instead of the default one */
  companyName?: string;
  companyAddress?: string;
}

function render_preheader(text: string): string {
  if (!text) return '';
  // The extra &zwnj;&nbsp; run stops the mail app from pulling body text into the preview
  const padding = '&zwnj;&nbsp;'.repeat(40);
  return `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(text)}${padding}</div>`;
}

/** The logo at the top left; staff mails add a small grey "Trang quản trị" next to it */
function render_logo(theme: EmailTheme): string {
  const brand = getEmailBrand();
  const logo = `<img src="${escapeAttr(`${brand.clientBaseUrl}${LOGO_PATH}`)}" width="${LOGO_WIDTH}" height="${LOGO_HEIGHT}" alt="Cinesphere" style="display:block;width:${LOGO_WIDTH}px;height:${LOGO_HEIGHT}px;border:0;outline:none;text-decoration:none;font-family:${FONT_STACK};font-size:16px;font-weight:700;color:${EMAIL_COLORS.strong};">`;
  if (theme !== 'staff') return logo;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td valign="middle">${logo}</td>
      <td valign="middle" style="padding-left:12px;font-family:${FONT_STACK};font-size:13px;color:${EMAIL_COLORS.muted};">Trang quản trị</td>
    </tr></table>`;
}

/** A mailto: link in the footer */
function email_mail_link(address: string): string {
  return `<a href="mailto:${escapeHtml(address)}" style="color:${EMAIL_COLORS.accent};text-decoration:none;">${escapeHtml(address)}</a>`;
}

/**
 * The footer of a transactional mail: how to get help (hotline and support email; staff ask their administrator),
 * why the reader gets the mail, then the company and its address. Left-aligned, 12px grey.
 */
function render_footer(options: EmailShellOptions): string {
  const brand = getEmailBrand();
  const help =
    options.theme === 'staff'
      ? 'Cần hỗ trợ, liên hệ quản trị viên của bạn.'
      : (() => {
          const branchHotline = String(options.branchHotline || '').trim();
          const hotline = branchHotline || brand.hotline || DEFAULT_HOTLINE;
          return `Cần hỗ trợ? Gọi hotline${branchHotline ? ' chi nhánh' : ''} ${emailTelLink(hotline)} trong giờ mở cửa, hoặc trả lời email này (${email_mail_link(brand.supportEmail)}).`;
        })();
  const companyName = String(options.companyName || '').trim() || brand.companyName;
  const companyAddress = String(options.companyAddress || '').trim() || brand.companyAddress;
  const lines = [help, escapeHtml(options.reason), `${escapeHtml(companyName)}<br>${escapeHtml(companyAddress)}`];

  return `<td bgcolor="${EMAIL_COLORS.card}" style="padding:20px 28px 24px;background-color:${EMAIL_COLORS.card};border-top:1px solid ${EMAIL_COLORS.border};font-family:${FONT_STACK};font-size:12px;line-height:1.6;color:${EMAIL_COLORS.muted};">${lines
    .map((line, index) => `<p style="margin:${index === 0 ? 0 : 8}px 0 0;font-size:12px;line-height:1.6;color:${EMAIL_COLORS.muted};">${line}</p>`)
    .join('')}</td>`;
}

/** The one page frame for every email. Table layout and inline styles, so it holds up in Gmail, Outlook and Apple Mail. */
export function renderEmailShell(options: EmailShellOptions): string {
  return `<!DOCTYPE html>
<html lang="vi" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(options.title)} - Cinesphere</title>
  <style>
    body { margin: 0; padding: 0; width: 100% !important; -webkit-text-size-adjust: 100%; }
    table { border-collapse: collapse; }
  </style>
</head>
<body bgcolor="${EMAIL_COLORS.page}" style="margin:0;padding:0;background-color:${EMAIL_COLORS.page};color:${EMAIL_COLORS.text};">
  ${render_preheader(options.preheader || '')}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${EMAIL_COLORS.page}" style="background-color:${EMAIL_COLORS.page};">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${EMAIL_COLORS.card}" style="width:100%;max-width:600px;background-color:${EMAIL_COLORS.card};border:1px solid ${EMAIL_COLORS.border};border-radius:8px;">
          <tr>
            <td height="4" bgcolor="${EMAIL_COLORS.accent}" style="height:4px;padding:0;font-size:0;line-height:4px;background-color:${EMAIL_COLORS.accent};border-radius:8px 8px 0 0;">&nbsp;</td>
          </tr>
          <tr>
            <td bgcolor="${EMAIL_COLORS.card}" style="padding:24px 28px 0;background-color:${EMAIL_COLORS.card};">${render_logo(options.theme)}</td>
          </tr>
          <tr>
            <td bgcolor="${EMAIL_COLORS.card}" style="padding:24px 28px 28px;background-color:${EMAIL_COLORS.card};font-family:${FONT_STACK};font-size:15px;line-height:1.6;color:${EMAIL_COLORS.text};">
              <h1 style="margin:0 0 12px;font-family:${FONT_STACK};font-size:22px;font-weight:700;line-height:1.3;color:${EMAIL_COLORS.strong};">${escapeHtml(options.title)}</h1>
              ${options.bodyHtml}
            </td>
          </tr>
          <tr>
            ${render_footer(options)}
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ---- COMPONENTS ----

/** "Chào <name>," — "Chào bạn," when the name is missing (the customer site calls the reader "bạn") */
export function emailGreeting(name?: string | null): string {
  return emailParagraph(`Chào ${String(name || '').trim() || 'bạn'},`);
}

/** A paragraph. The text is plain: it is escaped here. Use emailParagraphHtml when it holds markup you wrote yourself. */
export function emailParagraph(text: string): string {
  return emailParagraphHtml(escapeHtml(text));
}

export function emailParagraphHtml(html: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${EMAIL_COLORS.text};">${html}</p>`;
}

/** A section heading in the body ("Chi tiết đơn"): bold, normal case, a thin line under it */
export function emailSectionTitle(text: string): string {
  return `<div style="margin:24px 0 0;padding-bottom:8px;border-bottom:1px solid ${EMAIL_COLORS.border};font-size:15px;font-weight:700;color:${EMAIL_COLORS.strong};">${escapeHtml(text)}</div>`;
}

export interface CodeBoxOptions {
  label: string;
  value: string;
  /** A booking code or an OTP is big and spaced; a password (longer, any characters) is smaller and may wrap */
  kind?: 'code' | 'password';
  /** A small grey line right under the code (already-safe HTML), e.g. how staff read it */
  underCodeHtml?: string;
  /** Lines under the code (already-safe HTML), e.g. what to do with it and until when it works */
  linesHtml?: string[];
  /** One short grey line at the very bottom (already-safe HTML) */
  footnoteHtml?: string;
}

/** Font size and spacing of a code: big for a booking code or an OTP; smaller for a long one so it fits a 375px phone */
function code_value_style(value: string, kind: CodeBoxOptions['kind']): string {
  if (kind === 'password') return 'font-size:20px;letter-spacing:0.5px;word-break:break-all;';
  if (value.length > 10) return 'font-size:22px;letter-spacing:2px;word-break:break-all;';
  return 'font-size:32px;letter-spacing:4px;';
}

/** The framed code: booking code, OTP or a temporary password. A solid grey border, the code in black. */
export function emailCodeBox(options: CodeBoxOptions): string {
  const value = String(options.value || '');
  const lines = (options.linesHtml || [])
    .map((line, index) => `<div style="margin-top:${index === 0 ? 12 : 4}px;font-size:14px;line-height:1.5;color:${EMAIL_COLORS.text};">${line}</div>`)
    .join('');
  const underCode = options.underCodeHtml
    ? `<div style="margin-top:4px;font-size:12px;line-height:1.5;color:${EMAIL_COLORS.muted};">${options.underCodeHtml}</div>`
    : '';
  const footnote = options.footnoteHtml
    ? `<div style="margin-top:8px;font-size:13px;line-height:1.5;color:${EMAIL_COLORS.muted};">${options.footnoteHtml}</div>`
    : '';

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${EMAIL_COLORS.soft}" style="margin:8px 0 20px;border:1px solid ${EMAIL_COLORS.border};border-radius:8px;background-color:${EMAIL_COLORS.soft};">
  <tr>
    <td align="center" style="padding:20px 16px;font-family:${FONT_STACK};">
      <div style="font-size:13px;color:${EMAIL_COLORS.muted};">${escapeHtml(options.label)}</div>
      <div style="margin-top:6px;font-family:${CODE_FONT_STACK};${code_value_style(value, options.kind)}font-weight:700;line-height:1.25;color:${EMAIL_COLORS.strong};">${escapeHtml(value)}</div>
      ${underCode}${lines}${footnote}
    </td>
  </tr>
</table>`;
}

export interface InfoRow {
  label: string;
  /** Already-safe HTML (escape outside values yourself) */
  valueHtml: string;
}

/** Label / value pairs one under the other: the grey label, then the value in black (no side-by-side columns). */
export function emailInfoTable(rows: InfoRow[]): string {
  return rows
    .map(
      (row) => `<div style="margin:0 0 16px;">
  <div style="font-size:13px;line-height:1.5;color:${EMAIL_COLORS.muted};">${escapeHtml(row.label)}</div>
  <div style="font-size:15px;line-height:1.5;font-weight:600;color:${EMAIL_COLORS.strong};word-break:break-all;">${row.valueHtml}</div>
</div>`
    )
    .join('');
}

/** A light grey box for a note (security notes too): one style, no warning colours. The text is already-safe HTML. */
export function emailNote(html: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0;">
  <tr>
    <td bgcolor="${EMAIL_COLORS.soft}" style="padding:12px 16px;background-color:${EMAIL_COLORS.soft};border:1px solid ${EMAIL_COLORS.border};border-radius:8px;font-size:14px;line-height:1.6;color:${EMAIL_COLORS.text};">${html}</td>
  </tr>
</table>`;
}

/** A button that stays a button in Outlook (the colour is on the cell, not only on the link); 44px high. */
export function emailButton(label: string, url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:24px auto 8px;">
  <tr>
    <td align="center" bgcolor="${EMAIL_COLORS.accent}" style="border-radius:6px;background-color:${EMAIL_COLORS.accent};">
      <a href="${escapeAttr(url)}" target="_blank" style="display:inline-block;padding:12px 28px;font-family:${FONT_STACK};font-size:15px;font-weight:600;line-height:20px;color:#ffffff;text-decoration:none;border-radius:6px;">${escapeHtml(label)}</a>
    </td>
  </tr>
</table>`;
}

/** The link in plain text under a button, for mail apps that block buttons. */
export function emailLinkFallback(url: string): string {
  // A link that would not be accepted as a button target (not https) is not shown as text either
  if (escapeAttr(url) === '#') return '';
  // Only the link may break anywhere (a long address); the sentence breaks between words
  return `<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:${EMAIL_COLORS.muted};">Nếu nút không bấm được, hãy sao chép liên kết này vào trình duyệt:<br><a href="${escapeAttr(url)}" style="color:${EMAIL_COLORS.accent};word-break:break-all;">${escapeHtml(url)}</a></p>`;
}

/** A small grey line (already-safe HTML) */
export function emailMutedNote(html: string): string {
  return `<p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:${EMAIL_COLORS.muted};">${html}</p>`;
}

/** One line of an order: a package or a VR experience, how many, what it cost before the discount */
export interface ItemLine {
  name: string;
  quantity: number;
  unitPrice?: number;
  lineTotal: number;
  /** Plain text in grey under the line, e.g. "Phim: Dune: Part Two (166 phút), Blade Runner 2049 (164 phút)" */
  detail?: string;
}

export interface OrderSummaryOptions {
  lines: ItemLine[];
  /** Shown in grey when there is no line to show (an order whose lines are missing) */
  emptyText?: string;
  /** The amounts as numbers (or number text); the discount rows show only when the discount is above 0 */
  subtotal: unknown;
  discount: unknown;
  /** "Mã giảm giá FILM-50K", or "Giảm giá" when the code is not known */
  discountLabel: string;
  total: unknown;
}

/** A table row with a text on the left and an amount on the right */
function summary_row(label: string, amount: string, style: { size?: number; bold?: boolean; color?: string; topLine?: boolean; padding: string }): string {
  const look = `${style.topLine ? `border-top:1px solid ${EMAIL_COLORS.border};` : ''}font-size:${style.size || 14}px;${style.bold ? 'font-weight:700;' : ''}color:${style.color || EMAIL_COLORS.strong};`;
  return `<tr>
    <td style="padding:${style.padding};${look}">${label}</td>
    <td align="right" style="padding:${style.padding};${look}white-space:nowrap;">${amount}</td>
  </tr>`;
}

/**
 * The lines of an order and what it came to: one row per line ("Gói VIP × 2 ........ 300.000 ₫") with an optional grey
 * detail under it, then "Tạm tính" and the discount in grey when there is a discount, then "Tổng cộng" in bold black.
 */
export function emailOrderSummary(options: OrderSummaryOptions): string {
  const divider = `border-bottom:1px solid ${EMAIL_COLORS.border};`;
  const lineRows = options.lines.length
    ? options.lines
        .map((line) => {
          const name = `${escapeHtml(line.name)} &times; ${escapeHtml(line.quantity)}`;
          if (!line.detail) {
            return `<tr>
    <td style="padding:12px 0;${divider}font-size:14px;color:${EMAIL_COLORS.strong};">${name}</td>
    <td align="right" style="padding:12px 0 12px 12px;${divider}font-size:14px;color:${EMAIL_COLORS.strong};white-space:nowrap;">${formatMoney(line.lineTotal)}</td>
  </tr>`;
          }
          return `<tr>
    <td style="padding:12px 0 2px;font-size:14px;color:${EMAIL_COLORS.strong};">${name}</td>
    <td align="right" style="padding:12px 0 2px 12px;font-size:14px;color:${EMAIL_COLORS.strong};white-space:nowrap;">${formatMoney(line.lineTotal)}</td>
  </tr>
  <tr><td colspan="2" style="padding:0 0 12px;${divider}font-size:13px;line-height:1.5;color:${EMAIL_COLORS.muted};">${escapeHtml(line.detail)}</td></tr>`;
        })
        .join('')
    : `<tr><td colspan="2" style="padding:12px 0;${divider}font-size:13px;color:${EMAIL_COLORS.muted};">${escapeHtml(options.emptyText || '')}</td></tr>`;

  const discount = read_amount(options.discount);
  const discountRows =
    discount > 0
      ? summary_row('Tạm tính', formatMoney(options.subtotal), { color: EMAIL_COLORS.muted, padding: '12px 0 4px' }) +
        summary_row(escapeHtml(options.discountLabel), `&minus;${formatMoney(discount)}`, {
          color: EMAIL_COLORS.muted,
          padding: '4px 0 12px'
        })
      : '';
  const totalRow = summary_row('Tổng cộng', formatMoney(options.total), { size: 16, bold: true, topLine: discount > 0, padding: '12px 0' });

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0;line-height:1.5;">
  ${lineRows}
  ${discountRows}
  ${totalRow}
</table>`;
}
