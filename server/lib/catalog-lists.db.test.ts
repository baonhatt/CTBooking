import { describe, it, expect } from 'vitest';
import { makeSqliteDb, insertRows } from '../test-utils/sqlite-db';
import {
  textList,
  genreSlug,
  loadMovieGenres,
  withMovieGenres,
  movieGenresStatements,
  loadPackageFeatures,
  withPackageFeatures,
  packageFeaturesStatements,
  loadBranchBanners,
  branchBannersStatements,
  loadBranchPaymentAccounts,
  branchPaymentAccountStatement,
  paymentConfigOf,
  settingsWithoutPayment,
  settingsWithPayment,
  withBranchLists
} from './catalog-lists';

// The lists that were JSON text, as tables (genres, package features, branch banners, branch bank account), on a real
// in-memory SQLite database.

const NOW = '2026-11-01T00:00:00.000Z';

const ACCOUNT = { bank_code: 'VCB', bank_name: 'Vietcombank', account_number: '0071000123', account_name: 'CINE', qr_code_url: '' };

function listsDb() {
  const { db, raw } = makeSqliteDb(['movies', 'genres', 'movie_genres', 'package_features', 'branches', 'branch_banners', 'branch_payment_accounts']);
  insertRows(raw, 'movies', [
    { id: 1, title: 'Phim 1', all_branches: 1, created_at: NOW, updated_at: NOW },
    { id: 2, title: 'Phim 2', all_branches: 1, created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'branches', [
    { id: 1, name: 'CN 1', code: 'CN1', settings: JSON.stringify({ hotline: '0900' }), created_at: NOW, updated_at: NOW },
    { id: 2, name: 'CN 2', code: 'CN2', created_at: NOW, updated_at: NOW }
  ]);
  const genres = () => raw.prepare('SELECT id, name, slug FROM genres ORDER BY id').all() as any[];
  return { db, raw, genres };
}

describe('textList and genreSlug', () => {
  it('reads a list from an array, JSON text or a comma list: trimmed, not empty, each once, in order', () => {
    expect(textList([' Hài ', '', 'Hài', 'Kinh dị', null])).toEqual(['Hài', 'Kinh dị']);
    expect(textList('["Hài","Kinh dị"]')).toEqual(['Hài', 'Kinh dị']);
    expect(textList('Hài, Kinh dị ,')).toEqual(['Hài', 'Kinh dị']);
    expect(textList('Một dòng')).toEqual(['Một dòng']);
    expect(textList(undefined)).toEqual([]);
    expect(textList('   ')).toEqual([]);
  });

  it('a slug has no accents, case or spaces', () => {
    expect(genreSlug('Hành động')).toBe('hanh-dong');
    expect(genreSlug('ĐỘNG VẬT')).toBe('dong-vat');
    expect(genreSlug('  Sci-Fi / Viễn tưởng ')).toBe('sci-fi-vien-tuong');
    expect(genreSlug('!!!')).toBe('the-loai');
  });
});

describe('movie genres', () => {
  it('writes the genres of a movie in their order, creating each new genre once', async () => {
    const { db, genres } = listsDb();

    await db.batch(await movieGenresStatements(db, 1, ['Hành động', 'Hài']));
    await db.batch(await movieGenresStatements(db, 2, ['Kinh dị', 'Hành động']));

    expect((await loadMovieGenres(db, [1, 2])).get(1)).toEqual(['Hành động', 'Hài']);
    expect((await loadMovieGenres(db, [1, 2])).get(2)).toEqual(['Kinh dị', 'Hành động']);
    expect(genres().map((genre) => genre.slug)).toEqual(['hanh-dong', 'hai', 'kinh-di']);
  });

  it('a name that differs only by case or accents is the same genre (found by slug)', async () => {
    const { db, genres } = listsDb();
    await db.batch(await movieGenresStatements(db, 1, ['Hành động']));

    await db.batch(await movieGenresStatements(db, 2, ['HÀNH ĐỘNG']));

    expect(genres()).toHaveLength(1);
    // The genre keeps the name it was created with
    expect((await loadMovieGenres(db, [2])).get(2)).toEqual(['Hành động']);
  });

  it('writing again replaces the list and its order; an empty list removes every genre', async () => {
    const { db } = listsDb();
    await db.batch(await movieGenresStatements(db, 1, ['Hành động', 'Hài', 'Kinh dị']));

    await db.batch(await movieGenresStatements(db, 1, ['Kinh dị', 'Hành động']));
    expect((await loadMovieGenres(db, [1])).get(1)).toEqual(['Kinh dị', 'Hành động']);

    await db.batch(await movieGenresStatements(db, 1, []));
    expect((await loadMovieGenres(db, [1])).has(1)).toBe(false);
  });

  // KNOWN BUG (reported, not fixed here): two names with the same slug in one list ("Hành động", "HÀNH ĐỘNG") give
  // two movie_genres rows for one genre. D1 refuses the second (PRIMARY KEY (movie_id, genre_id) in migration 0006),
  // so the movie cannot be saved. The schema in shared/schema.ts has no such key, so the table is made by hand here.
  // Remove .fails once movieGenresStatements keeps one name per slug.
  it('two names of the same genre in one list are saved once', async () => {
    const { db, raw } = listsDb();
    raw.exec('DROP TABLE movie_genres');
    raw.exec(
      'CREATE TABLE movie_genres (movie_id integer NOT NULL, genre_id integer NOT NULL, position integer NOT NULL, ' +
        'created_at text NOT NULL, updated_at text NOT NULL, PRIMARY KEY (movie_id, genre_id))'
    );

    await db.batch(await movieGenresStatements(db, 1, ['Hành động', 'HÀNH ĐỘNG']));

    expect((await loadMovieGenres(db, [1])).get(1)).toEqual(['Hành động']);
  });

  it('adds genres to movie rows (a movie without genres gets [])', async () => {
    const { db } = listsDb();
    await db.batch(await movieGenresStatements(db, 1, ['Hài']));

    expect(await withMovieGenres(db, [{ id: 1 }, { id: 2 }])).toEqual([
      { id: 1, genres: ['Hài'] },
      { id: 2, genres: [] }
    ]);
    expect(await loadMovieGenres(db, [])).toEqual(new Map());
  });
});

describe('package features', () => {
  it('writes the lines of a package in their order and reads them back; writing again replaces them', async () => {
    const { db } = listsDb();

    await db.batch(packageFeaturesStatements(db, 10, ['Bắp nước', ' Ghế đôi ', '', 'Bắp nước']));
    await db.batch(packageFeaturesStatements(db, 11, ['Kính VR']));
    expect((await loadPackageFeatures(db, [10, 11])).get(10)).toEqual(['Bắp nước', 'Ghế đôi']);

    await db.batch(packageFeaturesStatements(db, 10, ['Ghế đôi', 'Nước']));
    expect(await withPackageFeatures(db, [{ id: 10 }, { id: 11 }, { id: 12 }])).toEqual([
      { id: 10, features: ['Ghế đôi', 'Nước'] },
      { id: 11, features: ['Kính VR'] },
      { id: 12, features: [] }
    ]);

    await db.batch(packageFeaturesStatements(db, 10, []));
    expect((await loadPackageFeatures(db, [10])).has(10)).toBe(false);
  });
});

describe('branch banners', () => {
  it('writes the banner urls of a branch in their order; writing again replaces them', async () => {
    const { db } = listsDb();

    await db.batch(branchBannersStatements(db, 1, ['b.jpg', 'a.jpg']));
    await db.batch(branchBannersStatements(db, 2, ['c.jpg']));
    expect((await loadBranchBanners(db, [1, 2])).get(1)).toEqual(['b.jpg', 'a.jpg']);

    await db.batch(branchBannersStatements(db, 1, ['a.jpg']));
    expect((await loadBranchBanners(db, [1, 2])).get(1)).toEqual(['a.jpg']);
    expect((await loadBranchBanners(db, [1, 2])).get(2)).toEqual(['c.jpg']);
  });
});

describe('branch bank account', () => {
  it('inserts the one account of a branch, then updates it in place', async () => {
    const { db, raw } = listsDb();

    await branchPaymentAccountStatement(db, 1, ACCOUNT);
    await branchPaymentAccountStatement(db, 1, { ...ACCOUNT, account_number: '999', account_name: 'NEW' });

    expect(raw.prepare('SELECT count(*) AS n FROM branch_payment_accounts').get()).toEqual({ n: 1 });
    expect((await loadBranchPaymentAccounts(db, [1, 2])).get(1)).toEqual({ ...ACCOUNT, account_number: '999', account_name: 'NEW' });
    expect((await loadBranchPaymentAccounts(db, [1, 2])).has(2)).toBe(false);
  });

  it('reads the account part of settings, trimmed, with every field', () => {
    expect(paymentConfigOf(JSON.stringify({ hotline: '1', payment_config: { bank_code: ' VCB ', account_number: 123 } }))).toEqual({
      bank_code: 'VCB',
      bank_name: '',
      account_number: '123',
      account_name: '',
      qr_code_url: ''
    });
    expect(paymentConfigOf({ hotline: '1' })).toBeUndefined();
    expect(paymentConfigOf('{broken')).toBeUndefined();
    expect(paymentConfigOf(null)).toBeUndefined();
  });

  it('settingsWithoutPayment keeps the rest of the settings and drops the account', () => {
    expect(JSON.parse(settingsWithoutPayment(JSON.stringify({ hotline: '1', payment_config: ACCOUNT }))!)).toEqual({ hotline: '1' });
    expect(JSON.parse(settingsWithoutPayment({ map: 'x', payment_config: ACCOUNT })!)).toEqual({ map: 'x' });
    expect(settingsWithoutPayment(null)).toBeNull();
    expect(settingsWithoutPayment('')).toBeNull();
    // Text that is not JSON is kept as it is
    expect(settingsWithoutPayment('{broken')).toBe('{broken');
  });

  it('settingsWithPayment puts the stored account back as payment_config, never the old one inside the settings', () => {
    const old = JSON.stringify({ hotline: '1', payment_config: { bank_code: 'OLD' } });

    expect(JSON.parse(settingsWithPayment(old, ACCOUNT)!)).toEqual({ hotline: '1', payment_config: ACCOUNT });
    expect(JSON.parse(settingsWithPayment(old, undefined)!)).toEqual({ hotline: '1' });
    expect(JSON.parse(settingsWithPayment(null, ACCOUNT)!)).toEqual({ payment_config: ACCOUNT });
    expect(settingsWithPayment(null, undefined)).toBeNull();
    expect(JSON.parse(settingsWithPayment('{broken', undefined)!)).toEqual({});
  });

  it('withBranchLists adds the banners and the account to branch rows', async () => {
    const { db } = listsDb();
    await db.batch(branchBannersStatements(db, 1, ['a.jpg', 'b.jpg']));
    await branchPaymentAccountStatement(db, 1, ACCOUNT);

    const rows = await withBranchLists(db, [
      { id: 1, settings: JSON.stringify({ hotline: '0900' }) },
      { id: 2, settings: null }
    ]);

    expect(JSON.parse(rows[0].banner_images)).toEqual(['a.jpg', 'b.jpg']);
    expect(JSON.parse(rows[0].settings!)).toEqual({ hotline: '0900', payment_config: ACCOUNT });
    expect(rows[1]).toEqual({ id: 2, banner_images: '[]', settings: null });
  });
});
