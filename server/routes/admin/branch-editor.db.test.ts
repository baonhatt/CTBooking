import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { createBranchImpl, updateBranchImpl, mergeDisplaySettings } from './branches';
import { normalizeTicketExpiryDays } from '../../lib/ticket-expiry';

// A branch editor who is not the Super Admin (Quản trị chi nhánh) changes the display details of the branch only. The
// server does not trust the other fields: they are ignored (no 403: the form sends every field), and the settings are
// merged onto the stored ones key by key, so a hand-made request cannot change what is locked.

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
    },
    {
      id: 3,
      name: 'Binh Duong',
      code: 'BD01',
      is_default: false,
      is_active: true,
      is_open: true,
      created_at: NOW,
      updated_at: NOW
    }
  ]);
  insertRows(raw, 'branch_payment_accounts', [{ branch_id: 2, ...ACCOUNT, created_at: NOW, updated_at: NOW }]);
});

/** The locked part of branch 2 as stored: columns, bank account and the locked settings keys */
function lockedState() {
  const row = raw.prepare('SELECT code, is_default, is_active, is_open, settings FROM branches WHERE id = 2').get();
  const settings = JSON.parse(row.settings || '{}');
  return {
    code: row.code,
    is_default: row.is_default,
    is_active: row.is_active,
    is_open: row.is_open,
    account: raw.prepare('SELECT account_number FROM branch_payment_accounts WHERE branch_id = 2').get().account_number,
    ticket_expiry_days: settings.ticket_expiry_days,
    company_name: settings.company_name,
    company_address: settings.company_address,
    extra_info: settings.extra_info,
    defaults: raw.prepare('SELECT id FROM branches WHERE is_default = 1').all()
  };
}
const LOCKED_BEFORE = () => ({
  code: 'VH01',
  is_default: 1,
  is_active: 1,
  is_open: 1,
  account: 'VRVPTH65408',
  ticket_expiry_days: 10,
  company_name: 'CONG TY VR',
  company_address: '11 Su Van Hanh',
  extra_info: SETTINGS.extra_info,
  defaults: [{ id: 2 }]
});

describe('branch editor who is not the Super Admin', () => {
  it('saves the display details: name, address, phone, email, hotline, map, banners', async () => {
    await updateBranchImpl(
      db,
      tables,
      2,
      {
        name: 'CN Van Hanh Mall',
        address: 'Tang 5',
        phone: '0911111111',
        email: 'vh@example.com',
        banner_images: '["https://x/1.jpg"]',
        settings: JSON.stringify({
          ...SETTINGS,
          hotline: '0922222222',
          map_query: 'Van Hanh Mall',
          show_zalo_button: false
        })
      },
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
    expect(JSON.parse(row.settings)).toMatchObject({
      hotline: '0922222222',
      map_query: 'Van Hanh Mall',
      show_zalo_button: false
    });
    expect(raw.prepare('SELECT image_url FROM branch_banners WHERE branch_id = 2').all()).toEqual([
      { image_url: 'https://x/1.jpg' }
    ]);
    expect(lockedState()).toEqual(LOCKED_BEFORE());
  });

  it('every locked field sent with another value is ignored, without an error', async () => {
    await updateBranchImpl(
      db,
      tables,
      2,
      {
        name: 'Ten moi',
        code: 'HACK',
        is_default: false,
        is_active: false,
        is_open: false,
        settings: JSON.stringify({
          hotline: '0933333333',
          ticket_expiry_days: 99,
          company_name: 'CONG TY KHAC',
          company_address: 'khac',
          extra_info: [{ label: 'Số ĐKKD', value: '999' }],
          payment_config: { ...ACCOUNT, account_number: '1900000003' }
        })
      } as any,
      staffInfo,
      LIMITED
    );
    expect(raw.prepare('SELECT name FROM branches WHERE id = 2').get().name).toBe('Ten moi');
    expect(JSON.parse(raw.prepare('SELECT settings FROM branches WHERE id = 2').get().settings).hotline).toBe(
      '0933333333'
    );
    expect(lockedState()).toEqual(LOCKED_BEFORE());
  });

  for (const [label, settings] of [
    ['empty settings', ''],
    ['settings "null"', 'null'],
    ['broken JSON', '{"hotline":'],
    ['a list', '[1,2]'],
    ['ticket validity "0"', JSON.stringify({ ticket_expiry_days: '0' })],
    ['ticket validity "abc"', JSON.stringify({ ticket_expiry_days: 'abc' })]
  ] as Array<[string, string]>) {
    it(`${label}: nothing of the locked part changes, the stored settings are kept`, async () => {
      await updateBranchImpl(db, tables, 2, { settings }, staffInfo, LIMITED);
      expect(lockedState()).toEqual(LOCKED_BEFORE());
      expect(JSON.parse(raw.prepare('SELECT settings FROM branches WHERE id = 2').get().settings).hotline).toBe(
        '0900000000'
      );
    });
  }

  it('an empty name is not saved (a branch keeps its name)', async () => {
    await updateBranchImpl(db, tables, 2, { name: '   ' }, staffInfo, LIMITED);
    expect(raw.prepare('SELECT name FROM branches WHERE id = 2').get().name).toBe('Van Hanh');
  });
});

describe('the Super Admin', () => {
  it('may change the locked fields; the code is saved trimmed and the ticket validity normalized', async () => {
    await updateBranchImpl(
      db,
      tables,
      2,
      {
        code: '  VH02  ',
        settings: JSON.stringify({
          ...SETTINGS,
          ticket_expiry_days: 'abc',
          payment_config: { ...ACCOUNT, account_number: '1900000003' }
        })
      },
      staffInfo
    );
    expect(raw.prepare('SELECT code FROM branches WHERE id = 2').get().code).toBe('VH02');
    expect(
      JSON.parse(raw.prepare('SELECT settings FROM branches WHERE id = 2').get().settings).ticket_expiry_days
    ).toBe(10);
    expect(
      raw.prepare('SELECT account_number FROM branch_payment_accounts WHERE branch_id = 2').get().account_number
    ).toBe('1900000003');
  });

  it('saving a branch that is not the default without is_default leaves the default where it is', async () => {
    await updateBranchImpl(db, tables, 3, { name: 'Binh Duong 2', is_default: false }, staffInfo);
    expect(raw.prepare('SELECT id FROM branches WHERE is_default = 1').all()).toEqual([{ id: 2 }]);
  });
});

describe('branch phone and hotline', () => {
  it('a changed phone or hotline with letters or too few digits is refused; separators are kept as typed', async () => {
    await expect(updateBranchImpl(db, tables, 2, { phone: '0911abc111' }, staffInfo)).rejects.toMatchObject({
      statusCode: 400,
      message: 'Số điện thoại chi nhánh: Chỉ nhập số, dấu cách, dấu chấm hoặc dấu gạch ngang'
    });
    const shortHotline = JSON.stringify({ ...SETTINGS, hotline: '1900' });
    await expect(updateBranchImpl(db, tables, 2, { settings: shortHotline }, staffInfo, LIMITED)).rejects.toMatchObject({
      statusCode: 400,
      message: 'Hotline hỗ trợ: Số điện thoại phải có từ 8 đến 15 chữ số'
    });
    await updateBranchImpl(db, tables, 2, { phone: '036.6431.179' }, staffInfo);
    expect(raw.prepare('SELECT phone FROM branches WHERE id = 2').get().phone).toBe('036.6431.179');
  });

  it('an older stored number that breaks the rule never blocks a save that does not change it', async () => {
    raw.prepare("UPDATE branches SET phone = 'xem web' WHERE id = 2").run();
    await updateBranchImpl(db, tables, 2, { name: 'Van Hanh 2', phone: 'xem web' }, staffInfo);
    expect(raw.prepare('SELECT name FROM branches WHERE id = 2').get().name).toBe('Van Hanh 2');
  });
});

describe('createBranchImpl', () => {
  it('a creator who is not the Super Admin never sets the default flag or a bank account', async () => {
    const result: any = await createBranchImpl(
      db,
      { branches: S.branches, auditLogs: S.auditLogs },
      { name: 'Tan Phu', code: ' TP01 ', is_default: true, settings: JSON.stringify({ payment_config: ACCOUNT }) },
      staffInfo,
      LIMITED
    );
    expect(raw.prepare('SELECT id FROM branches WHERE is_default = 1').all()).toEqual([{ id: 2 }]);
    expect(raw.prepare('SELECT code FROM branches WHERE id = ?').get(result.item.id).code).toBe('TP01');
    expect(
      raw.prepare('SELECT COUNT(*) AS n FROM branch_payment_accounts WHERE branch_id = ?').get(result.item.id).n
    ).toBe(0);
  });
});

describe('mergeDisplaySettings', () => {
  it('copies only display keys of the right type onto the stored settings, and never keeps a bank account', () => {
    const merged = JSON.parse(
      mergeDisplaySettings(JSON.stringify(SETTINGS), {
        hotline: 123,
        map_coords: '10.7,106.6',
        show_phone_button: 'no',
        company_name: 'X',
        payment_config: ACCOUNT
      })
    );
    expect(merged).toEqual({ ...SETTINGS, map_coords: '10.7,106.6' });
  });
});

describe('normalizeTicketExpiryDays', () => {
  it('whole days from 1 to 365; anything else is 10', () => {
    expect([7, '30', ' 12 ', 365].map(normalizeTicketExpiryDays)).toEqual([7, 30, 12, 365]);
    expect([0, '0', -3, 'abc', 2.5, '2.5', null, undefined, 366, NaN, {}].map(normalizeTicketExpiryDays)).toEqual(
      Array(11).fill(10)
    );
  });
});
