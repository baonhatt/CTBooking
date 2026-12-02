// ============================================================
// CINESPHERE - Email templates
//
// In this file, in order:
//   1. SUBJECTS          one place for every subject line (no emoji, normal case, "Cinesphere")
//   2. SMALL HELPERS     list parsing, branch hotline, movie list text, payment method words
//   3. CUSTOMER MAILS    booking confirmation, reset password, welcome, OTP (sign-in or sign-up)
//   4. STAFF MAILS       account created, password reset, password-change OTP, login OTP
//
// The page frame, colours and building blocks live in email-layout.ts. A template here only decides
// WHAT it says: build the body from the components and hand it to renderEmailShell().
// Wording follows the customer site: the reader is "bạn", the code is "mã đặt vé", amounts read "300.000 ₫".
// HOW TO ADD A MAIL: add its subject below, write get<Name>Template(), add a sample in admin/email-preview.ts,
// and add its email_type to mail-queue.ts and EmailLogsContent.tsx.
// ============================================================

import { formatDurationMinutes } from '../../shared/duration';
import {
  escapeHtml,
  escapeAttr,
  getEmailBrand,
  renderEmailShell,
  emailGreeting,
  emailParagraph,
  emailParagraphHtml,
  emailCodeBox,
  emailInfoTable,
  emailSectionTitle,
  emailNote,
  emailButton,
  emailLinkFallback,
  emailMutedNote,
  emailOrderSummary,
  emailTelLink,
  formatDateTimeVn,
  DEFAULT_HOTLINE,
  EMAIL_COLORS,
  type ItemLine,
  type EmailTheme
} from './email-layout';

export { escapeHtml, escapeAttr };

// ---- SUBJECTS ----

export const EMAIL_SUBJECTS = {
  welcome: 'Chào mừng bạn đến với Cinesphere',
  resetPassword: 'Đặt lại mật khẩu Cinesphere',
  // The code itself is not in the subject (it would show on a locked phone screen)
  otpLogin: 'Mã đăng nhập Cinesphere',
  otpRegister: 'Mã xác nhận đăng ký Cinesphere',
  staffLoginOtp: 'Mã đăng nhập trang quản trị Cinesphere',
  staffPasswordChangeOtp: 'Mã xác nhận đổi mật khẩu – quản trị Cinesphere',
  staffAccountCreated: 'Tài khoản quản trị Cinesphere của bạn đã được tạo',
  staffPasswordReset: 'Mật khẩu quản trị Cinesphere của bạn đã được đặt lại',
  /**
   * "Đặt vé thành công – Cinesphere Vạn Hạnh Mall". Never the booking code (it is the ticket: a subject shows on a locked
   * phone screen and in notifications), never an internal id. The first mail and a mail sent again use the same subject.
   */
  bookingConfirmation: (branchName?: string | null) => {
    const shortName = shortBranchName(branchName);
    return shortName ? `Đặt vé thành công – Cinesphere ${shortName}` : 'Đặt vé thành công – Cinesphere';
  }
};

/** A branch name without a leading "Cinesphere" ("Cinesphere Vạn Hạnh Mall" -> "Vạn Hạnh Mall"); '' when none */
export function shortBranchName(branchName?: string | null): string {
  return String(branchName || '')
    .trim()
    .replace(/^cinesphere\b[\s\-–—:·]*/i, '')
    .trim();
}

/** What a customer OTP is for: signing in (two-step sign-in) or confirming a new account */
export type OtpPurpose = 'login' | 'register';

export function otpSubjectOf(purpose: OtpPurpose): string {
  return purpose === 'register' ? EMAIL_SUBJECTS.otpRegister : EMAIL_SUBJECTS.otpLogin;
}

// ---- SMALL HELPERS ----

/** A JSON array in a string ('["A","B"]'), or a single plain value ("A"), as a list of strings. */
function parse_list(value: unknown): string[] {
  if (value === undefined || value === null || value === '') return [];
  if (Array.isArray(value)) return value.map((item) => String(item));
  const text = String(value);
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map((item) => String(item));
    return [String(parsed)];
  } catch {
    return [text];
  }
}

/**
 * The hotline of a branch, in the customer site's order: the "Hotline hỗ trợ" of its settings, then its phone
 * ('' when it has neither; the caller then falls back to the site-wide number).
 */
export function branchHotlineOf(phone: unknown, settings: unknown): string {
  let hotline = '';
  try {
    const parsed = typeof settings === 'string' ? (settings.trim() ? JSON.parse(settings) : null) : settings;
    const value = (parsed as { hotline?: unknown } | null)?.hotline;
    if (typeof value === 'string' || typeof value === 'number') hotline = String(value).trim();
  } catch {
    // Broken settings text means "no hotline here"
  }
  if (hotline) return hotline;
  return typeof phone === 'string' || typeof phone === 'number' ? String(phone).trim() : '';
}

/** "Phim: Dune: Part Two (166 phút), Blade Runner 2049 (164 phút)" — '' when there is no movie */
export function movieListText(movies: Array<{ title?: string | null; duration_min?: unknown }>): string {
  const parts = movies
    .filter((movie) => String(movie.title || '').trim())
    .map((movie) => {
      const length = formatDurationMinutes(movie.duration_min as any);
      return length ? `${String(movie.title).trim()} (${length})` : String(movie.title).trim();
    });
  return parts.length ? `Phim: ${parts.join(', ')}` : '';
}

/** Why the reader gets each mail: one sentence in the footer */
const EMAIL_REASONS = {
  booking: 'Bạn nhận email này vì đã đặt vé tại Cinesphere.',
  resetPassword: 'Bạn nhận email này vì có yêu cầu đặt lại mật khẩu cho tài khoản Cinesphere dùng địa chỉ này.',
  welcome: 'Bạn nhận email này vì vừa tạo tài khoản Cinesphere.',
  otpLogin: 'Bạn nhận email này vì có tài khoản Cinesphere dùng địa chỉ này.',
  otpRegister: 'Bạn nhận email này vì địa chỉ này vừa được dùng để đăng ký tài khoản Cinesphere.',
  staff: 'Bạn nhận email này vì có tài khoản nhân viên Cinesphere.'
};

/** The words for a payment method ("Thanh toán qua VietQR"); '' for a method the mail does not name */
const PAYMENT_METHOD_WORDS: Record<string, string> = {
  vietqr: 'VietQR',
  cash: 'tiền mặt tại quầy',
  card: 'thẻ ngân hàng'
};

// ---- CUSTOMER MAILS ----

/** What the booking confirmation shows. The caller builds it from the order (confirmation-email.ts). */
export interface BookingEmailData {
  bookingCode?: string | null;
  customerName?: string;
  /** The order belongs to an account (bookings.user_id): it then has a "Xem vé của tôi" button (the page needs sign-in) */
  hasAccount?: boolean;
  /** Older data: the movies of the order as a JSON array text (or one title), shown when no line carries its movies */
  movieTitle?: string;
  /** JSON array text in the same order as movieTitle */
  durationMin?: unknown;
  totalPrice?: number | string;
  originalTotal?: number | string;
  discountAmt?: number;
  voucherCode?: string | null;
  expiryDate?: string | null;
  /** When the order was made (bookings.created_at) and how it was paid (bookings.payment_method) */
  bookedAt?: string | null;
  paymentMethod?: string | null;
  branchName?: string | null;
  branchAddress?: string | null;
  branchPhone?: string | null;
  branchSettings?: string | null;
  /** The branch's opening hours from its schedule ("10:00", "22:00"), as on the booking page */
  branchOpensAt?: string | null;
  branchClosesAt?: string | null;
  packageLines?: ItemLine[];
  vrLines?: ItemLine[];
  /** A combo whose VR lines are missing: says so instead of showing nothing */
  vrEmptyNotice?: boolean;
}

/**
 * The order lines, with the older flat movie list put under the one package line when no line carries its movies.
 * looseNotes: grey lines shown above the lines (the movie list when it fits no single line, missing VR detail).
 */
function booking_lines(data: BookingEmailData): { lines: ItemLine[]; looseNotes: string[] } {
  const packageLines = [...(data.packageLines || [])];
  const vrLines = [...(data.vrLines || [])];
  const titles = parse_list(data.movieTitle);
  const durations = parse_list(data.durationMin);
  const flatMovies = movieListText(titles.map((title, index) => ({ title, duration_min: durations[index] })));

  const looseNotes: string[] = [];
  if (flatMovies && !packageLines.some((line) => line.detail)) {
    if (packageLines.length === 1) packageLines[0] = { ...packageLines[0], detail: flatMovies };
    else looseNotes.push(flatMovies);
  }
  if (data.vrEmptyNotice && vrLines.length === 0) looseNotes.push('Không có chi tiết gói VR.');
  return { lines: [...packageLines, ...vrLines], looseNotes };
}

/** The branch block: name, address, opening hours and a hotline to tap */
function booking_branch_block(data: BookingEmailData, hotline: string): string {
  const name = String(data.branchName || '').trim();
  if (!name) return '';
  const address = String(data.branchAddress || '').trim();
  const hours = data.branchOpensAt && data.branchClosesAt ? `Mở cửa ${escapeHtml(data.branchOpensAt)} – ${escapeHtml(data.branchClosesAt)} &middot; ` : '';
  const lines = [address ? escapeHtml(address) : '', `${hours}Hotline ${emailTelLink(hotline)}`].filter(Boolean);
  return `<div style="margin:0 0 8px;">
  <div style="font-size:15px;font-weight:700;color:${EMAIL_COLORS.strong};">${escapeHtml(name)}</div>
  <div style="margin-top:4px;font-size:14px;line-height:1.6;color:${EMAIL_COLORS.text};">${lines.join('<br>')}</div>
</div>`;
}

/** "Đặt lúc 02/12/2026 14:14 · Thanh toán qua VietQR" (each half only when known; no payment words for a 0 ₫ order) */
function booking_paid_line(data: BookingEmailData): string {
  const parts: string[] = [];
  const bookedAt = formatDateTimeVn(data.bookedAt);
  if (bookedAt) parts.push(`Đặt lúc ${bookedAt}`);
  const method = PAYMENT_METHOD_WORDS[String(data.paymentMethod || '').trim().toLowerCase()];
  const total = Number(String(data.totalPrice ?? '').replace(/[.\s₫đ]/g, ''));
  if (method && total > 0) parts.push(`Thanh toán qua ${method}`);
  return parts.length ? emailMutedNote(parts.map(escapeHtml).join(' &middot; ')) : '';
}

/**
 * The code box: the booking code, how staff read it (the ticket check screen has a box to type or scan it), what to do
 * with it, until when. A paid order always has a code (confirmation-email.ts makes one if it is missing); the note
 * without a code only guards a call with incomplete data.
 */
function booking_code_box(data: BookingEmailData): string {
  const bookingCode = String(data.bookingCode || '').trim();
  if (!bookingCode) return emailNote('Đơn của bạn đã được thanh toán. Gọi hotline chi nhánh để được hỗ trợ nhận vé.');
  const expiry = formatDateTimeVn(data.expiryDate);
  return emailCodeBox({
    label: 'Mã đặt vé',
    value: bookingCode,
    underCodeHtml: 'Nhân viên sẽ nhập hoặc quét mã này tại quầy.',
    linesHtml: [
      'Đưa mã đặt vé cho nhân viên tại quầy để nhận vé và vào xem.',
      expiry ? `Dùng được đến <strong>${escapeHtml(expiry)}</strong>` : ''
    ].filter(Boolean),
    footnoteHtml: 'Vé đã thanh toán không hủy được và không hoàn tiền.'
  });
}

/**
 * The way back to the tickets: an order of an account gets the "Xem vé của tôi" button (the account page needs sign-in);
 * a guest order gets a small line inviting to sign up with the same email (guest orders of that email join the account).
 */
function booking_account_part(data: BookingEmailData, baseUrl: string): string {
  if (data.hasAccount) return emailButton('Xem vé của tôi', `${baseUrl}/account`);
  return emailMutedNote(
    `Tạo tài khoản bằng email này để xem lại vé bất cứ lúc nào. <a href="${escapeAttr(`${baseUrl}/?register=1`)}" style="color:${EMAIL_COLORS.accent};">Tạo tài khoản</a>`
  );
}

/** The company of the booking's branch (its settings company_name / company_address, as the web footer shows) */
function branch_company(settings: unknown): { name: string; address: string } {
  try {
    const parsed = typeof settings === 'string' ? (settings.trim() ? JSON.parse(settings) : null) : settings;
    return {
      name: String((parsed as any)?.company_name || '').trim(),
      address: String((parsed as any)?.company_address || '').trim()
    };
  } catch {
    return { name: '', address: '' };
  }
}

export function getBookingEmailTemplate(baseUrlOrData: any, maybeData?: any): string {
  const data: BookingEmailData =
    typeof baseUrlOrData === 'object' && baseUrlOrData !== null ? baseUrlOrData : maybeData || {};
  const baseUrl = (typeof baseUrlOrData === 'string' ? baseUrlOrData : getEmailBrand().clientBaseUrl).replace(/\/+$/, '');

  const branchName = String(data.branchName || '').trim();
  const ownHotline = branchHotlineOf(data.branchPhone, data.branchSettings);
  const hotline = ownHotline || DEFAULT_HOTLINE;
  const { lines, looseNotes } = booking_lines(data);
  const discount = Number(data.discountAmt || 0);
  const expiry = formatDateTimeVn(data.expiryDate);
  const company = branch_company(data.branchSettings);

  const bodyHtml = [
    emailParagraph(`Chào ${String(data.customerName || '').trim() || 'bạn'}, cảm ơn bạn đã đặt vé tại ${branchName || 'Cinesphere'}.`),
    booking_code_box(data),
    booking_branch_block(data, hotline),
    emailSectionTitle('Chi tiết đơn'),
    looseNotes.length ? emailMutedNote(looseNotes.map(escapeHtml).join('<br>')) : '',
    emailOrderSummary({
      lines,
      emptyText: 'Không có chi tiết gói',
      subtotal: data.originalTotal ?? data.totalPrice,
      discount,
      discountLabel: data.voucherCode ? `Mã giảm giá ${data.voucherCode}` : 'Giảm giá',
      total: data.totalPrice
    }),
    booking_paid_line(data),
    booking_account_part(data, baseUrl)
  ]
    .filter(Boolean)
    .join('\n');

  // Never the code in the preview text: it shows on a locked phone screen (user, 02/12)
  const preheader = expiry ? `Dùng được đến ${expiry} · Mở thư để xem mã đặt vé` : 'Mở thư để xem mã đặt vé';

  return renderEmailShell({
    theme: 'customer',
    title: 'Đặt vé thành công',
    preheader,
    bodyHtml,
    reason: EMAIL_REASONS.booking,
    branchHotline: branchName ? hotline : '',
    companyName: company.name,
    companyAddress: company.address
  });
}

export function getResetPasswordEmailTemplate(link: string): string;
export function getResetPasswordEmailTemplate(baseUrl: string, link: string): string;
export function getResetPasswordEmailTemplate(arg1: string, arg2?: string): string {
  const link = arg2 || arg1;

  const bodyHtml = [
    emailGreeting(),
    emailParagraphHtml(
      'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Bấm nút bên dưới để tạo mật khẩu mới. Liên kết hết hạn sau <strong>60 phút</strong> và chỉ dùng được một lần.'
    ),
    emailButton('Đặt lại mật khẩu', link),
    emailLinkFallback(link),
    emailMutedNote('Không phải bạn yêu cầu? Bỏ qua email này, mật khẩu của bạn vẫn giữ nguyên.')
  ].join('\n');

  return renderEmailShell({
    theme: 'customer',
    title: 'Đặt lại mật khẩu',
    preheader: 'Bấm vào liên kết để tạo mật khẩu mới. Liên kết hết hạn sau 60 phút.',
    bodyHtml,
    reason: EMAIL_REASONS.resetPassword
  });
}

export function getWelcomeEmailTemplate(data: { customerName: string; email: string }, baseUrlStr?: string): string;
export function getWelcomeEmailTemplate(baseUrlStr: string, data: { customerName: string; email: string }): string;
export function getWelcomeEmailTemplate(arg1: any, arg2?: any): string {
  const data: { customerName: string; email: string } = typeof arg1 === 'string' ? arg2 : arg1;
  const baseUrl = String((typeof arg1 === 'string' ? arg1 : arg2) || getEmailBrand().clientBaseUrl).replace(/\/+$/, '');

  // What the customer can do with the account (no promise the site does not keep)
  const things = [
    'Đặt gói vé phim và gói trải nghiệm VR ngay trên web.',
    'Xem lại các đơn và mã đặt vé trong mục Đơn hàng của tôi.'
  ];

  const bodyHtml = [
    emailGreeting(data?.customerName),
    emailParagraphHtml(
      `Tài khoản của bạn đã được tạo với email <strong>${escapeHtml(data?.email || '')}</strong>. Từ giờ bạn có thể:`
    ),
    `<ul style="margin:0 0 8px;padding-left:20px;font-size:15px;line-height:1.6;color:${EMAIL_COLORS.text};">${things
      .map((text) => `<li style="margin:0 0 4px;color:${EMAIL_COLORS.text};">${escapeHtml(text)}</li>`)
      .join('')}</ul>`,
    emailButton('Đặt vé ngay', `${baseUrl}/`)
  ].join('\n');

  return renderEmailShell({
    theme: 'customer',
    title: 'Chào mừng bạn đến với Cinesphere',
    preheader: 'Tài khoản Cinesphere của bạn đã sẵn sàng.',
    bodyHtml,
    reason: EMAIL_REASONS.welcome
  });
}

/** The preview text of every OTP mail: how long the code lasts, never the code */
function otp_preheader(expiryMinutes: unknown): string {
  return `Mã có hiệu lực ${expiryMinutes} phút. Không đưa mã cho ai.`;
}

/** The words of a customer OTP mail, by what the code is for */
const OTP_WORDING: Record<OtpPurpose, { title: string; label: string; action: string; notYou: string }> = {
  login: {
    title: 'Mã đăng nhập của bạn',
    label: 'Mã đăng nhập',
    action: 'Nhập mã này để đăng nhập.',
    notYou: 'Không phải bạn? Bỏ qua email này.'
  },
  register: {
    title: 'Mã xác nhận đăng ký',
    label: 'Mã xác nhận',
    action: 'Nhập mã này để hoàn tất đăng ký tài khoản.',
    notYou: 'Không phải bạn đăng ký? Bỏ qua email này.'
  }
};

export function getOTPEmailTemplate(data: {
  customerName: string;
  email: string;
  otp: string;
  expiryMinutes: number;
  /** Sign-in (default) or sign-up: the two mails say different things */
  purpose?: OtpPurpose;
}): string {
  const purpose: OtpPurpose = data.purpose === 'register' ? 'register' : 'login';
  const wording = OTP_WORDING[purpose];

  const bodyHtml = [
    emailGreeting(data.customerName),
    emailParagraphHtml(`${escapeHtml(wording.action)} Tài khoản: <strong>${escapeHtml(data.email)}</strong>.`),
    emailCodeBox({
      label: wording.label,
      value: data.otp,
      linesHtml: [`Mã dùng được trong ${escapeHtml(data.expiryMinutes)} phút. Không đưa mã cho ai, kể cả nhân viên Cinesphere.`]
    }),
    emailMutedNote(escapeHtml(wording.notYou))
  ].join('\n');

  return renderEmailShell({
    theme: 'customer',
    title: wording.title,
    preheader: otp_preheader(data.expiryMinutes),
    bodyHtml,
    reason: purpose === 'register' ? EMAIL_REASONS.otpRegister : EMAIL_REASONS.otpLogin
  });
}

// ---- STAFF MAILS ----

const STAFF_THEME: EmailTheme = 'staff';

/** The sign-in page of the admin site (never the customer site) */
function default_staff_login_url(): string {
  return `${getEmailBrand().adminBaseUrl}/`;
}

function staff_account_block(email: string): string {
  return emailInfoTable([{ label: 'Email đăng nhập', valueHtml: escapeHtml(email || '') }]);
}

const STAFF_NOT_YOU = '<strong>Không phải bạn? Đổi mật khẩu ngay và báo quản trị viên.</strong>';

/** The temporary password, what happens at the first sign-in, and a button to the admin sign-in page */
function staff_password_parts(password: string, loginUrl: string, firstSignInWords: string): string[] {
  return [
    emailCodeBox({
      label: 'Mật khẩu tạm',
      value: password,
      kind: 'password',
      linesHtml: [`${escapeHtml(firstSignInWords)} Không đưa mật khẩu này cho ai.`]
    }),
    emailButton('Đăng nhập', loginUrl),
    emailLinkFallback(loginUrl)
  ];
}

export function getStaffAccountCreatedTemplate(data: {
  staffName: string;
  email: string;
  password: string;
  loginUrl?: string;
}): string {
  const loginUrl = data.loginUrl || default_staff_login_url();

  const bodyHtml = [
    emailGreeting(data.staffName),
    emailParagraph('Tài khoản quản trị của bạn đã được tạo. Đăng nhập trang quản trị bằng email và mật khẩu tạm dưới đây.'),
    staff_account_block(data.email),
    ...staff_password_parts(data.password, loginUrl, 'Lần đăng nhập đầu, hệ thống sẽ yêu cầu bạn đặt mật khẩu mới.')
  ].join('\n');

  return renderEmailShell({
    theme: STAFF_THEME,
    title: 'Tài khoản quản trị của bạn đã được tạo',
    preheader: 'Đăng nhập trang quản trị Cinesphere bằng mật khẩu tạm trong thư.',
    bodyHtml,
    reason: EMAIL_REASONS.staff
  });
}

export function getStaffPasswordResetTemplate(data: {
  staffName: string;
  email: string;
  newPassword: string;
  loginUrl?: string;
}): string {
  const loginUrl = data.loginUrl || default_staff_login_url();

  const bodyHtml = [
    emailGreeting(data.staffName),
    emailParagraph('Mật khẩu tài khoản quản trị của bạn đã được đặt lại. Đăng nhập bằng mật khẩu tạm dưới đây.'),
    staff_account_block(data.email),
    ...staff_password_parts(data.newPassword, loginUrl, 'Lần đăng nhập tới, hệ thống sẽ yêu cầu bạn đặt mật khẩu mới.')
  ].join('\n');

  return renderEmailShell({
    theme: STAFF_THEME,
    title: 'Mật khẩu của bạn đã được đặt lại',
    preheader: 'Đăng nhập trang quản trị Cinesphere bằng mật khẩu tạm trong thư.',
    bodyHtml,
    reason: EMAIL_REASONS.staff
  });
}

/** A staff OTP mail: what the code is for, the code with its lifetime, and what to do if it was not you */
function staff_otp_body(staffName: string | undefined, actionHtml: string, label: string, otp: string, expiryMinutes: number): string {
  return [
    emailGreeting(staffName),
    emailParagraphHtml(actionHtml),
    emailCodeBox({
      label,
      value: otp,
      linesHtml: [`Mã dùng được trong ${escapeHtml(expiryMinutes)} phút. Không đưa mã cho ai.`]
    }),
    emailNote(STAFF_NOT_YOU)
  ].join('\n');
}

export function getStaffPasswordChangeOTPTemplate(data: {
  staffName: string;
  email: string;
  otp: string;
  expiryMinutes: number;
}): string {
  return renderEmailShell({
    theme: STAFF_THEME,
    title: 'Mã xác nhận đổi mật khẩu',
    preheader: otp_preheader(data.expiryMinutes),
    reason: EMAIL_REASONS.staff,
    bodyHtml: staff_otp_body(
      data.staffName,
      `Nhập mã này để đổi mật khẩu cho tài khoản quản trị <strong>${escapeHtml(data.email)}</strong>.`,
      'Mã xác nhận',
      data.otp,
      data.expiryMinutes
    )
  });
}

export function getStaffLoginOTPTemplate(data: {
  staffName?: string;
  email: string;
  otp: string;
  expiryMinutes: number;
}): string {
  return renderEmailShell({
    theme: STAFF_THEME,
    title: 'Mã đăng nhập trang quản trị',
    preheader: otp_preheader(data.expiryMinutes),
    reason: EMAIL_REASONS.staff,
    bodyHtml: staff_otp_body(
      data.staffName,
      `Tài khoản quản trị <strong>${escapeHtml(data.email)}</strong> vừa đăng nhập. Nhập mã này để hoàn tất đăng nhập.`,
      'Mã đăng nhập',
      data.otp,
      data.expiryMinutes
    )
  });
}
