import { describe, it, expect } from 'vitest';
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import {
  listPublicBranches,
  getPublicDefaultBranch,
  getPublicBranchPaymentInfo,
  getPublicMovieDetail,
  listPublicSiteMedia,
  toPublicTicketPackage,
  toPublicVrPackage
} from './public-catalog';

const dialect = new SQLiteSyncDialect();
const sqlText = (condition: any) => dialect.sqlToQuery(condition).sql;

const tables = {
  branches: schema.branches,
  movies: schema.movies,
  site_media: schema.site_media
};

const NOW = '2026-01-01T00:00:00.000Z';

/** A real database with branches, their banners and bank accounts, and movies with genres. */
function catalogDb() {
  const { db, raw } = makeSqliteDb(['branches', 'branch_banners', 'branch_payment_accounts', 'movies', 'genres', 'movie_genres']);
  const branch = (row: Record<string, unknown>) => ({
    code: 'B' + row.id,
    name: 'Chi nhánh ' + row.id,
    is_active: 1,
    is_open: 1,
    is_default: 0,
    created_at: NOW,
    updated_at: NOW,
    ...row
  });
  insertRows(raw, 'branches', [
    branch({ id: 1, is_default: 1, settings: JSON.stringify({ hotline: '0900' }), phone: '0901', address: 'A', email: 'a@x.vn' }),
    branch({ id: 2, settings: JSON.stringify({ hotline: '0911', payment_config: { bank_code: 'OLD' } }) }),
    branch({ id: 3, is_open: 0 }),
    branch({ id: 4, is_active: 0 }),
    branch({ id: 5, deleted_at: NOW })
  ]);
  insertRows(raw, 'branch_banners', [
    { branch_id: 1, position: 1, image_url: 'b.jpg', created_at: NOW, updated_at: NOW },
    { branch_id: 1, position: 0, image_url: 'a.jpg', created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'branch_payment_accounts', [
    { branch_id: 2, bank_code: 'VCB', bank_name: 'Vietcombank', account_number: '123', account_name: 'CINE', qr_code_url: '', created_at: NOW, updated_at: NOW }
  ]);
  return { db, raw };
}

describe('public branches', () => {
  it('the list has active, open, not deleted branches, the default first, with banners and bank account from their tables', async () => {
    const { db } = catalogDb();

    const list = await listPublicBranches(db, tables);

    expect(list.map((branch: any) => branch.id)).toEqual([1, 2]);
    expect(Object.keys(list[0]).sort()).toEqual(['address', 'banner_images', 'email', 'id', 'name', 'phone', 'settings'].sort());
    // Banners in their order, as JSON text
    expect(JSON.parse(list[0].banner_images)).toEqual(['a.jpg', 'b.jpg']);
    expect(JSON.parse(list[0].settings)).toEqual({ hotline: '0900' });
    // The bank account comes from branch_payment_accounts, never from the old settings text
    expect(JSON.parse(list[1].banner_images)).toEqual([]);
    expect(JSON.parse(list[1].settings)).toEqual({
      hotline: '0911',
      payment_config: { bank_code: 'VCB', bank_name: 'Vietcombank', account_number: '123', account_name: 'CINE', qr_code_url: '' }
    });
  });

  it('the default branch has the same fields, and null when there is none', async () => {
    const { db, raw } = catalogDb();

    const branch = await getPublicDefaultBranch(db, tables);
    expect(branch.id).toBe(1);
    expect(JSON.parse(branch.banner_images)).toEqual(['a.jpg', 'b.jpg']);

    raw.exec('UPDATE branches SET is_default = 0');
    expect(await getPublicDefaultBranch(db, tables)).toBeNull();
  });

  it('the payment info keeps only the bank account, read from its table', async () => {
    const { db } = catalogDb();

    expect(await getPublicBranchPaymentInfo(db, tables, 2)).toEqual({
      id: 2,
      name: 'Chi nhánh 2',
      settings: JSON.stringify({
        payment_config: { bank_code: 'VCB', bank_name: 'Vietcombank', account_number: '123', account_name: 'CINE', qr_code_url: '' }
      })
    });
  });

  it('a branch without a bank account gives null settings; an inactive or deleted branch gives null', async () => {
    const { db } = catalogDb();

    expect(await getPublicBranchPaymentInfo(db, tables, 1)).toEqual({ id: 1, name: 'Chi nhánh 1', settings: null });
    expect(await getPublicBranchPaymentInfo(db, tables, 4)).toBeNull();
    expect(await getPublicBranchPaymentInfo(db, tables, 5)).toBeNull();
  });

  it('the payment info of a bad id does not query', async () => {
    const db: any = {
      select: () => {
        throw new Error('should not run');
      }
    };
    expect(await getPublicBranchPaymentInfo(db, tables, Number('abc'))).toBeNull();
  });
});

describe('public movie detail', () => {
  it('reads only an active, not deleted movie, with named columns and the genres as a list in their order', async () => {
    const { db, raw } = catalogDb();
    insertRows(raw, 'movies', [
      { id: 3, title: 'Phim', rating: 8, all_branches: 1, is_active: 1, detail_images: '[]', created_at: NOW, updated_at: NOW },
      { id: 4, title: 'Ẩn', all_branches: 1, is_active: 0, created_at: NOW, updated_at: NOW },
      { id: 5, title: 'Xóa', all_branches: 1, is_active: 1, deleted_at: NOW, created_at: NOW, updated_at: NOW }
    ]);
    insertRows(raw, 'genres', [
      { id: 1, name: 'Hành động', slug: 'hanh-dong', created_at: NOW, updated_at: NOW },
      { id: 2, name: 'Hài', slug: 'hai', created_at: NOW, updated_at: NOW }
    ]);
    insertRows(raw, 'movie_genres', [
      { movie_id: 3, genre_id: 1, position: 1, created_at: NOW, updated_at: NOW },
      { movie_id: 3, genre_id: 2, position: 0, created_at: NOW, updated_at: NOW }
    ]);

    const movie = await getPublicMovieDetail(db, tables, 3);

    expect(Object.keys(movie).sort()).toEqual(
      ['cover_image', 'description', 'duration_min', 'genres', 'id', 'rating', 'release_date', 'title'].sort()
    );
    expect(movie).toMatchObject({ id: 3, title: 'Phim', rating: 8, genres: ['Hài', 'Hành động'] });
    expect(await getPublicMovieDetail(db, tables, 4)).toBeNull();
    expect(await getPublicMovieDetail(db, tables, 5)).toBeNull();
  });

  it('a missing movie gives null', async () => {
    const db: any = { query: { movies: { findFirst: async () => undefined } } };
    expect(await getPublicMovieDetail(db, tables, 3)).toBeNull();
  });
});

describe('public site media', () => {
  it('always filters active, not deleted and offered at the branch, and selects only what the home page reads', async () => {
    // The first query checks that branch 2 is an active branch (it answers [{ id: 2 }]); the second lists the media
    const seen: { columns?: Record<string, unknown>; where?: any } = {};
    const db: any = {
      select: (columns: Record<string, unknown>) => {
        const isMediaQuery = 'url' in columns;
        if (isMediaQuery) seen.columns = columns;
        const rows = isMediaQuery ? [] : [{ id: 2 }];
        const result: any = Promise.resolve(rows);
        result.orderBy = async () => rows;
        result.limit = async () => rows;
        return { from: () => ({ where: (where: any) => (isMediaQuery && (seen.where = where), result) }) };
      }
    };

    await listPublicSiteMedia(db, tables, { section: 'hero_section', branch_id: 2 });

    expect(Object.keys(seen.columns || {}).sort()).toEqual(['description', 'id', 'section', 'title', 'type', 'url']);
    const where = sqlText(seen.where);
    expect(where).toContain('"is_active"');
    expect(where).toContain('"deleted_at" is null');
    expect(where).toContain('"section"');
    // Media of every branch, or linked to the asked branch
    expect(where).toContain('"all_branches" = 1');
    expect(where).toContain('"site_media_branches"');
  });
});

describe('package trimming', () => {
  it('a ticket package keeps what the price section and the booking page read', () => {
    const trimmed = toPublicTicketPackage({
      id: 1,
      name: 'Vé',
      price: 1,
      is_member_only: false,
      code: 'X',
      created_at: 'c',
      movies: [{ id: 3, title: 'P', cover_image: 'p.jpg', duration_min: 90, description: 'long text', all_branches: 1 }]
    });

    expect(trimmed).not.toHaveProperty('is_member_only');
    expect(trimmed).not.toHaveProperty('code');
    expect(trimmed.movies[0]).not.toHaveProperty('description');
    // The movies are already those of the asked branch: no branch scope is sent
    expect(trimmed.movies[0]).not.toHaveProperty('all_branches');
    expect(trimmed.movies[0]).toEqual({ id: 3, title: 'P', cover_image: 'p.jpg', duration_min: 90 });
  });

  it('a VR package keeps what the VR section reads', () => {
    const trimmed = toPublicVrPackage({ id: 5, name: 'VR', is_member_only: true, branch_ids_parsed: [1], max_players: 4 });

    expect(trimmed).not.toHaveProperty('is_member_only');
    expect(trimmed).not.toHaveProperty('branch_ids_parsed');
    expect(trimmed.max_players).toBe(4);
  });
});
