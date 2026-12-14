import React from 'react';
import { AlertTriangle, FileSpreadsheet } from 'lucide-react';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { isImportReady, type ImportPreview, type ImportRow, type ImportRowStatus } from '@/lib/showtime-import';

/**
 * The preview of an Excel import (Showtimes screen): what the file will do to the branch's schedule before it is saved.
 * In order: the counts, the problems of the whole file, the rows (errors first, then by time), the slots the file drops.
 * Saving replaces the whole schedule; it stays off while one row has an error.
 */

// ==== LOOK ====
const STATUS_LABELS: Record<ImportRowStatus, string> = {
  error: 'Lỗi',
  add: 'Thêm',
  change: 'Đổi',
  same: 'Giữ nguyên'
};

const STATUS_TONES: Record<ImportRowStatus, string> = {
  error: 'bg-red-100 text-red-700',
  add: 'bg-emerald-100 text-emerald-700',
  change: 'bg-amber-100 text-amber-800',
  same: 'bg-slate-100 text-slate-600'
};

// ==== PARTS ====
function CountChip({ label, count, tone }: { label: string; count: number; tone: string }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${count > 0 ? tone : 'bg-slate-50 text-slate-400'}`}>
      {label} {count}
    </span>
  );
}

function sortedRows(rows: ImportRow[]): ImportRow[] {
  return [...rows].sort((first, second) => {
    const firstError = first.status === 'error' ? 0 : 1;
    const secondError = second.status === 'error' ? 0 : 1;
    if (firstError !== secondError) return firstError - secondError;
    return first.start_time.localeCompare(second.start_time) || first.row_no - second.row_no;
  });
}

function RowLine({ row }: { row: ImportRow }) {
  const isError = row.status === 'error';
  return (
    // From sm: row number, times, movie, status in one line. On a phone: times and status, the movie on its own line.
    <li
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 px-4 py-2 text-sm sm:grid-cols-[56px_110px_minmax(0,1fr)_88px] ${
        isError ? 'bg-red-50/70' : ''
      }`}
    >
      <span className="hidden pt-0.5 text-xs tabular-nums text-slate-400 sm:block">Dòng {row.row_no}</span>
      <span className="tabular-nums font-semibold text-slate-800">
        <span className="mr-2 text-xs font-normal text-slate-400 sm:hidden">Dòng {row.row_no}</span>
        {row.start_time || '—'} – {row.end_time || '—'}
        {row.end_auto && <span className="block text-[11px] font-normal text-slate-400">giờ kết thúc tự tính</span>}
      </span>
      <span className="order-last col-span-2 min-w-0 sm:order-none sm:col-span-1">
        <span className="block truncate text-slate-700" title={row.movie_title || undefined}>
          {row.movie_title || <span className="text-slate-400">(chưa có phim)</span>}
        </span>
        {row.message && <span className="block text-xs text-red-700">{row.message}</span>}
        {row.before && <span className="block truncate text-xs text-amber-700">Trước: {row.before}</span>}
      </span>
      <span className={`justify-self-end rounded-md px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONES[row.status]}`}>
        {STATUS_LABELS[row.status]}
      </span>
    </li>
  );
}

// ==== DIALOG ====
interface Props {
  open: boolean;
  branchName: string;
  fileName: string;
  /** The file was exported from another branch: said above the counts, not blocking (copying a schedule is allowed) */
  otherBranchName?: string | null;
  preview: ImportPreview | null;
  busy: boolean;
  onClose: () => void;
  onPickAnother: () => void;
  onConfirm: () => void;
}

export default function ShowtimeImportDialog({
  open,
  branchName,
  fileName,
  otherBranchName,
  preview,
  busy,
  onClose,
  onPickAnother,
  onConfirm
}: Props) {
  const isReady = preview ? isImportReady(preview) : false;
  const counts = preview?.counts;
  return (
    <AdminDialog
      open={open}
      onClose={onClose}
      mode="view"
      busy={busy}
      size="lg"
      icon={<FileSpreadsheet className="h-5 w-5" />}
      title={`Nhập lịch chiếu · ${branchName}`}
      subtitle={`File: ${fileName}. Xem lại trước khi lưu: lịch hiện tại sẽ được thay bằng toàn bộ file.`}
      footer={
        <AdminDialogFooter
          onCancel={onClose}
          onSubmit={onConfirm}
          submitDisabled={!isReady}
          submitText={preview ? `Thay lịch (${preview.slots.length} suất)` : 'Thay lịch'}
          busy={busy}
          leading={
            <button
              type="button"
              onClick={onPickAnother}
              disabled={busy}
              className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-all hover:bg-slate-50 disabled:opacity-50"
            >
              Chọn file khác
            </button>
          }
        />
      }
    >
      {preview && counts && (
        <div className="space-y-4">
          {otherBranchName && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              File này xuất từ chi nhánh {otherBranchName}. Lưu sẽ đặt lịch đó cho {branchName}.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <CountChip label="Thêm" count={counts.add} tone="bg-emerald-100 text-emerald-700" />
            <CountChip label="Đổi" count={counts.change} tone="bg-amber-100 text-amber-800" />
            <CountChip label="Giữ nguyên" count={counts.same} tone="bg-slate-100 text-slate-700" />
            <CountChip label="Bỏ" count={counts.removed} tone="bg-orange-100 text-orange-700" />
            <CountChip label="Lỗi" count={counts.error} tone="bg-red-100 text-red-700" />
          </div>

          {(counts.error > 0 || preview.file_problems.length > 0) && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {preview.file_problems.map((problem) => (
                <p key={problem} className="font-semibold">
                  {problem}
                </p>
              ))}
              {counts.error > 0 && (
                <p>
                  {counts.error} dòng lỗi (tô đỏ bên dưới). Sửa trong file rồi bấm "Chọn file khác"; chưa có gì được lưu.
                </p>
              )}
            </div>
          )}

          {preview.rows.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <p className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-600">
                Các suất trong file ({preview.rows.length})
              </p>
              <ul className="max-h-[46vh] divide-y divide-slate-100 overflow-y-auto">
                {sortedRows(preview.rows).map((row) => (
                  <RowLine key={row.row_no} row={row} />
                ))}
              </ul>
            </div>
          )}

          {preview.removed.length > 0 && (
            <div className="rounded-xl border border-orange-200 bg-orange-50/60 px-4 py-3">
              <p className="text-xs font-semibold text-orange-800">
                Suất hiện có sẽ bị bỏ vì không có trong file ({preview.removed.length})
              </p>
              <ul className="mt-1.5 space-y-0.5 text-sm text-orange-900">
                {preview.removed.map((slot) => (
                  <li key={slot.id} className="truncate tabular-nums">
                    {slot.start_time} – {slot.end_time}
                    {slot.movie_title ? ` · ${slot.movie_title}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </AdminDialog>
  );
}
