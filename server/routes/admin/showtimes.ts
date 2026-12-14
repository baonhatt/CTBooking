import { eq, and, ne, asc, sql, isNull, inArray } from 'drizzle-orm';
import { logAuditAction } from '../../lib/audit-logger';
import { formatDateForDb } from '../../lib/date-utils';
import { isValidTime, normalizeTime } from '../../lib/showtime-utils';
import { moviesAtBranch, movieServesBranch } from '../../lib/catalog-scope';
import { findScheduleProblems, normalizeScheduleTime, type ScheduleSlot } from '../../../shared/showtime-schedule';

type StaffInfo = { id: number; email: string; fullname: string };

function assertBranchAccess(branchId: number, restrictToBranchIds: number[] | null) {
  if (restrictToBranchIds === null) return;
  if (!restrictToBranchIds.includes(branchId)) {
    const err: any = new Error('Bạn không có quyền thao tác chi nhánh này');
    err.statusCode = 403;
    throw err;
  }
}

function mapShowtimeRow(row: any) {
  return {
    id: row.id,
    branch_id: row.branch_id,
    movie_id: row.movie_id,
    start_time: row.start_time,
    end_time: row.end_time,
    created_at: row.created_at,
    updated_at: row.updated_at,
    movie_title: row.movie_title ?? null,
    movie_duration_min: row.movie_duration_min ?? 0,
    movie_cover_image: row.movie_cover_image ?? null,
    movie_deleted: Boolean(row.movie_deleted_at),
    // A movie turned off ("Ngừng hoạt động"): customers no longer see it, so its slots show nothing on the site
    movie_inactive: !row.movie_deleted_at && (row.movie_is_active === false || row.movie_is_active === 0)
  };
}

async function findOverlappingShowtime(
  db: any,
  tables: { showtimes: any },
  branchId: number,
  startTime: string,
  endTime: string,
  excludeId?: number
) {
  const conditions: any[] = [
    eq(tables.showtimes.branch_id, branchId),
    sql`${tables.showtimes.start_time} < ${endTime} AND ${tables.showtimes.end_time} > ${startTime}`
  ];
  if (excludeId) conditions.push(ne(tables.showtimes.id, excludeId));

  const [existing] = await db
    .select({ id: tables.showtimes.id, start_time: tables.showtimes.start_time, end_time: tables.showtimes.end_time })
    .from(tables.showtimes)
    .where(and(...conditions))
    .limit(1);

  return existing ?? null;
}

export async function listShowtimesImpl(
  db: any,
  tables: { showtimes: any; movies: any },
  branchId: number,
  restrictToBranchIds: number[] | null
) {
  if (!branchId) {
    return { status: 'error', message: 'Thiếu chi nhánh', statusCode: 400 };
  }
  assertBranchAccess(branchId, restrictToBranchIds);

  const rows = await db
    .select({
      id: tables.showtimes.id,
      branch_id: tables.showtimes.branch_id,
      movie_id: tables.showtimes.movie_id,
      start_time: tables.showtimes.start_time,
      end_time: tables.showtimes.end_time,
      created_at: tables.showtimes.created_at,
      updated_at: tables.showtimes.updated_at,
      movie_title: tables.movies.title,
      movie_duration_min: tables.movies.duration_min,
      movie_cover_image: tables.movies.cover_image,
      movie_deleted_at: tables.movies.deleted_at,
      movie_is_active: tables.movies.is_active
    })
    .from(tables.showtimes)
    .leftJoin(tables.movies, eq(tables.showtimes.movie_id, tables.movies.id))
    .where(eq(tables.showtimes.branch_id, branchId))
    .orderBy(asc(tables.showtimes.start_time));

  return { items: rows.map(mapShowtimeRow) };
}

/**
 * The schedules of every branch the staff member works at (null = Super Admin, every branch), in one query, for the
 * overview page. Each row carries its branch_id; the page groups them.
 */
export async function listShowtimesForAllBranchesImpl(
  db: any,
  tables: { showtimes: any; movies: any },
  restrictToBranchIds: number[] | null
) {
  if (restrictToBranchIds && restrictToBranchIds.length === 0) return { items: [] };
  const rows = await db
    .select({
      id: tables.showtimes.id,
      branch_id: tables.showtimes.branch_id,
      movie_id: tables.showtimes.movie_id,
      start_time: tables.showtimes.start_time,
      end_time: tables.showtimes.end_time,
      created_at: tables.showtimes.created_at,
      updated_at: tables.showtimes.updated_at,
      movie_title: tables.movies.title,
      movie_duration_min: tables.movies.duration_min,
      movie_cover_image: tables.movies.cover_image,
      movie_deleted_at: tables.movies.deleted_at,
      movie_is_active: tables.movies.is_active
    })
    .from(tables.showtimes)
    .leftJoin(tables.movies, eq(tables.showtimes.movie_id, tables.movies.id))
    .where(restrictToBranchIds ? inArray(tables.showtimes.branch_id, restrictToBranchIds) : undefined)
    .orderBy(asc(tables.showtimes.branch_id), asc(tables.showtimes.start_time));
  return { items: rows.map(mapShowtimeRow) };
}

export async function createShowtimeImpl(
  db: any,
  tables: { showtimes: any; movies: any; branches: any; auditLogs: any },
  data: { branch_id: number; movie_id: number; start_time: string; end_time: string },
  restrictToBranchIds: number[] | null,
  staffInfo?: StaffInfo
) {
  const branchId = Number(data.branch_id);
  const movieId = Number(data.movie_id);
  const startTime = normalizeTime(data.start_time);
  const endTime = normalizeTime(data.end_time);

  if (!branchId || !movieId) {
    return { status: 'error', message: 'Thiếu chi nhánh hoặc phim', statusCode: 400 };
  }
  if (!isValidTime(startTime) || !isValidTime(endTime)) {
    return { status: 'error', message: 'Giờ chiếu không hợp lệ (định dạng 10:00)', statusCode: 400 };
  }
  if (endTime <= startTime) {
    return { status: 'error', message: 'Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày', statusCode: 400 };
  }
  assertBranchAccess(branchId, restrictToBranchIds);

  const [branch] = await db
    .select({ id: tables.branches.id, deleted_at: tables.branches.deleted_at })
    .from(tables.branches)
    .where(eq(tables.branches.id, branchId))
    .limit(1);
  if (!branch) return { status: 'error', message: 'Không tìm thấy chi nhánh', statusCode: 404 };
  // A deleted branch takes no new showtimes. A hidden branch (is_active = false) still does: the Showtimes screen lists
  // hidden branches so their schedule can be prepared before they are shown again.
  if (branch.deleted_at) {
    return { status: 'error', message: 'Chi nhánh đã bị xóa, không thêm suất chiếu được', statusCode: 400 };
  }

  const [movie] = await db
    .select({ id: tables.movies.id, deleted_at: tables.movies.deleted_at })
    .from(tables.movies)
    .where(eq(tables.movies.id, movieId))
    .limit(1);
  if (!movie || movie.deleted_at) return { status: 'error', message: 'Không tìm thấy phim', statusCode: 404 };
  // A showtime only for a movie that is active and shown at that branch
  if (!(await movieServesBranch(db, movieId, branchId))) {
    return { status: 'error', message: 'Phim không chiếu ở chi nhánh này hoặc đang ngừng hoạt động', statusCode: 400 };
  }

  const overlap = await findOverlappingShowtime(db, tables, branchId, startTime, endTime);
  if (overlap) {
    return {
      status: 'error',
      message: `Suất bị trùng với khung ${overlap.start_time} – ${overlap.end_time}`,
      statusCode: 400
    };
  }

  const now = formatDateForDb(new Date()) as string;
  const [created] = await db
    .insert(tables.showtimes)
    .values({
      branch_id: branchId,
      movie_id: movieId,
      start_time: startTime,
      end_time: endTime,
      created_at: now,
      updated_at: now
    })
    .returning();

  if (staffInfo) {
    await logAuditAction(
      db,
      tables.auditLogs,
      'create',
      'showtimes',
      created.id,
      `Tạo suất chiếu ${startTime}-${endTime} (phim #${movieId}) chi nhánh #${branchId}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      undefined,
      JSON.stringify(created)
    );
  }

  return { status: 'success', item: created };
}

export async function updateShowtimeImpl(
  db: any,
  tables: { showtimes: any; movies: any; auditLogs: any },
  id: number,
  data: { movie_id?: number; start_time?: string; end_time?: string },
  restrictToBranchIds: number[] | null,
  staffInfo?: StaffInfo
) {
  const [existing] = await db.select().from(tables.showtimes).where(eq(tables.showtimes.id, id)).limit(1);
  if (!existing) return { status: 'error', message: 'Không tìm thấy suất chiếu', statusCode: 404 };
  assertBranchAccess(existing.branch_id, restrictToBranchIds);

  const movieId = data.movie_id !== undefined ? Number(data.movie_id) : existing.movie_id;
  const startTime = data.start_time !== undefined ? normalizeTime(data.start_time) : existing.start_time;
  const endTime = data.end_time !== undefined ? normalizeTime(data.end_time) : existing.end_time;

  if (!movieId) return { status: 'error', message: 'Thiếu phim', statusCode: 400 };
  if (!isValidTime(startTime) || !isValidTime(endTime)) {
    return { status: 'error', message: 'Giờ chiếu không hợp lệ (định dạng 10:00)', statusCode: 400 };
  }
  if (endTime <= startTime) {
    return { status: 'error', message: 'Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày', statusCode: 400 };
  }

  const [movie] = await db
    .select({ id: tables.movies.id, deleted_at: tables.movies.deleted_at })
    .from(tables.movies)
    .where(eq(tables.movies.id, movieId))
    .limit(1);
  if (!movie || movie.deleted_at) return { status: 'error', message: 'Không tìm thấy phim', statusCode: 404 };
  // A showtime only for a movie that is active and shown at that branch
  if (Number(movieId) !== Number(existing.movie_id) && !(await movieServesBranch(db, movieId, existing.branch_id))) {
    return { status: 'error', message: 'Phim không chiếu ở chi nhánh này hoặc đang ngừng hoạt động', statusCode: 400 };
  }

  const overlap = await findOverlappingShowtime(db, tables, existing.branch_id, startTime, endTime, id);
  if (overlap) {
    return {
      status: 'error',
      message: `Suất bị trùng với khung ${overlap.start_time} – ${overlap.end_time}`,
      statusCode: 400
    };
  }

  const now = formatDateForDb(new Date()) as string;
  const [updated] = await db
    .update(tables.showtimes)
    .set({
      movie_id: movieId,
      start_time: startTime,
      end_time: endTime,
      updated_at: now
    })
    .where(eq(tables.showtimes.id, id))
    .returning();

  if (staffInfo) {
    await logAuditAction(
      db,
      tables.auditLogs,
      'update',
      'showtimes',
      id,
      `Sửa suất chiếu #${id}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      JSON.stringify(existing),
      JSON.stringify(updated)
    );
  }

  return { status: 'success', item: updated };
}

export async function deleteShowtimeImpl(
  db: any,
  tables: { showtimes: any; auditLogs: any },
  id: number,
  restrictToBranchIds: number[] | null,
  staffInfo?: StaffInfo
) {
  const [existing] = await db.select().from(tables.showtimes).where(eq(tables.showtimes.id, id)).limit(1);
  if (!existing) return { status: 'error', message: 'Không tìm thấy suất chiếu', statusCode: 404 };
  assertBranchAccess(existing.branch_id, restrictToBranchIds);

  await db.delete(tables.showtimes).where(eq(tables.showtimes.id, id));

  if (staffInfo) {
    await logAuditAction(
      db,
      tables.auditLogs,
      'delete',
      'showtimes',
      id,
      `Xóa suất chiếu ${existing.start_time}-${existing.end_time} chi nhánh #${existing.branch_id}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      JSON.stringify(existing)
    );
  }

  return { status: 'success' };
}

/**
 * Copies the whole schedule of one branch over the schedule of another.
 *  - Only movies that can be shown at the target branch are copied (active, not deleted, for that branch). The number
 *    of skipped slots is returned.
 *  - The old schedule of the target is removed and the new slots are added in ONE batch, so a failure half way never
 *    leaves a cut schedule.
 *  - Nothing is removed when no slot can be copied.
 *  - The audit line keeps the schedule that was replaced.
 */
export async function copyShowtimesImpl(
  db: any,
  tables: { showtimes: any; auditLogs: any; movies?: any },
  data: { from_branch_id: number; to_branch_id: number },
  restrictToBranchIds: number[] | null,
  staffInfo?: StaffInfo
) {
  const fromBranchId = Number(data.from_branch_id);
  const toBranchId = Number(data.to_branch_id);

  if (!fromBranchId || !toBranchId) {
    return { status: 'error', message: 'Thiếu chi nhánh nguồn hoặc đích', statusCode: 400 };
  }
  if (fromBranchId === toBranchId) {
    return { status: 'error', message: 'Chi nhánh nguồn và đích phải khác nhau', statusCode: 400 };
  }

  assertBranchAccess(fromBranchId, restrictToBranchIds);
  assertBranchAccess(toBranchId, restrictToBranchIds);

  const source = await db
    .select()
    .from(tables.showtimes)
    .where(eq(tables.showtimes.branch_id, fromBranchId))
    .orderBy(asc(tables.showtimes.start_time));

  if (!source.length) {
    return { status: 'error', message: 'Chi nhánh nguồn chưa có lịch chiếu', statusCode: 400 };
  }

  // Only the movies shown at the target branch are copied
  const eligibleMovieIds = new Set((await moviesAtBranch(db, toBranchId)).map((movie) => Number(movie.id)));
  const copyable = source.filter((slot: any) => eligibleMovieIds.has(Number(slot.movie_id)));
  const skipped = source.length - copyable.length;

  if (!copyable.length) {
    return {
      status: 'error',
      message: 'Không có suất nào sao chép được: các phim của lịch nguồn không chiếu ở chi nhánh đích hoặc đang ngừng hoạt động',
      statusCode: 400
    };
  }

  // The schedule that will be replaced, kept for the audit line
  const replaced = await db
    .select()
    .from(tables.showtimes)
    .where(eq(tables.showtimes.branch_id, toBranchId))
    .orderBy(asc(tables.showtimes.start_time));

  // One batch: remove the old schedule and add the new one together
  const now = formatDateForDb(new Date()) as string;
  const statements = [
    db.delete(tables.showtimes).where(eq(tables.showtimes.branch_id, toBranchId)),
    ...copyable.map((slot: any) =>
      db.insert(tables.showtimes).values({
        branch_id: toBranchId,
        movie_id: slot.movie_id,
        start_time: slot.start_time,
        end_time: slot.end_time,
        created_at: now,
        updated_at: now
      })
    )
  ];
  if (typeof db.batch !== 'function') {
    return { status: 'error', message: 'Chưa sao chép được lịch chiếu, vui lòng báo bộ phận kỹ thuật.', statusCode: 500 };
  }
  await db.batch(statements);

  if (staffInfo) {
    await logAuditAction(
      db,
      tables.auditLogs,
      'copy',
      'showtimes',
      toBranchId,
      `Sao chép ${copyable.length} suất từ chi nhánh #${fromBranchId} sang #${toBranchId}` +
        (skipped ? ` (bỏ qua ${skipped} suất vì phim không chiếu ở chi nhánh đích)` : '') +
        `; thay ${replaced.length} suất cũ`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      JSON.stringify(replaced)
    );
  }

  return { status: 'success', copied: copyable.length, skipped, replaced: replaced.length };
}

/**
 * Replaces the whole schedule of a branch with the slots sent (the Excel import of the Showtimes screen).
 *  - Every slot follows the rules of shared/showtime-schedule.ts (times, end after start, a movie, no clash). On any
 *    problem nothing changes and every problem comes back in `errors`, with its row number.
 *  - A movie must be shown at the branch (active, not deleted, for that branch), or already be in the branch's
 *    schedule and not deleted: a slot of a movie turned off can be kept, like when one slot is edited.
 *  - The old schedule is removed and the new slots are added in ONE batch, like the copy.
 *  - The audit line keeps the schedule that was replaced and the new one.
 */
export async function replaceShowtimesImpl(
  db: any,
  tables: { showtimes: any; branches: any; movies: any; auditLogs: any },
  data: { branch_id: number; slots: Array<{ row_no?: number; movie_id: number; start_time: string; end_time: string }> },
  restrictToBranchIds: number[] | null,
  staffInfo?: StaffInfo
) {
  const branchId = Number(data?.branch_id);
  if (!branchId) return { status: 'error', message: 'Thiếu chi nhánh', statusCode: 400 };
  if (!Array.isArray(data?.slots)) return { status: 'error', message: 'Thiếu danh sách suất chiếu', statusCode: 400 };
  assertBranchAccess(branchId, restrictToBranchIds);

  const [branch] = await db
    .select({ id: tables.branches.id, deleted_at: tables.branches.deleted_at })
    .from(tables.branches)
    .where(eq(tables.branches.id, branchId))
    .limit(1);
  if (!branch) return { status: 'error', message: 'Không tìm thấy chi nhánh', statusCode: 404 };
  if (branch.deleted_at) {
    return { status: 'error', message: 'Chi nhánh đã bị xóa, không đặt lịch chiếu được', statusCode: 400 };
  }

  const slots: ScheduleSlot[] = data.slots.map((slot, index) => ({
    row_no: Number(slot?.row_no) || index + 1,
    start_time: normalizeScheduleTime(slot?.start_time),
    end_time: normalizeScheduleTime(slot?.end_time),
    movie_id: Number(slot?.movie_id) || null
  }));
  const problems = findScheduleProblems(slots);

  // The movies the schedule may use: those shown at the branch, plus the movies already in its schedule (not deleted)
  const replaced = await db
    .select()
    .from(tables.showtimes)
    .where(eq(tables.showtimes.branch_id, branchId))
    .orderBy(asc(tables.showtimes.start_time));
  const allowedMovieIds = new Set((await moviesAtBranch(db, branchId)).map((movie) => Number(movie.id)));
  const keptMovieIds = [...new Set<number>(replaced.map((slot: any) => Number(slot.movie_id)))].filter((id) => !allowedMovieIds.has(id));
  if (keptMovieIds.length > 0) {
    const keptMovies = await db
      .select({ id: tables.movies.id })
      .from(tables.movies)
      .where(and(inArray(tables.movies.id, keptMovieIds), isNull(tables.movies.deleted_at)));
    for (const movie of keptMovies) allowedMovieIds.add(Number(movie.id));
  }
  const problemRows = new Set(problems.map((problem) => problem.row_no));
  for (const slot of slots) {
    if (slot.movie_id && !problemRows.has(slot.row_no) && !allowedMovieIds.has(slot.movie_id)) {
      problems.push({ row_no: slot.row_no, message: 'Phim không chiếu ở chi nhánh này hoặc đã bị xóa' });
    }
  }
  if (problems.length > 0) {
    problems.sort((first, second) => first.row_no - second.row_no);
    return {
      status: 'error',
      message: problems.length === 1 ? problems[0].message : `Lịch có ${problems.length} dòng lỗi, chưa lưu gì`,
      errors: problems,
      statusCode: 400
    };
  }

  if (typeof db.batch !== 'function') {
    return { status: 'error', message: 'Chưa lưu được lịch chiếu, vui lòng báo bộ phận kỹ thuật.', statusCode: 500 };
  }
  const now = formatDateForDb(new Date()) as string;
  const newRows = [...slots]
    .sort((first, second) => first.start_time.localeCompare(second.start_time))
    .map((slot) => ({
      branch_id: branchId,
      movie_id: slot.movie_id as number,
      start_time: slot.start_time,
      end_time: slot.end_time,
      created_at: now,
      updated_at: now
    }));
  await db.batch([
    db.delete(tables.showtimes).where(eq(tables.showtimes.branch_id, branchId)),
    ...newRows.map((row) => db.insert(tables.showtimes).values(row))
  ]);

  if (staffInfo) {
    await logAuditAction(
      db,
      tables.auditLogs,
      'import',
      'showtimes',
      branchId,
      `Nhập lịch chiếu từ Excel cho chi nhánh #${branchId}: ${newRows.length} suất, thay ${replaced.length} suất cũ`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      JSON.stringify(replaced),
      JSON.stringify(newRows)
    );
  }

  return { status: 'success', imported: newRows.length, replaced: replaced.length };
}
