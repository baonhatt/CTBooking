// The staff phone rule, shared by the staff screen, the profile and the server (C12).
// It is now the one phone rule of shared/phone.ts; these names stay so older imports keep working.

import { isValidVnPhone, PHONE_INVALID_MESSAGE } from './phone';

/** Shown when a staff phone does not follow isValidStaffPhone */
export const STAFF_PHONE_INVALID_MESSAGE = PHONE_INVALID_MESSAGE;

/** Vietnamese phone: see isValidVnPhone (a leading 0 or +84, then 9-10 digits; spaces, dots and dashes allowed) */
export function isValidStaffPhone(phone: string): boolean {
  return isValidVnPhone(phone);
}
