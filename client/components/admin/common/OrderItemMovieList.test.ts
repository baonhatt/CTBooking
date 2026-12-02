import { describe, it, expect } from 'vitest';
import { moviesSummary } from './OrderItemMovieList';

describe('moviesSummary (the toggle of a package with many movies)', () => {
  it('adds up the lengths and reads them like a film length, not raw minutes', () => {
    const movies = [8.42, 5.34, 19.36].map((duration_min, position) => ({ movie_id: position + 1, title: `Phim ${position + 1}`, duration_min }));
    expect(moviesSummary(movies as any)).toBe('3 phim · 33 phút 7 giây');
  });

  it('whole minutes stay whole', () => {
    const movies = [{ movie_id: 1, title: 'A', duration_min: 20 }, { movie_id: 2, title: 'B', duration_min: '17' }];
    expect(moviesSummary(movies as any)).toBe('2 phim · 37 phút');
  });

  it('only the count when no movie has a length', () => {
    const movies = [{ movie_id: 1, title: 'A', duration_min: null }, { movie_id: 2, title: 'B' }];
    expect(moviesSummary(movies as any)).toBe('2 phim');
  });
});
