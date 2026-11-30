import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { updateBranchImpl, superAdminOnlyBranchChanges } from './branches';

// A branch editor who is not the Super Admin (Quản trị chi nhánh) changes the display details of the branch only.
// The admin form always sends every field, so the current values sent back must save; a changed locked field is 403.

const S: any = schema;
const NOW = '2026-11-30T03:00:00.000Z';
const staffInfo = { id: 7, email: 'admin-vh@example.com', fullname: 'Admin VH' };
const tables = { branches: S.branches, auditLogs: S.auditLogs, bookings: S.bookings };
const LIMITED = { superAdmin: false };
const ACCOUNT = {
  bank_code: 'OCB',
  bank_name: 'Ngân Hàng OCB',
  account_number: 'VRVPTH65408',
  account_name: 'CONG TY VR',
  qr_code_url: ''
};
const SETTINGS = {
  hotline: '0900000000',
  company_name: 'CONG TY VR',
  company_address: '11 Su Van Hanh',
  ticket_expiry_days: 10,
  extra_info: [{ label: 'Số ĐKKD', value: '0319157654' }]
};
let db: any;
let raw: any;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['branches', 'branch_banners', 'branch_payment_accounts', 'bookings', 'auditLogs']));
  insertRows(raw, 'branches', [
    {
      id: 2,
      name: 'Van Hanh',
      code: 'VH01',
      address: 'Tang 4',
      is_default: true,
      is_active: true,
      is_open: true,
      settings: JSON.stringify(SETTINGS),
      created_at: NOW,
      updated_at: NOW
    }
  ]);
  insertRows(raw, 'branch_payment_accounts', [{ branch_id: 2, ...ACCOUNT, created_at: NOW, updated_at: NOW }]);
});

/** What the admin form sends: every field, the current values except the ones in `changes` */
function formBody(changes: Record<string, unknown> = {}, settingsChanges: Record<string, unknown> = {}) {
  return {
    name: 'Van Hanh',
    code: 'VH01',
    address: 'Tang 4',
    phone: '',
    email: '',
    is_default: true,
    is_active: true,
    is_open: true,
    banner_images: '[]',
    settings: JSON.stringify({ ...SETTINGS, payment_config: ACCOUNT, ...settingsChanges }),
    ...changes
  };
}

async function failureOf(write: () => Promise<unknown>): Promise<any> {
  try {
    await write();
    return null;
  } catch (error) {
    return error;
  }
}

describe('branch editor who is not the Super Admin', () => {
  it('saves the display details: name, address, phone, email, hotline, banners, map', async () => {
    await updateBranchImpl(
      db,
      tables,
      2,
      formBody(
        {
          name: 'CN Van Hanh Mall',
          address: 'Tang 5',
          phone: '0911111111',
          email: 'vh@example.com',
          banner_images: '["https://x/1.jpg"]'
        },
        { hotline: '0922222222', map_query: 'Van Hanh Mall' }
      ),
      staffInfo,
      LIMITED
    );
    const row = raw.prepare('SELECT name, address, phone, email, settings FROM branches WHERE id = 2').get();
    expect(row).toMatchObject({
      name: 'CN Van Hanh Mall',
      address: 'Tang 5',
      phone: '0911111111',
      email: 'vh@example.com'
    });
    expect(JSON.parse(row.settings).hotline).toBe('0922222222');
    expect(raw.prepare('SELECT image_url FROM branch_banners WHERE branch_id = 2').all()).toEqual([
      { image_url: 'https://x/1.jpg' }
    ]);
    // the bank account was sent back unchanged and is not rewritten
    expect(
      raw.prepare('SELECT account_number FROM branch_payment_accounts WHERE branch_id = 2').get().account_number
    ).toBe('VRVPTH65408');
  });

  const refusals: Array<[string, Record<string, unknown>, Record<string, unknown>, string]> = [
    ['the bank account', {}, { payment_config: { ...ACCOUNT, account_number: '1900000003' } }, 'tài khoản ngân hàng'],
    ['the branch code', { code: 'VH02' }, {}, 'mã chi nhánh'],
    ['the default flag', { is_default: false }, {}, 'chi nhánh mặc định'],
    ['hidden / shown', { is_active: false }, {}, 'ẩn / hiện'],
    ['open / closed', { is_open: false }, {}, 'đóng / mở cửa'],
    ['the ticket validity', {}, { ticket_expiry_days: 30 }, 'hạn sử dụng vé'],
    ['the company name (legal details)', {}, { company_name: 'CONG TY KHAC' }, 'thông tin pháp lý'],
    ['a legal row', {}, { extra_info: [{ label: 'Số ĐKKD', value: '999' }] }, 'thông tin pháp lý']
  ];
  for (const [what, changes, settingsChanges, label] of refusals) {
    it(`changing ${what} is refused with 403 and nothing is saved`, async () => {
      const error = await failureOf(() =>
        updateBranchImpl(db, tables, 2, formBody({ ...changes, name: 'Ten moi' }, settingsChanges), staffInfo, LIMITED)
      );
      expect(error?.statusCode).toBe(403);
      expect(error.message).toContain(label);
      expect(raw.prepare('SELECT name FROM branches WHERE id = 2').get().name).toBe('Van Hanh');
    });
  }

  it('the Super Admin may change every one of those fields', async () => {
    await updateBranchImpl(
      db,
      tables,
      2,
      formBody(
        { code: 'VH02' },
        { payment_config: { ...ACCOUNT, account_number: '1900000003' }, ticket_expiry_days: 30 }
      ),
      staffInfo
    );
    expect(raw.prepare('SELECT code FROM branches WHERE id = 2').get().code).toBe('VH02');
    expect(
      raw.prepare('SELECT account_number FROM branch_payment_accounts WHERE branch_id = 2').get().account_number
    ).toBe('1900000003');
  });
});

describe('superAdminOnlyBranchChanges: what the form fills in by itself is not a change', () => {
  const existing = {
    code: 'A',
    is_default: false,
    is_active: true,
    is_open: true,
    settings: JSON.stringify({ hotline: '1' })
  };

  it('empty legal rows, a missing ticket validity read as 10 and an empty account are no change', () => {
    const sent = {
      settings: JSON.stringify({
        hotline: '2',
        ticket_expiry_days: 10,
        company_name: '',
        company_address: '',
        extra_info: [
          { label: 'Tên người đại diện', value: '' },
          { label: 'Số ĐKKD', value: '' }
        ],
        payment_config: { qr_code_url: '', bank_name: '', bank_code: '', account_number: '', account_name: '' }
      })
    };
    expect(superAdminOnlyBranchChanges(existing, sent)).toEqual([]);
  });

  it('legacy legal keys are read like the form reads them', () => {
    const legacy = { ...existing, settings: JSON.stringify({ business_reg_no: '123' }) };
    const same = { settings: JSON.stringify({ extra_info: [{ label: 'Số ĐKKD', value: '123' }] }) };
    expect(superAdminOnlyBranchChanges(legacy, same)).toEqual([]);
  });

  it('fields not sent are never a change', () => {
    expect(superAdminOnlyBranchChanges(existing, { name: 'x' } as any)).toEqual([]);
  });
});
