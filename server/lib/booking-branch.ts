import { and, eq, isNull } from 'drizzle-orm';

/**
 * Every new order must belong to a branch. When the request and the ticket package name none, the default branch is
 * used. When there is no default branch either, the order is refused instead of being saved without a branch.
 *
 * The default branch should be the branch that owns orders made before branches existed (HCM).
 */
export async function resolveOrderBranchId(
  anyDb: any,
  branchesTable: any,
  requestedBranchId: number | null | undefined
): Promise<number> {
  const requested = Number(requestedBranchId);
  if (Number.isInteger(requested) && requested > 0) return requested;

  const defaultBranch = await anyDb.query.branches.findFirst({
    where: and(eq(branchesTable.is_default, true), isNull(branchesTable.deleted_at))
  });
  if (defaultBranch?.id) return Number(defaultBranch.id);

  const error: any = new Error('Vui lòng chọn chi nhánh để đặt vé.');
  error.status = 400;
  throw error;
}

/**
 * The branch row of a new order, when it can take orders: it exists, is not deleted, is active and is open.
 * Otherwise the order is refused (404 / 403) with the reason. Used by movie and VR orders alike.
 */
export async function assertBranchTakesOrders(anyDb: any, branchesTable: any, branchId: number) {
  const refuse = (status: number, message: string) => {
    const error: any = new Error(message);
    error.status = status;
    error.statusCode = status;
    return error;
  };
  const branch = await anyDb.query.branches.findFirst({
    where: and(eq(branchesTable.id, branchId), isNull(branchesTable.deleted_at))
  });
  if (!branch) throw refuse(404, 'Chi nhánh không tồn tại.');
  if (!branch.is_active) throw refuse(403, 'Chi nhánh hiện đang ngừng hoạt động.');
  if (!branch.is_open) throw refuse(403, 'Chi nhánh hiện đang đóng cửa. Vui lòng quay lại sau.');
  return branch;
}
