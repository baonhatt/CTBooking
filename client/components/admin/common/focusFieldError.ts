/*
 * After a Save with missing or wrong data: bring the first field with an error into view and put the cursor in it,
 * so the user does not have to look for it in a long form (same as the voucher form).
 */

// Anything the cursor can go to, inside a box that is not focusable itself (the branch list, the movie list)
const FOCUSABLE = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]';

/**
 * `field_order` lists the fields from the top of the form to the bottom, each with the id of its element.
 * Returns the field that got the cursor, or null when there was no error.
 */
export function focus_first_field_error(
  errors: Record<string, string | undefined>,
  field_order: Array<[field: string, element_id: string]>
): string | null {
  const first = field_order.find(([field]) => errors[field]);
  if (!first) return null;
  const element = document.getElementById(first[1]);
  if (!element) return first[0];
  element.scrollIntoView({ block: 'center' });
  const target = element.matches(FOCUSABLE) ? element : element.querySelector<HTMLElement>(FOCUSABLE);
  target?.focus({ preventScroll: true });
  return first[0];
}
