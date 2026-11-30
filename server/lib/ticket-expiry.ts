// How many days a paid ticket stays valid, from a branch's settings.ticket_expiry_days. One place for the rule, so the
// payment code and the branch form never disagree: a whole number of days from 1 to 365; anything else (missing, 0,
// negative, "abc", 2.5, null) means the default.

export const DEFAULT_TICKET_EXPIRY_DAYS = 10;
export const MAX_TICKET_EXPIRY_DAYS = 365;

export function normalizeTicketExpiryDays(value: unknown): number {
  let days = Number.NaN;
  if (typeof value === 'number') days = value;
  else if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) days = Number(value);
  return Number.isInteger(days) && days >= 1 && days <= MAX_TICKET_EXPIRY_DAYS ? days : DEFAULT_TICKET_EXPIRY_DAYS;
}
