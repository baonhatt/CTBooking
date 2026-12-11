import { describe, expect, it } from 'vitest';
import { fold_search_text, text_matches } from './search-text';

describe('fold_search_text', () => {
  it('drops case and Vietnamese accents, đ becomes d', () => {
    expect(fold_search_text('VÉ XEM PHIM 1 NGƯỜI')).toBe('ve xem phim 1 nguoi');
    expect(fold_search_text('Đà Nẵng')).toBe('da nang');
    expect(fold_search_text('NgƯời')).toBe('nguoi');
  });

  it('trims and collapses spaces; empty values give an empty text', () => {
    expect(fold_search_text('  Hà   Nội  ')).toBe('ha noi');
    expect(fold_search_text(null)).toBe('');
    expect(fold_search_text(undefined)).toBe('');
  });
});

describe('text_matches', () => {
  it('finds the text in any field whatever its case or accents', () => {
    expect(text_matches('nguoi', 'VÉ XEM PHIM 1 NGƯỜI')).toBe(true);
    expect(text_matches('  NGƯỜI ', null, 'vé 1 người')).toBe(true);
    expect(text_matches('6x31', 'Mã 6X310')).toBe(true);
    expect(text_matches('vr', 'VÉ XEM PHIM')).toBe(false);
  });

  it('an empty search matches everything', () => {
    expect(text_matches('   ', 'anything')).toBe(true);
  });
});
