import { describe, expect, it } from 'vitest';
import { displayName } from './ui-kit';

describe('displayName', () => {
  it('turns an all-capitals name into title case, keeping short codes', () => {
    expect(displayName('VR DRAGON RIDER (ƯU ĐÃI COMBO 2 NGƯỜI)')).toBe('VR Dragon Rider (Ưu Đãi Combo 2 Người)');
    expect(displayName('VÉ XEM PHIM NHÓM 2 NGƯỜI')).toBe('Vé Xem Phim Nhóm 2 Người');
    expect(displayName('VR 360 FLYER (1 NGƯỜI CHƠI)')).toBe('VR 360 Flyer (1 Người Chơi)');
    expect(displayName('PHIM 8K 9D')).toBe('Phim 8K 9D');
  });

  it('leaves a name the admin typed in mixed case as it is', () => {
    expect(displayName('Khủng Long phiêu lưu')).toBe('Khủng Long phiêu lưu');
    expect(displayName('  ')).toBe('');
  });
});
