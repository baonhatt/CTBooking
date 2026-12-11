import { eq, and, or, inArray, isNull, sql } from 'drizzle-orm';
import type { VRBookingRequest, VRBookingResponse } from '../../../shared/api';
import { formatDateForDb } from '../../lib/date-utils';
import { validateVoucherForVRImpl } from './vouchers';
import { customerBranchId, packageAtBranch, packagesAtBranch, runBatch } from '../../lib/catalog-scope';
import { orderLinesStatements, priceOrderLines, withOrderLines, type OrderLineInput } from '../../lib/order-lines';
import { generatePayTxtCode, isPayCodeCollision } from '../../lib/pay-code';
import { assertBranchTakesOrders, resolveOrderBranchId } from '../../lib/booking-branch';
import * as schema from '../../../shared/schema';
import { isValidCustomerName, isValidCustomerEmail } from '../../lib/customer-input';
import { releaseVoucherForCancelledBooking } from '../scheduled/booking-expiry';
import { findOrderAccount } from '../../lib/order-account';
import { isValidVnPhone, normalizePhone, PHONE_INVALID_MESSAGE } from '../../../shared/phone';

// =============== 1. List VR Packages for user booking page ===============
/** The VR packages sold at a branch (without a branch: the default branch), with the branch's price. */
export async function listActiveVRPackagesImpl(anyDb: any, _tables: { ticket_packages: any }, branch_id?: number) {
  const branchId = await customerBranchId(anyDb, branch_id);
  if (!branchId) return { items: [] };
  return { items: await packagesAtBranch(anyDb, branchId, 'vr') };
}

// =============== 2. Validate VR booking (pre-checkout) ===============
export async function validateVRBookingInput(
  anyDb: any,
  body: VRBookingRequest,
  tables: {
    ticket_packages: any;
    vouchers: any;
    users: any;
    accounts?: any;
    bookings?: any;
  }
) {
  const { vr_items, voucher_code, branch_id, name, phone, emailBook } = body;

  if (!vr_items || !Array.isArray(vr_items) || vr_items.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 1 gói trải nghiệm VR');
  }
  if (!name || !name.trim()) throw new Error('Vui lòng nhập họ và tên');
  if (!isValidCustomerName(name)) throw new Error('Họ và tên không hợp lệ (tối đa 100 ký tự, không chứa < hoặc >)');
  // The one phone rule (shared/phone.ts); the order stores normalizePhone(phone)
  if (!isValidVnPhone(phone)) throw new Error(PHONE_INVALID_MESSAGE);
  if (!isValidCustomerEmail(emailBook)) throw new Error('Email không hợp lệ');

  const vrPackageIds = vr_items.map((i) => i.vr_package_id);
  const duplicate = vrPackageIds.filter((x, i, arr) => arr.indexOf(x) !== i);
  if (duplicate.length > 0) throw new Error('Có gói VR bị lặp, vui lòng chọn lại');

  for (const it of vr_items) {
    if (!it.quantity || it.quantity <= 0) throw new Error('Số lượng gói VR không hợp lệ');
    if (!Number.isInteger(it.quantity)) throw new Error('Số lượng không hợp lệ.');
  }

  // Each package as sold at the order's branch (its price there); a package not sold there is refused
  // The order's branch must exist and be active and open, as for movie orders
  const orderBranchId = await customerBranchId(anyDb, branch_id);
  if (!orderBranchId) throw new Error('Vui lòng chọn chi nhánh để đặt vé.');
  await assertBranchTakesOrders(anyDb, schema.branches, orderBranchId);
  const pkgs: any[] = [];
  for (const packageId of vrPackageIds) {
    const pkg = await packageAtBranch(anyDb, Number(packageId), orderBranchId);
    if (!pkg || pkg.type !== 'vr') {
      throw new Error('Có gói VR không tồn tại, đang tạm ngừng bán hoặc không bán tại chi nhánh bạn chọn');
    }
    pkgs.push(pkg);
  }

  for (const p of pkgs) {
    // Member-only packages need a signed-in customer (the route takes it from the session, never from the form)
    if (p.is_member_only && !(Number((body as any).signed_in_account_id) > 0)) {
      throw new Error('Gói này chỉ dành cho thành viên. Vui lòng đăng nhập để đặt.');
    }
  }

  // Tính tiền gốc
  const packagePriceMap = new Map<number, { price: number; name: string }>();
  let original_total = 0;
  for (const p of pkgs) {
    const price = Number(p.price || 0);
    packagePriceMap.set(p.id, { price, name: p.name });
  }
  for (const it of vr_items) {
    const info = packagePriceMap.get(it.vr_package_id);
    if (!info) throw new Error('Gói VR không hợp lệ');
    original_total += info.price * it.quantity;
  }

  // A package priced 0 is a setup mistake: never an order without anything to pay (only a 100% voucher makes 0đ)
  if (!Number.isFinite(original_total) || original_total <= 0) {
    throw new Error('Giá gói VR không hợp lệ');
  }

  // The order's account: the signed-in customer's, else the account of the typed email, ignoring case
  // (server/lib/order-account.ts)
  const account = tables.accounts
    ? await findOrderAccount(
        anyDb,
        { accounts: tables.accounts, users: tables.users },
        { signedInAccountId: (body as any)?.signed_in_account_id, email: (body as any)?.email || emailBook }
      )
    : null;

  // Voucher (nếu có)
  let voucher_result: any = { valid: false };
  if (voucher_code && voucher_code.trim()) {
    // Build vr_price_map from already-fetched package data to avoid duplicate DB queries
    const vrPriceMap = new Map<number, number>();
    for (const p of pkgs) vrPriceMap.set(p.id, Number(p.price || 0));

    voucher_result = await validateVoucherForVRImpl(anyDb, tables, {
      code: voucher_code,
      vr_items,
      vr_subtotal: original_total,
      vr_price_map: vrPriceMap,
      branch_id: orderBranchId,
      // The customer (account, else email), so the per-customer limit (paid + still-pending orders) is checked here too
      user_id: account?.user_id ?? undefined,
      email: emailBook,
      order_total_before: original_total
    });
    if (!voucher_result.valid) {
      throw new Error(voucher_result.message || 'Mã giảm giá không hợp lệ');
    }
  }

  const discount_amount = voucher_result.valid ? Number(voucher_result.discount_amount || 0) : 0;
  const final_total = Math.max(0, original_total - discount_amount);
  const total_items_quantity = vr_items.reduce((s, it) => s + it.quantity, 0);

  const packageById = new Map<number, any>(pkgs.map((pkg) => [Number(pkg.id), pkg]));
  return {
    vr_items_resolved: vr_items.map((it) => {
      const info = packagePriceMap.get(it.vr_package_id)!;
      return { ...it, unit_price: info.price, package_name: info.name };
    }),
    // The order lines, one per VR package, as stored in booking_items
    lines: vr_items.map(
      (it): OrderLineInput => ({
        package_type: 'vr',
        package: packageById.get(Number(it.vr_package_id)),
        unit_price: packagePriceMap.get(it.vr_package_id)!.price,
        quantity: it.quantity,
        movies: []
      })
    ),
    original_total_price: original_total,
    voucher_discount_amount: discount_amount,
    total_price: final_total,
    total_quantity: total_items_quantity,
    voucher_result: voucher_result.valid ? voucher_result : null,
    customer: { name: name.trim(), phone: normalizePhone(phone), email: emailBook.trim() },
    account_user_id: account?.user_id ?? null
  };
}

export async function validateVRBookingImpl(anyDb: any, payload: VRBookingRequest, tables: any) {
  try {
    const res = await validateVRBookingInput(anyDb, payload, tables);
    // Only the prices go back to the browser: the voucher's internal details (Sales person, usage counters) stay here
    return {
      status: 200,
      original_total_price: res.original_total_price,
      voucher_discount_amount: res.voucher_discount_amount,
      total_price: res.total_price
    };
  } catch (err: any) {
    return { status: err.statusCode || 400, message: err.message || 'Chưa kiểm tra được đơn, vui lòng thử lại.' };
  }
}

// =============== 3. Create VR Booking (actually insert) ===============
/** How many fresh random pay_txt_code values are tried if one happens to collide with an existing order. */
const PAY_CODE_MAX_ATTEMPTS = 5;

export async function createVRBookingImpl(
  anyDb: any,
  payload: VRBookingRequest,
  tables: {
    ticket_packages: any;
    vouchers: any;
    users: any;
    accounts?: any;
    bookings: any;
    branches: any;
  }
): Promise<VRBookingResponse & { status?: number }> {
  // Set once the voucher slot is taken. If anything later fails, the slot is given back.
  let lockedVoucherId: number | null = null;

  async function giveBackVoucherSlot() {
    // Clear first, so a second call (for example from the outer catch) cannot give the slot back twice
    const voucherId = lockedVoucherId;
    lockedVoucherId = null;
    if (voucherId) {
      try {
        await releaseVoucherForCancelledBooking(
          anyDb,
          { vouchers: tables.vouchers },
          { voucher_id: voucherId, previous_payment_status: 'pending' }
        );
      } catch (releaseError) {
        console.error('[createVRBooking] Could not give back the voucher slot:', releaseError);
      }
    }
  }

  try {
    // Every order belongs to a branch: the one asked for, or the default branch (never empty)
    const branch_id = await resolveOrderBranchId(anyDb, tables.branches, payload.branch_id);
    const orderPayload = { ...payload, branch_id };

    const validated = await validateVRBookingInput(anyDb, orderPayload, tables);
    // The payment reference is generated here. Any pay_txt_code sent by the browser is ignored.
    const { name, phone, emailBook, paymentMethod } = orderPayload;
    const booking_type = 'vr';

    const nowIso = new Date();
    // The customer's account, found the same way as for movie orders (validateVRBookingInput above)
    const user_id: number | null = validated.account_user_id;

    const voucher_applied = validated.voucher_result;

    // Payment expires in 10 minutes from booking creation
    const paymentExpiresAt = formatDateForDb(new Date(nowIso.getTime() + 10 * 60 * 1000));

    // Lock voucher usage slot atomically BEFORE creating the booking
    if (voucher_applied?.voucher_details?.id) {
      const lockResult = await anyDb
        .update(tables.vouchers)
        .set({ used_count: sql`used_count + 1`, updated_at: formatDateForDb(nowIso) })
        .where(
          and(
            eq(tables.vouchers.id, voucher_applied.voucher_details.id),
            or(
              isNull(tables.vouchers.usage_limit),
              sql`${tables.vouchers.used_count} < ${tables.vouchers.usage_limit}`
            )
          )
        )
        .returning({ used_count: tables.vouchers.used_count });

      if (!lockResult || (Array.isArray(lockResult) && lockResult.length === 0)) {
        return { success: false, error: 'Mã giảm giá vừa hết lượt sử dụng, vui lòng đặt lại không dùng mã.', status: 409 };
      }
      lockedVoucherId = Number(voucher_applied.voucher_details.id);
    }

    // The lines of the order with their share of the voucher discount (they add up to the order's total)
    const lines = priceOrderLines(
      validated.lines,
      voucher_applied?.voucher_details
        ? { ...voucher_applied.voucher_details, scope: voucher_applied.voucher_details.scope || 'vr' }
        : null,
      Number(validated.voucher_discount_amount || 0)
    );
    const now = formatDateForDb(nowIso);

    // The order and its lines in one batch: either both are stored or neither. The random pay_txt_code is the only
    // value that can collide, so only that is retried.
    let bookingRow: any = null;
    for (let attempt = 1; attempt <= PAY_CODE_MAX_ATTEMPTS && !bookingRow; attempt++) {
      const payTxtCode = generatePayTxtCode();
      try {
        const [inserted] = await runBatch(anyDb, [
          anyDb
            .insert(tables.bookings)
            .values({
              user_id,
              booking_type,
              ticket_count: validated.total_quantity,
              voucher_id: voucher_applied?.voucher_details?.id || null,
              voucher_code_snapshot: voucher_applied?.voucher_details?.code || null,
              voucher_discount_amount: String(validated.voucher_discount_amount),
              total_price: String(validated.total_price),
              payment_method: (paymentMethod || 'cash').toLowerCase(),
              phone: normalizePhone(phone),
              name: name.trim(),
              email: emailBook.trim(),
              branch_id,
              pay_txt_code: payTxtCode,
              payment_expires_at: paymentExpiresAt,
              created_at: now,
              updated_at: now
            })
            .returning(),
          ...orderLinesStatements(anyDb, payTxtCode, lines, now)
        ]);
        bookingRow = Array.isArray(inserted) ? inserted[0] : inserted;
      } catch (insertError) {
        if (!isPayCodeCollision(insertError) || attempt === PAY_CODE_MAX_ATTEMPTS) {
          await giveBackVoucherSlot();
          throw insertError;
        }
      }
    }

    if (!bookingRow) {
      await giveBackVoucherSlot();
      return { success: false, error: 'Chưa tạo được đơn, vui lòng thử lại.', status: 500 };
    }
    const [withLines] = await withOrderLines(anyDb, [bookingRow]);

    return {
      success: true,
      status: 201,
      booking: {
        id: bookingRow.id,
        booking_code: bookingRow.booking_code || '',
        booking_type: 'vr',
        total_price: Number(bookingRow.total_price || validated.total_price),
        original_total_price: validated.original_total_price,
        voucher_discount_amount: validated.voucher_discount_amount,
        voucher_code_snapshot: voucher_applied?.voucher_details?.code || null,
        voucher_id: voucher_applied?.voucher_details?.id || null,
        payment_status: bookingRow.payment_status || 'pending',
        payment_method: bookingRow.payment_method || paymentMethod,
        // The reference the customer types into the bank transfer, and the payment deadline (both set by the server)
        pay_txt_code: bookingRow.pay_txt_code,
        payment_expires_at: bookingRow.payment_expires_at,
        items: withLines.items
      } as any
    };
  } catch (err: any) {
    await giveBackVoucherSlot();
    return { success: false, error: err.message || 'Chưa tạo được đơn, vui lòng thử lại.', status: err.statusCode || err.status || 400 };
  }
}

// The public lookup of a VR booking by id was removed: it returned every column of the booking to anyone.
// The payment page now reads a minimal status through bookingStatusPayload (see booking/access.ts).
