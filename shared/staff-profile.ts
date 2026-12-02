// The staff phone rule, shared by the staff screen, the profile and the server (C12)

/** Shown when a staff phone does not follow isValidStaffPhone */
export const STAFF_PHONE_INVALID_MESSAGE = 'Số điện thoại không hợp lệ (ví dụ 0901234567)';

/** Vietnamese phone: 9-10 digits after a leading 0, or +84. Spaces, dots and dashes are allowed when typing. */
export function isValidStaffPhone(phone: string): boolean {
  return /^(0|\+84)\d{9,10}$/.test(phone.replace(/[\s.\-]/g, ''));
}
