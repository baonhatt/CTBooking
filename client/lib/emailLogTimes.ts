/*
  The times of one email log in "Nhật ký email": the creation time always, and a second time only when it says more.
  A sent log keeps the sending time in sent_at; a failed log has no failed_at, so its failure time is updated_at
  (server/lib/mail-queue.ts writes updated_at when the send fails). Both are compared at minute precision, as shown.
*/

import { EMPTY_VALUE, formatVnDateTime } from './format';

export interface EmailLogTimeFields {
  status?: string | null;
  created_at?: string | null;
  sent_at?: string | null;
  updated_at?: string | null;
}

export interface EmailLogLaterTime {
  kind: 'sent' | 'failed';
  label: string;
  time: string;
}

/** "Gửi lúc …" / "Gửi lỗi lúc …", or null when there is no such time or it reads the same as the creation time */
export function email_log_later_time(log: EmailLogTimeFields): EmailLogLaterTime | null {
  const later =
    log.status === 'failed'
      ? { kind: 'failed' as const, label: 'Gửi lỗi lúc', value: log.updated_at }
      : { kind: 'sent' as const, label: 'Gửi lúc', value: log.sent_at };
  const time = formatVnDateTime(later.value);
  if (time === EMPTY_VALUE || time === formatVnDateTime(log.created_at)) return null;
  return { kind: later.kind, label: later.label, time };
}
