import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { createTicketPackageImpl, updateTicketPackageImpl } from './tickets';

// Editing a package and clearing an optional field stores NULL (the form sends null for an empty field), and a package
// price must be above 0 on create and on update (booking refuses a unit price of 0 or less).

const S: any = schema;
const tables = { ticket_packages: S.ticket_packages, movies: S.movies, auditLogs: S.auditLogs };
const PRICE_MESSAGE = 'Giá niêm yết của gói phải lớn hơn 0 đ';
let db: any;
let raw: any;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb([
    'branches',
    'movies',
    'movie_branches',
    'ticket_packages',
    'package_branches',
    'package_movies',
    'package_features',
    'auditLogs'
  ]));
  insertRows(raw, 'ticket_packages', [
    {
      id: 7,
      name: 'VR Zombie',
      code: 'VR07',
      description: 'Bắn zombie',
      price: 150000,
      type: 'vr',
      cover_image: 'https://example.com/vr.jpg',
      duration_min: 30,
      vr_genre: 'Hành động',
      min_players: 1,
      max_players: 4,
      all_branches: 1,
      movie_scope: 'selected',
      is_active: 1,
      created_at: 'x',
      updated_at: 'x'
    }
  ]);
});

const saved = () => raw.prepare('SELECT * FROM ticket_packages WHERE id = 7').get() as any;

describe('clearing optional fields of a package', () => {
  it('null clears description, code, cover image, VR duration, VR genre and player counts', async () => {
    await updateTicketPackageImpl(
      db,
      tables,
      7,
      {
        name: 'VR Zombie',
        code: null,
        description: null,
        price: 150000,
        cover_image: null,
        duration_min: null,
        vr_genre: null,
        min_players: null,
        max_players: null
      },
      {}
    );
    expect(saved()).toMatchObject({
      name: 'VR Zombie',
      code: null,
      description: null,
      cover_image: null,
      duration_min: null,
      vr_genre: null,
      min_players: null,
      max_players: null
    });
  });

  it('empty or blank text is stored as NULL too (an empty code never clashes on UNIQUE)', async () => {
    await updateTicketPackageImpl(db, tables, 7, { code: '', description: '  ', cover_image: '', vr_genre: '' } as any, {});
    expect(saved()).toMatchObject({ code: null, description: null, cover_image: null, vr_genre: null });
    insertRows(raw, 'ticket_packages', [
      { id: 8, name: 'Khác', price: 1000, all_branches: 1, movie_scope: 'selected', is_active: 1, created_at: 'x', updated_at: 'x' }
    ]);
    await updateTicketPackageImpl(db, tables, 8, { code: '' } as any, {});
    expect(raw.prepare('SELECT COUNT(*) AS n FROM ticket_packages WHERE code IS NULL').get().n).toBe(2);
  });

  it('fields not sent keep their value', async () => {
    await updateTicketPackageImpl(db, tables, 7, { name: 'VR Zombie 2' }, {});
    expect(saved()).toMatchObject({
      name: 'VR Zombie 2',
      code: 'VR07',
      description: 'Bắn zombie',
      cover_image: 'https://example.com/vr.jpg',
      duration_min: 30,
      vr_genre: 'Hành động'
    });
  });

  it('create with null optional fields stores NULL, not 0', async () => {
    const created: any = await createTicketPackageImpl(
      db,
      tables,
      {
        name: 'VR mới',
        code: null,
        description: null,
        price: 90000,
        type: 'vr',
        all_branches: false,
        branch_ids: [],
        cover_image: null,
        duration_min: null,
        vr_genre: null,
        min_players: null,
        max_players: null
      },
      {}
    );
    const row = raw.prepare('SELECT * FROM ticket_packages WHERE id = ?').get(created.item.id) as any;
    expect(row).toMatchObject({ code: null, description: null, duration_min: null, min_players: null, max_players: null });
  });
});

describe('package price must be above 0', () => {
  it('create: 0 or a negative price is refused with 400 and nothing is saved', async () => {
    for (const price of [0, -1000]) {
      await expect(
        createTicketPackageImpl(db, tables, { name: 'Gói 0đ', price, type: 'vr', all_branches: false, branch_ids: [] }, {})
      ).rejects.toMatchObject({ statusCode: 400, message: PRICE_MESSAGE });
    }
    expect(raw.prepare('SELECT COUNT(*) AS n FROM ticket_packages').get().n).toBe(1);
  });

  it('update: a price of 0 is refused with 400 and the stored price stays', async () => {
    await expect(updateTicketPackageImpl(db, tables, 7, { price: 0 }, {})).rejects.toMatchObject({
      statusCode: 400,
      message: PRICE_MESSAGE
    });
    expect(saved()).toMatchObject({ price: 150000, updated_at: 'x' });
  });

  it('a positive price saves, and an update that sends no price is not checked', async () => {
    await updateTicketPackageImpl(db, tables, 7, { price: 200000 }, {});
    expect(saved().price).toBe(200000);
    await updateTicketPackageImpl(db, tables, 7, { name: 'Đổi tên' }, {});
    expect(saved()).toMatchObject({ name: 'Đổi tên', price: 200000 });
  });
});
