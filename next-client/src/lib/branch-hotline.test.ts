import { describe, it, expect } from 'vitest';
import { DEFAULT_HOTLINE, branchHotline, readBranchHotline, telHref } from './branch-hotline';

// C17: every place a customer sees a hotline uses the selected branch's: its "Hotline hỗ trợ" first, else its phone,
// else the site-wide number.

describe('branch hotline', () => {
  it('the settings hotline first, then the branch phone', () => {
    expect(readBranchHotline('028 1111 2222', JSON.stringify({ hotline: '0909 123 456' }))).toBe('0909 123 456');
    expect(readBranchHotline('028 1111 2222', { hotline: '' })).toBe('028 1111 2222');
    expect(readBranchHotline('028 1111 2222', '{broken')).toBe('028 1111 2222');
    expect(readBranchHotline(null, null)).toBe('');
  });

  it('a branch with no number of its own (or no branch) gets the site-wide hotline', () => {
    expect(branchHotline({ phone: '', settings: '{}' })).toBe(DEFAULT_HOTLINE);
    expect(branchHotline(null)).toBe(DEFAULT_HOTLINE);
    expect(branchHotline({ phone: '0909 000 111', settings: null })).toBe('0909 000 111');
  });

  it('a tel: link keeps digits and a leading +', () => {
    expect(telHref('036 643 1179')).toBe('tel:0366431179');
    expect(telHref('+84 (28) 1111.2222')).toBe('tel:+842811112222');
  });
});
