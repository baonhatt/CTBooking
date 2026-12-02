import { describe, it, expect } from 'vitest';
import { isUniqueViolation, looksLikeDatabaseMessage, safeErrorMessage, uniqueViolationColumn } from './db-errors';

// The shapes of errors met in practice: drizzle's wrapper (message = SQL, driver error in cause) and D1's own message.

const driverError = new Error('D1_ERROR: UNIQUE constraint failed: vouchers.code: SQLITE_CONSTRAINT');
const drizzleError = Object.assign(
  new Error('Failed query: insert into "vouchers" ("id", "code") values (null, ?) returning "id"\nparams: GIAM10'),
  { cause: driverError }
);

describe('uniqueViolationColumn / isUniqueViolation', () => {
  it('finds the column in the cause of a drizzle error', () => {
    expect(uniqueViolationColumn(drizzleError)).toBe('vouchers.code');
    expect(isUniqueViolation(drizzleError, 'vouchers.code')).toBe(true);
  });

  it('finds it in a plain driver error too', () => {
    expect(isUniqueViolation(driverError)).toBe(true);
  });

  it('is false for another column, and for an error that is not a duplicate', () => {
    expect(isUniqueViolation(drizzleError, 'ticket_packages.code')).toBe(false);
    expect(isUniqueViolation(new Error('NOT NULL constraint failed: vouchers.name'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });

  it('survives a cause that points back to itself', () => {
    const looped: any = new Error('loop');
    looped.cause = looped;
    expect(uniqueViolationColumn(looped)).toBeNull();
  });
});

describe('looksLikeDatabaseMessage / safeErrorMessage', () => {
  it('recognises the SQL of a drizzle error and driver codes', () => {
    expect(looksLikeDatabaseMessage(drizzleError.message)).toBe(true);
    expect(looksLikeDatabaseMessage('D1_ERROR: no such table: x')).toBe(true);
    expect(looksLikeDatabaseMessage('{"message":"Failed query: select \\"id\\" from \\"bookings\\""}')).toBe(true);
    expect(looksLikeDatabaseMessage('select "id", "code" from "vouchers" where "id" = ?')).toBe(true);
  });

  it('recognises bare D1 errors and missing columns / tables', () => {
    expect(looksLikeDatabaseMessage('D1_TYPE_ERROR: Type undefined not supported')).toBe(true);
    expect(looksLikeDatabaseMessage('D1_EXEC_ERROR: Error in line 1')).toBe(true);
    expect(looksLikeDatabaseMessage('no such column: all_branches')).toBe(true);
    expect(looksLikeDatabaseMessage('no such table: booking_items')).toBe(true);
  });

  it('leaves ordinary messages alone, in Vietnamese and in English', () => {
    expect(looksLikeDatabaseMessage('Mã voucher "GIAM10" đã tồn tại, vui lòng chọn mã khác')).toBe(false);
    expect(looksLikeDatabaseMessage('Please select a branch from the list')).toBe(false);
    expect(looksLikeDatabaseMessage('Update the price and set a new date')).toBe(false);
    expect(looksLikeDatabaseMessage(undefined)).toBe(false);
  });

  it('gives the generic message for a database error, the own message otherwise', () => {
    expect(safeErrorMessage(drizzleError)).toBe('Máy chủ đang gặp lỗi, vui lòng thử lại sau.');
    expect(safeErrorMessage(new Error('Không tìm thấy vé'))).toBe('Không tìm thấy vé');
    expect(safeErrorMessage(new Error(''), 'fallback')).toBe('fallback');
  });
});
