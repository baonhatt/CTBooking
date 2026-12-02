/**
 * The hotline a customer is told to call: the branch's own number, else the site-wide one. Used by the menu, the
 * payment page and the result page, so all three show the same number for the same branch.
 */

// The site-wide hotline, shown when the branch has none of its own
export const DEFAULT_HOTLINE = '036 643 1179';

// The site-wide contact email (the footer shows it when the branch has none; the maintenance page always)
export const DEFAULT_CONTACT_EMAIL = 'cinesphere0629@gmail.com';

/** A phone number as text, or '' when there is none */
const phoneText = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');

/**
 * The branch hotline: the "Hotline hỗ trợ" of its settings (a JSON text, or an already parsed object) first, else the
 * branch's own phone. A missing or broken value gives '' so the caller can try another source before the default.
 * (C17: the footer and the call button read the hotline first, the other pages read the phone first; now all agree.)
 */
export function readBranchHotline(phone: unknown, settings: unknown): string {
  let hotline = '';
  try {
    const parsed = typeof settings === 'string' ? (settings.trim() ? JSON.parse(settings) : null) : settings;
    hotline = phoneText((parsed as { hotline?: unknown } | null)?.hotline);
  } catch {
    // A broken settings text means "no hotline here"
  }
  return hotline || phoneText(phone);
}

/** A hotline as a tel: link target (digits and a leading +) */
export function telHref(hotline: string): string {
  return `tel:${hotline.replace(/[^0-9+]/g, '')}`;
}

/** The hotline of a branch record (phone, settings), falling back to the site-wide number. */
export function branchHotline(branch: any): string {
  return readBranchHotline(branch?.phone, branch?.settings) || DEFAULT_HOTLINE;
}

// Support is given during the cinema's opening hours (owner's answer of 02/12/2026; it is not a 24/7 line)
export const SUPPORT_HOURS_TEXT = 'Hỗ trợ trong giờ mở cửa của rạp';

/** " (10:00 – 22:00)" from the branch's schedule (getPublicSchedule), or '' when the hours are not known */
export function openingHoursText(opensAt?: string | null, closesAt?: string | null): string {
  return opensAt && closesAt ? ` (${opensAt} – ${closesAt})` : '';
}
