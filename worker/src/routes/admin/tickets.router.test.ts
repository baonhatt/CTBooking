import { describe, it, expect, vi, beforeEach } from 'vitest';
import ticketsRouter from './tickets.router';

// The guards are tested elsewhere. Here the caller is the Super Admin (no branch limit).
vi.mock('../../middleware', () => ({
  requireStaffAuth: async (c: any, next: any) => {
    c.set('staffId', 1);
    c.set('staffEmail', 'root@example.com');
    c.set('staffFullname', 'Root');
    c.set('isSuperAdmin', true);
    c.set('staffBranchIds', []);
    await next();
  },
  requirePermission: () => async (_c: any, next: any) => next()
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
