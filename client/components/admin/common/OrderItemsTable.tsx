import { Gamepad2, TicketIcon } from 'lucide-react';
import { formatVnd } from '@/lib/format';
import { type OrderItem, isOrderItemDiscounted, orderItemGross, orderItemName, orderItemTotal } from '@/lib/order-items';
import { OrderItemMovieList } from './OrderItemMovieList';
import { ADMIN_COL_TEXT, ADMIN_COL_NUM, ADMIN_COL_CHIP } from './adminTokens';

/*
 * The lines of one kind (movie packages or VR packages) of an order, as a small invoice table.
 * Every amount comes from the line as stored when the order was made: the unit price, the line total after its share
 * of the voucher, and the "ĐƯỢC GIẢM" badge when the line took part of the discount. Nothing is recomputed from the
 * voucher's current scope, so a voucher edited later never changes an old invoice.
 */

type Props = {
  items: OrderItem[];
  kind: 'movie' | 'vr';
  /** compact: the transaction dialog; regular: the larger ticket check screen */
  size?: 'compact' | 'regular';
  emptyText?: string;
  /** Whether a package's long movie list starts opened (ticket check) instead of folded behind its toggle. */
  moviesDefaultOpen?: boolean;
};

const TONE_BY_KIND = {
  movie: { head: 'bg-blue-50/70 text-blue-800', border: 'border-blue-200/60', icon: 'bg-blue-100 text-blue-700', total: 'text-blue-900' },
  vr: { head: 'bg-purple-50/70 text-purple-800', border: 'border-purple-200/60', icon: 'bg-purple-100 text-purple-700', total: 'text-purple-900' }
};

function DiscountBadge() {
  return (
    <span className="inline-block ml-1.5 px-1 py-[1px] align-middle text-[11px] font-black text-rose-600 bg-rose-50 border border-rose-200 rounded">
      ĐƯỢC GIẢM
    </span>
  );
}

/** Name, code and (movie lines) the movies the customer got with this package. */
function LineNameCell({ item, size, moviesDefaultOpen }: { item: OrderItem; size: 'compact' | 'regular'; moviesDefaultOpen: boolean }) {
  const tone = TONE_BY_KIND[item.package_type === 'vr' ? 'vr' : 'movie'];
  const Icon = item.package_type === 'vr' ? Gamepad2 : TicketIcon;
  return (
    <div className="flex items-start gap-1.5">
      <div className={`w-5 h-5 mt-0.5 rounded-md flex items-center justify-center shrink-0 ${tone.icon}`}>
        <Icon className="w-3 h-3" />
      </div>
      <div className="min-w-0">
        <p className={`${size === 'regular' ? 'text-sm' : 'text-[11px]'} font-semibold text-slate-800 leading-tight`}>
          {orderItemName(item)}
          {isOrderItemDiscounted(item) ? <DiscountBadge /> : null}
        </p>
        {item.package_code ? <p className="text-[11px] text-slate-400">{item.package_code}</p> : null}
        <OrderItemMovieList item={item} defaultOpen={moviesDefaultOpen} />
      </div>
    </div>
  );
}

/** Line total after the voucher; the price before it is struck through when the line was discounted. */
function LineTotalCell({ item, totalClass }: { item: OrderItem; totalClass: string }) {
  return (
    <div className="flex flex-col items-end">
      {isOrderItemDiscounted(item) ? (
        <span className="text-[11px] line-through text-slate-400">{formatVnd(orderItemGross(item))}</span>
      ) : null}
      <span className={`font-bold text-xs ${totalClass}`}>{formatVnd(orderItemTotal(item))}</span>
    </div>
  );
}

export function OrderItemsTable({ items, kind, size = 'compact', emptyText, moviesDefaultOpen = false }: Props) {
  const tone = TONE_BY_KIND[kind];
  if (items.length === 0) {
    return (
      <div className="text-center py-4 text-slate-400 text-sm bg-slate-50 rounded-lg border border-slate-200 border-dashed">
        {emptyText || (kind === 'vr' ? '(Không có chi tiết gói VR)' : '(Không có chi tiết gói vé)')}
      </div>
    );
  }
  return (
    <div className={`border rounded-lg overflow-hidden bg-white ${tone.border}`}>
      <table className="w-full text-xs text-left border-collapse">
        <thead className={tone.head}>
          <tr className="border-none">
            <th className={`py-2 px-2.5 font-bold uppercase text-[11px] ${ADMIN_COL_TEXT}`}>{kind === 'vr' ? 'Tên gói VR' : 'Tên gói / Vé'}</th>
            <th className={`py-2 px-1 font-bold uppercase text-[11px] text-nowrap w-8 ${ADMIN_COL_CHIP}`}>SL</th>
            <th className={`py-2 px-1.5 font-bold uppercase text-[11px] ${ADMIN_COL_NUM}`}>Đơn giá</th>
            <th className={`py-2 px-2.5 font-bold uppercase text-[11px] ${ADMIN_COL_NUM}`}>Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, position) => (
            <tr key={item.id ?? `${kind}-${position}`} className="border-t border-slate-100 hover:bg-transparent align-top">
              <td className={`py-2 px-2.5 ${ADMIN_COL_TEXT}`}>
                <LineNameCell item={item} size={size} moviesDefaultOpen={moviesDefaultOpen} />
              </td>
              <td className={`py-2 px-1 font-bold text-slate-700 text-xs text-nowrap ${ADMIN_COL_CHIP}`}>×{Number(item.quantity || 0)}</td>
              <td className={`py-2 px-1.5 text-[11px] text-slate-600 text-nowrap ${ADMIN_COL_NUM}`}>{formatVnd(item.unit_price)}</td>
              <td className={`py-2 px-2.5 text-nowrap ${ADMIN_COL_NUM}`}>
                <LineTotalCell item={item} totalClass={tone.total} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
