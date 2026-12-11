import { describe, it, expect, vi, beforeEach } from 'vitest';
import ticketsRouter from './tickets.router';
import { exportTicketPackagesImpl, listTicketPackagesImpl } from '../../../../server/routes/admin/tickets';

// The guards are tested elsewhere. Here the caller is the Super Admin (no branch limit) unless x-test-branches is sent.
vi.mock('../../middleware', () => ({
  requireStaffAuth: async (c: any, next: any) => {
    c.set('staffId', 1);
    c.set('staffEmail', 'root@example.com');
    c.set('staffFullname', 'Root');
    // x-test-branches: a branch staff member of those branches; without it the Super Admin
    const branches = (c.req.header('x-test-branches') || '').split(',').filter(Boolean).map(Number);
    c.set('isSuperAdmin', branches.length === 0);
    c.set('staffBranchIds', branches);
    await next();
  },
  requirePermission: () => async (_c: any, next: any) => next(),
  // Every permission is granted here, so an edit keeps the is_active it sends
  dropStatusWithoutToggleRight: (_c: any, _module: string, body: any) => body
}));

// The list and the export are faked here (their SQL is tested in operations-lists.db.test.ts); create stays real
vi.mock('../../../../server/routes/admin/tickets', async (importOriginal) => ({
  ...(await importOriginal<any>()),
  listTicketPackagesImpl: vi.fn(async () => ({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 })),
  exportTicketPackagesImpl: vi.fn(async () => ({ items: [{ id: 7 }], total: 1, truncated: false, limit: 5000 }))
}));

// What the database answers to the package INSERT: no row back, or an error
let insertAnswer: () => Promise<any[]> = async () => [];
vi.mock('drizzle-orm/d1', () => ({
  drizzle: () => ({
    insert: () => ({ values: () => ({ returning: () => insertAnswer() }) })
  })
}));

const env = { cinema_db: {} };
const executionContext: any = { waitUntil: () => undefined, passThroughOnException: () => undefined };

/** A VR package for every branch: nothing is read from the database before the INSERT */
const VR_PACKAGE = { name: 'VR mới', price: 90000, type: 'vr', all_branches: false, branch_ids: [] };

function create(body: unknown) {
  return ticketsRouter.request(
    '/api/admin/tickets',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    env,
    executionContext
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  insertAnswer = async () => [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('POST /api/admin/tickets: the status comes from the impl, not from the wording', () => {
  it('a package the database did not create answers 403 with the plain sentence', async () => {
    const response = await create(VR_PACKAGE);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ status: 'error', message: 'Không tạo được gói vé' });
  });

  it('a refusal with its own status keeps it (price 0 answers 400)', async () => {
    const response = await create({ ...VR_PACKAGE, price: 0 });
    expect(response.status).toBe(400);
  });

  it('an unexpected error answers 500 whatever its words', async () => {
    insertAnswer = async () => {
      throw new Error('Không thể ghi vào cơ sở dữ liệu');
    };
    const response = await create(VR_PACKAGE);
    expect(response.status).toBe(500);
  });
});

function get(path: string, headers: Record<string, string> = {}) {
  return ticketsRouter.request(path, { method: 'GET', headers }, env, executionContext);
}

describe('GET /api/admin/tickets: the "Hiển thị" filters', () => {
  it('member_only=true and hidden=true reach the list; other values are off', async () => {
    await get('/api/admin/tickets?member_only=true&hidden=true');
    expect((listTicketPackagesImpl as any).mock.calls.at(-1)[2]).toMatchObject({ member_only: true, hidden_only: true });

    await get('/api/admin/tickets?member_only=1&hidden=yes');
    expect((listTicketPackagesImpl as any).mock.calls.at(-1)[2]).toMatchObject({ member_only: false, hidden_only: false });
  });
});

describe('GET /api/admin/tickets/export ("Xuất bảng giá")', () => {
  it('is not taken for a package id, and answers the export rows', async () => {
    const response = await get('/api/admin/tickets/export');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [{ id: 7 }], total: 1, truncated: false, limit: 5000 });
    expect(listTicketPackagesImpl).not.toHaveBeenCalled();
  });

  it('reads the same filters as the list, trimmed, with the staff member\'s branch limit and no page', async () => {
    await get('/api/admin/tickets/export?q=%20VIP%20&type=movie&status=inactive&branch_id=2&movie_id=9&member_only=true&hidden=true&sort=price&dir=desc', {
      'x-test-branches': '2,3'
    });
    const filters = (exportTicketPackagesImpl as any).mock.calls[0][2];
    expect(filters).toMatchObject({
      q: 'VIP',
      type: 'movie',
      status: 'inactive',
      branch_id: 2,
      movie_id: 9,
      member_only: true,
      hidden_only: true,
      sort: 'price',
      dir: 'desc',
      restrictToBranchIds: [2, 3]
    });
    expect(filters).not.toHaveProperty('page');
  });

  it('gives the Super Admin no branch limit and drops unknown choices', async () => {
    await get('/api/admin/tickets/export?type=toys&status=x&branch_id=all');
    expect((exportTicketPackagesImpl as any).mock.calls[0][2]).toMatchObject({
      type: 'all',
      status: undefined,
      branch_id: undefined,
      restrictToBranchIds: null
    });
  });

  it('answers 500 with a plain message when the read fails', async () => {
    (exportTicketPackagesImpl as any).mockRejectedValueOnce(new Error('D1_ERROR: boom'));
    const response = await get('/api/admin/tickets/export');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' });
  });
});
