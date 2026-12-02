import { describe, it, expect } from 'vitest';
import { roleDisplayName } from './roleConstants';

describe('roleDisplayName', () => {
  it('shows the Vietnamese name of the three default roles and keeps a role made by hand as named', () => {
    expect(roleDisplayName('staff')).toBe('Nhân viên rạp');
    expect(roleDisplayName('manager')).toBe('Quản lý rạp');
    expect(roleDisplayName('admin')).toBe('Quản trị chi nhánh');
    expect(roleDisplayName('Thu ngân ca tối')).toBe('Thu ngân ca tối');
    expect(roleDisplayName(undefined)).toBe('');
  });
});
