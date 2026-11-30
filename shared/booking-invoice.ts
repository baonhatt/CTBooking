/**
 * The voucher label of an invoice. Which lines a voucher discounted is read from the order lines
 * (booking_items.voucher_discount_amount), never worked out again from the voucher's current rules (QĐ 20).
 */

export type VoucherScope = 'movie' | 'vr' | 'all' | string;

export function voucherScopeLabel(scope?: VoucherScope | null): string {
  if (scope === 'vr') return 'Giảm giá (gói VR)';
  if (scope === 'movie') return 'Giảm giá (gói Phim)';
  return 'Giảm giá (toàn đơn)';
}
