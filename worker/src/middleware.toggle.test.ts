import { describe, expect, it } from 'vitest';
import { dropStatusWithoutToggleRight, staffHasPermission } from './middleware';

// A Hono context is only read through c.get here
const contextOf = (values: Record<string, unknown>) => ({ get: (key: string) => values[key] }) as any;
const staffWith = (...keys: string[]) =>
  contextOf({
    isSuperAdmin: false,
    staffPermissions: keys.map((key) => ({ module: key.split(':')[0], action: key.split(':')[1] }))
  });

describe('staffHasPermission', () => {
  it('the Super Admin holds everything, other staff only what their roles give', () => {
    expect(staffHasPermission(contextOf({ isSuperAdmin: true }), 'movies', 'delete')).toBe(true);
    expect(staffHasPermission(staffWith('movies:edit'), 'movies', 'edit')).toBe(true);
    expect(staffHasPermission(staffWith('movies:edit'), 'movies', 'delete')).toBe(false);
  });
});

describe('dropStatusWithoutToggleRight', () => {
  const body = { title: 'Phim', is_active: false };

  it('drops is_active from an edit when the staff member cannot turn the item on or off', () => {
    expect(dropStatusWithoutToggleRight(staffWith('movies:edit'), 'movies', body)).toEqual({ title: 'Phim' });
  });

  it('keeps it with the toggle right, for the Super Admin, and leaves other modules alone', () => {
    expect(dropStatusWithoutToggleRight(staffWith('movies:edit', 'movies:toggle_status'), 'movies', body)).toEqual(body);
    expect(dropStatusWithoutToggleRight(contextOf({ isSuperAdmin: true }), 'vouchers', body)).toEqual(body);
    expect(dropStatusWithoutToggleRight(staffWith('tickets:toggle_status'), 'vouchers', body)).toEqual({ title: 'Phim' });
  });
});
