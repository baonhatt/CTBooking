import { describe, it, expect } from 'vitest';
import {
  escapeHtml,
  escapeAttr,
  getBookingEmailTemplate,
  getResetPasswordEmailTemplate,
  getWelcomeEmailTemplate,
  getOTPEmailTemplate,
  getStaffAccountCreatedTemplate,
  getStaffPasswordResetTemplate,
  getStaffPasswordChangeOTPTemplate,
  getStaffLoginOTPTemplate,
  EMAIL_SUBJECTS,
  otpSubjectOf,
  movieListText,
  branchHotlineOf
} from './email-templates';
import { configureEmailBrand, formatMoney, formatDateTimeVn, DEFAULT_HOTLINE } from './email-layout';
import { htmlToPlainText } from '../routes/mail-service';

// A name that would add a link and a script if it reached an email unescaped
const EVIL = '<a href="http://evil.test">click</a><script>alert(1)</script>';

/** The text must show up as plain characters, never as a tag. */
function expectEscaped(html: string) {
  expect(html).not.toContain('<script>alert(1)</script>');
  expect(html).not.toContain('<a href="http://evil.test">');
  expect(html).toContain('&lt;a href=&quot;http://evil.test&quot;&gt;click&lt;/a&gt;');
}

describe('escapeHtml', () => {
  it('turns the five special characters into entities', () => {
    expect(escapeHtml('<a href="x" title=\'y\'>&</a>')).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  });

  it('does not escape twice in one pass and keeps ordinary text, Vietnamese included', () => {
    expect(escapeHtml('Nguyễn Văn A - Chi nhánh 1')).toBe('Nguyễn Văn A - Chi nhánh 1');
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });

  it('turns missing values into an empty string and numbers into text', () => {
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(12)).toBe('12');
  });
});

describe('escapeAttr', () => {
  it('keeps an https link, escaped', () => {
    expect(escapeAttr('https://cinesphere.com.vn/login?a=1&b=2')).toBe('https://cinesphere.com.vn/login?a=1&amp;b=2');
  });

  it('allows http only on localhost, for development', () => {
    expect(escapeAttr('http://localhost:3000/login')).toBe('http://localhost:3000/login');
    expect(escapeAttr('http://127.0.0.1/login')).toBe('http://127.0.0.1/login');
    expect(escapeAttr('http://evil.test/login')).toBe('#');
    expect(escapeAttr('http://localhost.evil.test/login')).toBe('#');
  });

  it('turns other schemes and junk into "#"', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,<script>', '//evil.test', 'ftp://x', '', undefined, null]) {
      expect(escapeAttr(bad)).toBe('#');
    }
  });

  it('cannot be used to leave the attribute', () => {
    const out = escapeAttr('https://ok.test/" onmouseover="alert(1)');
    expect(out).not.toContain('"');
  });
});

describe('booking confirmation email', () => {
  const data = {
    bookingCode: 'ABCD2345',
    customerName: EVIL,
    movieTitle: JSON.stringify([EVIL]),
    durationMin: JSON.stringify([EVIL]),
    ticketCount: 2,
    totalPrice: '100.000',
    branchName: EVIL,
    branchAddress: EVIL,
    branchPhone: EVIL,
    voucherCode: EVIL,
    discountAmt: 10000,
    originalTotal: 110000,
    expiryDate: '2026-12-01T00:00:00Z',
    bookingType: 'movie'
  };

  it('shows a malicious customer name, movie, branch and voucher as plain text', () => {
    const html = getBookingEmailTemplate('https://cinesphere.com.vn', data);
    expectEscaped(html);
    // The name appears in the greeting, the movie list, the branch rows, the voucher line and the footer
    expect(html.split('&lt;a href=&quot;http://evil.test&quot;').length - 1).toBeGreaterThanOrEqual(5);
  });

  it('still shows an ordinary order correctly', () => {
    const html = getBookingEmailTemplate('https://cinesphere.com.vn', {
      ...data,
      customerName: 'Nguyễn Văn A',
      movieTitle: '["Phim A"]',
      durationMin: '[120]',
      branchName: 'CineSphere Q1',
      branchAddress: '1 Đường A',
      branchPhone: '0900000000',
      voucherCode: 'SALE10'
    });
    expect(html).toContain('Nguyễn Văn A');
    expect(html).toContain('CineSphere Q1');
    expect(html).toContain('SALE10');
    expect(html).toContain('ABCD2345');
  });
});

describe('other emails', () => {
  it('reset password: a link that is not https is not put in the button', () => {
    expect(getResetPasswordEmailTemplate('javascript:alert(1)')).not.toContain('javascript:');
    expect(getResetPasswordEmailTemplate('https://cinesphere.com.vn/reset?token=abc&x=1')).toContain('token=abc&amp;x=1');
  });

  it('welcome: name and email are escaped', () => {
    expectEscaped(getWelcomeEmailTemplate('https://cinesphere.com.vn', { customerName: EVIL, email: EVIL }));
  });

  it('customer OTP: name and email are escaped', () => {
    expectEscaped(getOTPEmailTemplate({ customerName: EVIL, email: EVIL, otp: '123456', expiryMinutes: 5 }));
  });

  it('staff account: name, email and password are escaped, and the login link must be https', () => {
    const html = getStaffAccountCreatedTemplate({
      staffName: EVIL,
      email: EVIL,
      password: '<b>p&ss</b>',
      loginUrl: 'javascript:alert(1)'
    });
    expectEscaped(html);
    expect(html).toContain('&lt;b&gt;p&amp;ss&lt;/b&gt;');
    expect(html).not.toContain('javascript:');
  });

  it('staff password reset: escaped', () => {
    const html = getStaffPasswordResetTemplate({ staffName: EVIL, email: EVIL, newPassword: '<i>x</i>', loginUrl: 'https://cinesphere.com.vn/login' });
    expectEscaped(html);
    expect(html).not.toContain('<i>x</i>');
  });

  it('staff OTP emails: escaped', () => {
    expectEscaped(getStaffLoginOTPTemplate({ staffName: EVIL, email: EVIL, otp: '123456', expiryMinutes: 5 }));
    expectEscaped(getStaffPasswordChangeOTPTemplate({ staffName: EVIL, email: EVIL, otp: '123456', expiryMinutes: 5 } as any));
  });

  it('an ordinary password with special characters is shown exactly', () => {
    const html = getStaffAccountCreatedTemplate({ staffName: 'An', email: 'an@x.test', password: 'Ab&1<2>' });
    expect(html).toContain('Ab&amp;1&lt;2&gt;');
  });
});

describe('layout and brand settings', () => {
  const ALL_MAILS: Record<string, () => string> = {
    booking: () => getBookingEmailTemplate('https://cinesphere.com.vn', {}),
    reset: () => getResetPasswordEmailTemplate('https://cinesphere.com.vn/reset-password?token=abc'),
    welcome: () => getWelcomeEmailTemplate('https://cinesphere.com.vn', { customerName: 'An', email: 'an@x.test' }),
    otp: () => getOTPEmailTemplate({ customerName: 'An', email: 'an@x.test', otp: '123456', expiryMinutes: 5 }),
    staffCreated: () => getStaffAccountCreatedTemplate({ staffName: 'An', email: 'an@x.test', password: 'pw' }),
    staffReset: () => getStaffPasswordResetTemplate({ staffName: 'An', email: 'an@x.test', newPassword: 'pw' }),
    staffOtp: () => getStaffPasswordChangeOTPTemplate({ staffName: 'An', email: 'an@x.test', otp: '123456', expiryMinutes: 5 }),
    staffLogin: () => getStaffLoginOTPTemplate({ email: 'an@x.test', otp: '123456', expiryMinutes: 5 })
  };

  it('never prints a placeholder, "undefined" or "null" in any mail', () => {
    configureEmailBrand({});
    for (const [name, build] of Object.entries(ALL_MAILS)) {
      const html = build();
      expect(html, name).not.toContain('1900-xxxx');
      expect(html, name).not.toContain('undefined');
      expect(html, name).not.toContain('null');
    }
  });

  it('always gives a hotline (the site-wide one as on the web when none is set) and the address only when set', () => {
    configureEmailBrand({});
    const bare = getBookingEmailTemplate('https://cinesphere.com.vn', {});
    expect(bare).toContain(`Gọi hotline <a href="tel:0366431179"`);
    expect(bare).toContain(DEFAULT_HOTLINE);
    expect(bare).not.toContain('Đường Phim');

    configureEmailBrand({ SUPPORT_HOTLINE: '1900 6868', COMPANY_ADDRESS: '1 Đường Phim, Quận 1', SUPPORT_EMAIL: 'help@cinesphere.test' });
    const full = getBookingEmailTemplate('https://cinesphere.com.vn', {});
    expect(full).toContain('>1900 6868</a>');
    expect(full).toContain('1 Đường Phim, Quận 1');
    expect(full).toContain('help@cinesphere.test');
    configureEmailBrand({});
  });

  it('the booking hotline follows the web order: branch settings hotline, then branch phone, then the site-wide number', () => {
    configureEmailBrand({ SUPPORT_HOTLINE: '1900 6868' });
    const branch = { branchName: 'Cinesphere Q1', branchPhone: '028 1111 2222' };
    const withSettings = getBookingEmailTemplate('https://cinesphere.com.vn', { ...branch, branchSettings: '{"hotline":"1900 9999"}' });
    expect(withSettings).toContain('Gọi hotline chi nhánh <a href="tel:19009999"');
    const withPhone = getBookingEmailTemplate('https://cinesphere.com.vn', { ...branch, branchSettings: 'not json' });
    expect(withPhone).toContain('Gọi hotline chi nhánh <a href="tel:02811112222"');
    const withNothing = getBookingEmailTemplate('https://cinesphere.com.vn', { branchName: 'Cinesphere Q1' });
    expect(withNothing).toContain(`>${DEFAULT_HOTLINE}</a>`);
    expect(branchHotlineOf(' 0901 ', { hotline: '' })).toBe('0901');
    configureEmailBrand({});
  });

  it('every mail has a preheader, a table frame and the code or button the customer needs', () => {
    expect(ALL_MAILS.otp()).toContain('Mã dùng được trong 5 phút');
    expect(ALL_MAILS.otp()).toContain('123456');
    expect(ALL_MAILS.booking()).toContain('Đơn của bạn đã được thanh toán');
    expect(ALL_MAILS.reset()).toContain('token=abc');
    for (const build of Object.values(ALL_MAILS)) {
      expect(build()).toContain('width="600"');
    }
  });

  it('the booking mail lists one row per line with its movies, the discount, the total and a link to the account page', () => {
    const html = getBookingEmailTemplate('https://cinesphere.com.vn', {
      bookingCode: 'CB9R8T2Z',
      packageLines: [
        { name: 'Gói VIP', quantity: 2, unitPrice: 150000, lineTotal: 300000, detail: movieListText([{ title: 'Dune', duration_min: 166 }]) }
      ],
      vrLines: [{ name: 'VR Vũ trụ', quantity: 1, unitPrice: 250000, lineTotal: 250000 }],
      originalTotal: 550000,
      totalPrice: 500000,
      discountAmt: 50000,
      voucherCode: 'SALE'
    });
    expect(html).toContain('Gói VIP &times; 2');
    expect(html).toContain('300.000 ₫');
    expect(html).toContain('Phim: Dune (166 phút)');
    expect(html).toContain('VR Vũ trụ &times; 1');
    expect(html).toContain('Tạm tính');
    expect(html).toContain('550.000 ₫');
    expect(html).toContain('Mã giảm giá SALE');
    expect(html).toContain('&minus;50.000 ₫');
    expect(html).toContain('Tổng cộng');
    expect(html).toContain('500.000 ₫');
    expect(html).toContain('https://cinesphere.com.vn/account');
    // No unit price column, no ticket count row, no ticket type row (the × count says it)
    expect(html).not.toContain('Đơn giá');
    expect(html).not.toContain('Số lượng vé');
    expect(html).not.toContain('Loại vé');
  });

  it('without a discount the booking mail shows only the total', () => {
    const html = getBookingEmailTemplate('https://cinesphere.com.vn', {
      bookingCode: 'CB9R8T2Z',
      packageLines: [{ name: 'Gói VIP', quantity: 1, unitPrice: 80000, lineTotal: 80000 }],
      originalTotal: 80000,
      totalPrice: 80000
    });
    expect(html).not.toContain('Tạm tính');
    expect(html).toContain('Tổng cộng');
    expect(html).toContain('80.000 ₫');
  });

  it('the booking code box: the code, the counter sentence of the web, the real expiry in Vietnam time, one refund line', () => {
    const html = getBookingEmailTemplate('https://cinesphere.com.vn', {
      bookingCode: 'A7K9M2B5',
      customerName: 'Trần Đại Gia',
      branchName: 'Cinesphere Quận 1',
      branchAddress: '123 Đường Điện Ảnh',
      branchOpensAt: '10:00',
      branchClosesAt: '22:00',
      expiryDate: '2026-12-05T07:14:00.000Z',
      bookedAt: '2026-12-02T07:14:00.000Z',
      paymentMethod: 'vietqr',
      totalPrice: 500000
    });
    expect(html).toContain('Chào Trần Đại Gia, cảm ơn bạn đã đặt vé tại Cinesphere Quận 1.');
    expect(html).toContain('A7K9M2B5');
    expect(html).toContain('Đưa mã đặt vé cho nhân viên tại quầy để nhận vé và vào xem.');
    expect(html).toContain('Dùng được đến <strong>05/12/2026 14:14</strong>');
    expect(html).toContain('Vé đã thanh toán không hủy được và không hoàn tiền.');
    expect(html.split('không hoàn tiền').length - 1).toBe(1);
    expect(html).toContain('Mở cửa 10:00 – 22:00');
    expect(html).toContain('Đặt lúc 02/12/2026 14:14 &middot; Thanh toán qua VietQR');
    // The code font: Roboto Mono first, Courier only as the last fallback
    expect(html).toContain("font-family:'Roboto Mono', Consolas, 'SF Mono', Menlo, 'Courier New', monospace");
  });

  it('a booking without a name greets "bạn"; a 0 ₫ order names no payment method', () => {
    const html = getBookingEmailTemplate('https://cinesphere.com.vn', {
      bookingCode: 'A7K9M2B5',
      bookedAt: '2026-12-02T07:14:00.000Z',
      paymentMethod: 'vietqr',
      totalPrice: 0
    });
    expect(html).toContain('Chào bạn, cảm ơn bạn đã đặt vé tại Cinesphere.');
    expect(html).toContain('Đặt lúc 02/12/2026 14:14');
    expect(html).not.toContain('Thanh toán qua');
    expect(html).not.toContain('Quý khách');
  });

  it('a booking without a booking code shows the transfer content instead, never an internal id', () => {
    const html = getBookingEmailTemplate('https://cinesphere.com.vn', { payTxtCode: 'CS260512345678' });
    expect(html).toContain('Mã đơn (nội dung chuyển khoản)');
    expect(html).toContain('CS260512345678');
    expect(html).not.toContain('KHÔNG RÕ');
  });

  it('one look: no gradient, emoji, dashed border, purple, red, green or pink in any mail', () => {
    const banned = ['linear-gradient', 'dashed', '&#127916;', '#667eea', '#764ba2', '#4338ca', '#dc2626', '#16a34a', '#e11d48', '#d97706', '#ef4444', '#f59e0b'];
    for (const [name, build] of Object.entries(ALL_MAILS)) {
      const html = build();
      for (const word of banned) expect(html, `${name}: ${word}`).not.toContain(word);
      expect(html, name).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(html, name).toContain('/email/logo.png');
    }
  });

  it('escapes package and VR names', () => {
    const html = getBookingEmailTemplate('https://cinesphere.com.vn', {
      packageLines: [{ name: EVIL, quantity: 1, unitPrice: 1000, lineTotal: 1000 }],
      vrLines: [{ name: EVIL, quantity: 1, unitPrice: 1000, lineTotal: 1000 }]
    });
    expectEscaped(html);
  });

  it('every subject: "Cinesphere" as on the web, no emoji, no code of an OTP', () => {
    const subjects = [
      ...Object.values(EMAIL_SUBJECTS).filter((value): value is string => typeof value === 'string'),
      EMAIL_SUBJECTS.bookingConfirmation('A7K9M2B5')
    ];
    for (const subject of subjects) {
      expect(subject).toContain('Cinesphere');
      expect(subject).not.toContain('CINESPHERE');
      expect(subject).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(subject).not.toMatch(/\d{4,}/u);
    }
    expect(EMAIL_SUBJECTS.bookingConfirmation('A7K9M2B5')).toContain('mã đặt vé A7K9M2B5');
    expect(EMAIL_SUBJECTS.bookingConfirmation(null, 'CS260512345678')).toContain('mã đơn CS260512345678');
    expect(EMAIL_SUBJECTS.bookingConfirmation(null, null)).toBe('Đặt vé Cinesphere thành công');
    expect(otpSubjectOf('login')).toBe('Mã đăng nhập Cinesphere');
    expect(otpSubjectOf('register')).toBe('Mã xác nhận đăng ký Cinesphere');
  });

  it('the sign-up code mail talks about signing up, the sign-in one about signing in', () => {
    const register = getOTPEmailTemplate({ customerName: 'An', email: 'an@x.test', otp: '123456', expiryMinutes: 5, purpose: 'register' });
    expect(register).toContain('Nhập mã này để hoàn tất đăng ký tài khoản.');
    expect(register).not.toContain('đăng nhập');
    const login = getOTPEmailTemplate({ customerName: 'An', email: 'an@x.test', otp: '123456', expiryMinutes: 5 });
    expect(login).toContain('Nhập mã này để đăng nhập.');
    expect(login).not.toContain('đăng ký');
  });

  it('staff mails are in Vietnamese and sign in on the admin site, never the customer site', () => {
    configureEmailBrand({});
    const created = getStaffAccountCreatedTemplate({ staffName: '', email: 'an@x.test', password: 'pw' });
    expect(created).toContain('href="https://admin.cinesphere.com.vn/"');
    expect(created).not.toContain('cinesphere.com.vn/login');
    expect(created).toContain('Chào bạn,');
    expect(created).toContain('Trang quản trị');
    expect(created).not.toMatch(/Admin Portal|đội ngũ IT|2FA/);
    expect(created).toContain('Lần đăng nhập đầu, hệ thống sẽ yêu cầu bạn đặt mật khẩu mới.');

    configureEmailBrand({ ADMIN_BASE_URL: 'https://admin-preview.cinesphere.com.vn/' });
    const reset = getStaffPasswordResetTemplate({ staffName: 'An', email: 'an@x.test', newPassword: 'pw' });
    expect(reset).toContain('href="https://admin-preview.cinesphere.com.vn/"');
    configureEmailBrand({});

    const login = getStaffLoginOTPTemplate({ email: 'an@x.test', otp: '123456', expiryMinutes: 5 });
    expect(login).toContain('Không phải bạn? Đổi mật khẩu ngay và báo quản trị viên.');
  });
});

describe('plain-text twin', () => {
  it('keeps the code and the link, and drops markup, styles and the hidden preheader', () => {
    const text = htmlToPlainText(getOTPEmailTemplate({ customerName: 'An', email: 'an@x.test', otp: '482913', expiryMinutes: 5 }));
    expect(text).toContain('482913');
    expect(text).not.toContain('<');
    expect(text).not.toContain('font-family');

    const reset = htmlToPlainText(getResetPasswordEmailTemplate('https://cinesphere.com.vn/reset-password?token=abc&x=1'));
    expect(reset).toContain('https://cinesphere.com.vn/reset-password?token=abc&x=1');
  });

  it('decodes named and numeric entities, so no "&#…;" is left in the text', () => {
    expect(htmlToPlainText('<p>&#127916; A &#x1F3AC; B &times; 2 &middot; &minus;5 &bull;</p>')).toBe('🎬 A 🎬 B × 2 · −5 •');
    const booking = htmlToPlainText(
      getBookingEmailTemplate('https://cinesphere.com.vn', {
        bookingCode: 'A7K9M2B5',
        packageLines: [{ name: 'Gói VIP', quantity: 2, lineTotal: 300000 }],
        totalPrice: 300000
      })
    );
    expect(booking).toContain('Gói VIP × 2');
    expect(booking).toContain('300.000 ₫');
    expect(booking).not.toMatch(/&#?\w+;/);
  });
});

describe('formatting', () => {
  it('money reads like the web: "300.000 ₫", from a number or number text', () => {
    expect(formatMoney(300000)).toBe('300.000 ₫');
    expect(formatMoney('120.000')).toBe('120.000 ₫');
    expect(formatMoney(0)).toBe('0 ₫');
    expect(formatMoney(undefined)).toBe('0 ₫');
  });

  it('date and time as dd/mm/yyyy HH:mm, Vietnam time, and nothing for a non-date', () => {
    expect(formatDateTimeVn('2026-12-05T07:14:00.000Z')).toBe('05/12/2026 14:14');
    expect(formatDateTimeVn('2026-12-31T17:05:00.000Z')).toBe('01/01/2027 00:05');
    expect(formatDateTimeVn('not a date')).toBe('');
    expect(formatDateTimeVn(null)).toBe('');
  });
});
