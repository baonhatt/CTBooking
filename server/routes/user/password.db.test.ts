import { describe, it, expect, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { changePasswordImpl, forgetPassImpl } from './password';

// Changing the password ends the account's other sessions but keeps the one that made the request, and the forgot-password
// email goes to the stored address with a correct email log, on a real in-memory SQLite database.

const S = schema as any;
const tables: any = { accounts: S.accounts, tokens: S.tokens, email_logs: S.email_logs };
const NOW = new Date().toISOString();

let db: any;
let raw: any;

function tokensLeft(): string[] {
  return raw
    .prepare('SELECT token FROM tokens ORDER BY id')
    .all()
    .map((row: any) => row.token);
}

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['accounts', 'tokens', 'email_logs']));
  const oldHash = bcrypt.hashSync('Old-pass1', 4);
  const otherHash = bcrypt.hashSync('Other-pass1', 4);
  insertRows(raw, 'accounts', [
    { id: 9, user_id: 3, email: 'An.Nguyen@Example.com', password: oldHash, login_type: 'email', is_active: 1, created_at: NOW, updated_at: NOW },
    { id: 10, user_id: 4, email: 'binh@example.com', password: otherHash, login_type: 'email', is_active: 1, created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'tokens', [
    { account_id: 9, type: 'session', token: 'this-device', created_at: NOW },
    { account_id: 9, type: 'session', token: 'phone', created_at: NOW },
    { account_id: 9, type: 'session', token: 'laptop', created_at: NOW },
    { account_id: 9, type: 'reset', token: 'reset-link', created_at: NOW },
    { account_id: 10, type: 'session', token: 'someone-else', created_at: NOW }
  ]);
});

describe('changePasswordImpl sessions', () => {
  it('keeps the current session, ends the other sessions of the account and leaves other accounts alone', async () => {
    const result: any = await changePasswordImpl(db, tables, {
      accountId: 9,
      oldPassword: 'Old-pass1',
      newPassword: 'New-pass1',
      currentSessionToken: 'this-device'
    });

    expect(result.status).toBe(200);
    expect(result.message).toContain('Các thiết bị khác đã được đăng xuất');
    expect(tokensLeft()).toEqual(['this-device', 'reset-link', 'someone-else']);
    const account = raw.prepare('SELECT password FROM accounts WHERE id = 9').get();
    expect(bcrypt.compareSync('New-pass1', account.password)).toBe(true);
  });

  it('ends every session of the account when no current session is given', async () => {
    const result: any = await changePasswordImpl(db, tables, { accountId: 9, oldPassword: 'Old-pass1', newPassword: 'New-pass1' });

    expect(result.status).toBe(200);
    expect(tokensLeft()).toEqual(['reset-link', 'someone-else']);
  });

  it('a wrong current password changes nothing', async () => {
    const result: any = await changePasswordImpl(db, tables, {
      accountId: 9,
      oldPassword: 'Wrong-pass1',
      newPassword: 'New-pass1',
      currentSessionToken: 'this-device'
    });

    expect(result.status).toBe(400);
    expect(tokensLeft()).toEqual(['this-device', 'phone', 'laptop', 'reset-link', 'someone-else']);
  });
});

describe('forgetPassImpl email', () => {
  // Runs the forgot-password request and waits for the queued email task to finish
  async function requestReset(email: string, sendMailFn?: (to: string, subject: string, html: string) => Promise<any>) {
    const pending: Promise<any>[] = [];
    const result: any = await forgetPassImpl(db, tables, email, sendMailFn, (link) => link, {
      waitUntil: (promise) => pending.push(promise)
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.all(pending);
    return result;
  }

  function emailLogs(): any[] {
    return raw.prepare('SELECT recipient, status, user_id, error_message FROM email_logs ORDER BY id').all();
  }

  it('sends to the stored address, not what was typed, and logs the user id', async () => {
    const sent: string[] = [];
    const result = await requestReset('  AN.NGUYEN@example.COM ', async (to) => {
      sent.push(to);
      return { ok: true };
    });

    expect(result.status).toBe(200);
    expect(sent).toEqual(['An.Nguyen@Example.com']);
    expect(emailLogs()).toEqual([{ recipient: 'An.Nguyen@Example.com', status: 'sent', user_id: 3, error_message: null }]);
  });

  it('logs the email as failed when there is no mailer', async () => {
    const result = await requestReset('an.nguyen@example.com');

    expect(result.status).toBe(200);
    const logs = emailLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ status: 'failed', user_id: 3 });
    expect(logs[0].error_message).toBeTruthy();
  });
});
