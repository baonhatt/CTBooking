import { describe, it, expect } from 'vitest';
import { email_log_later_time } from './emailLogTimes';

describe('email log times', () => {
  it('shows no second time when the email was sent in the same minute it was created', () => {
    expect(email_log_later_time({ status: 'sent', created_at: '2026-12-02T06:53:05.000Z', sent_at: '2026-12-02T06:53:40.000Z' })).toBeNull();
  });

  it('shows the sending time when it is a different minute', () => {
    expect(email_log_later_time({ status: 'sent', created_at: '2026-12-02T06:53:05.000Z', sent_at: '2026-12-02T06:55:00.000Z' })).toEqual({
      kind: 'sent',
      label: 'Gửi lúc',
      time: '02/12/2026 13:55'
    });
  });

  it('shows the failure time (updated_at) of a failed email when it is a different minute', () => {
    expect(
      email_log_later_time({ status: 'failed', created_at: '2026-12-02T06:53:05.000Z', updated_at: '2026-12-02T07:01:00.000Z', sent_at: null })
    ).toEqual({ kind: 'failed', label: 'Gửi lỗi lúc', time: '02/12/2026 14:01' });
  });

  it('shows no second time for a failed email that failed in the same minute', () => {
    expect(email_log_later_time({ status: 'failed', created_at: '2026-12-02T06:53:05.000Z', updated_at: '2026-12-02T06:53:09.000Z' })).toBeNull();
  });

  it('shows no second time for an email still waiting to be sent', () => {
    expect(email_log_later_time({ status: 'pending', created_at: '2026-12-02T06:53:05.000Z', sent_at: null, updated_at: '2026-12-02T06:58:00.000Z' })).toBeNull();
  });
});
