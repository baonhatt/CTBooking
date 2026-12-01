import { describe, it, expect, vi } from 'vitest';
import * as schema from '../../../shared/schema';
import { createMovieImpl, updateMovieImpl } from './movies';

const tables: any = {
  movies: (schema as any).movies,
  ticket_packages: (schema as any).ticket_packages,
  auditLogs: (schema as any).auditLogs
};
const staff = { id: 5, email: 'staff@example.com', fullname: 'Staff' };
const IMAGE = 'data:image/png;base64,iVBORw0KGgo=';
const OLD_COVER = 'https://res.cloudinary.com/c/image/upload/v1/ctbooking/movies/old_a1b2.webp';

const failingUploader = vi.fn(async (_base64: string, _folder: string): Promise<{ url: string }> => {
  throw Object.assign(new Error('Tải ảnh lên thất bại, vui lòng thử lại'), { statusCode: 502 });
});

/** Fake database: one movie row (or none); records every write. */
function makeDb(row: any) {
  const writes: any[] = [];
  const db: any = {
    query: { movies: { findFirst: vi.fn(async () => row) } },
    update: (table: any) => ({
      set: (values: any) => ({
        where: () => {
          writes.push({ kind: 'update', table, values });
          return Promise.resolve([{ ...row, ...values }]);
        }
      })
    }),
    insert: (table: any) => ({
      values: (values: any) => {
        writes.push({ kind: 'insert', table, values });
        const rows = [{ id: 99, ...values }];
        return { returning: async () => rows };
      }
    }),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [], orderBy: async () => [] }) }) }),
    batch: async (statements: any[]) => Promise.all(statements)
  };
  return { db, writes };
}

describe('movies: a failed cover upload stops the save', () => {
  it('create: the error reaches the caller and no movie is written', async () => {
    const { db, writes } = makeDb(undefined);
    await expect(
      createMovieImpl(
        db,
        tables,
        { title: 'Phim', duration_min: 90, release_date: null, all_branches: true, cover_image_base64: IMAGE },
        undefined,
        undefined,
        failingUploader,
        staff
      )
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(writes).toHaveLength(0);
  });

  it('update: the error reaches the caller, nothing is saved and the old cover is not deleted', async () => {
    const { db, writes } = makeDb({ id: 3, title: 'Phim', cover_image: OLD_COVER });
    const deleter = vi.fn(async (_url: string) => undefined);
    await expect(
      updateMovieImpl(
        db,
        tables,
        3,
        { title: 'Phim mới', cover_image_base64: IMAGE },
        undefined,
        undefined,
        failingUploader,
        deleter,
        staff
      )
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(writes).toHaveLength(0);
    expect(deleter).not.toHaveBeenCalled();
  });
});
