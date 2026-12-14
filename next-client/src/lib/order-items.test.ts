import { describe, expect, it } from 'vitest';
import { type OrderItem, type OrderItemMovie, moviesOfItems, sharedMoviesOfItems } from './order-items';

// ==================== HELPERS ====================

const movie = (movieId: number | null, title: string | null): OrderItemMovie => ({
  movie_id: movieId,
  title,
  duration_min: 5
});

const line = (packageType: 'movie' | 'vr', movies: OrderItemMovie[] = []): OrderItem => ({
  package_type: packageType,
  package_id: 1,
  package_code: null,
  package_name: 'Gói',
  unit_price: 100000,
  quantity: 1,
  voucher_discount_amount: 0,
  line_total: 100000,
  duration_min: null,
  movies
});

const SIX_MOVIES = [1, 2, 3, 4, 5, 6].map((movieId) => movie(movieId, `Phim ${movieId}`));

// ==================== SHARED MOVIES ====================

describe('sharedMoviesOfItems', () => {
  it('gives the movies once when every movie package has the same ones, in any order', () => {
    const items = [line('movie', SIX_MOVIES), line('movie', [...SIX_MOVIES].reverse()), line('vr')];
    expect(sharedMoviesOfItems(items)?.map((each) => each.movie_id)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('is null when two packages differ, so each package keeps its own list', () => {
    const items = [line('movie', SIX_MOVIES), line('movie', SIX_MOVIES.slice(0, 3))];
    expect(sharedMoviesOfItems(items)).toBeNull();
  });

  it('is null with a single movie package (its own list already says it), VR lines not counted', () => {
    expect(sharedMoviesOfItems([line('movie', SIX_MOVIES), line('vr'), line('vr')])).toBeNull();
  });

  it('is null when a package lists no movie (an old migrated line)', () => {
    expect(sharedMoviesOfItems([line('movie', SIX_MOVIES), line('movie', [])])).toBeNull();
    expect(sharedMoviesOfItems([line('movie', []), line('movie', [])])).toBeNull();
  });

  it('compares old movies without an id by title, and leaves out movies without a title', () => {
    const oldMovies = [movie(null, 'Vũ Trụ'), movie(null, 'Đại Dương'), movie(7, null)];
    const items = [line('movie', oldMovies), line('movie', [movie(null, 'Đại Dương'), movie(null, 'Vũ Trụ')])];
    expect(sharedMoviesOfItems(items)?.map((each) => each.title)).toEqual(['Vũ Trụ', 'Đại Dương']);
  });
});

describe('moviesOfItems', () => {
  it('lists every movie of the movie packages once, in order', () => {
    const items = [line('movie', SIX_MOVIES.slice(0, 3)), line('movie', SIX_MOVIES.slice(2, 5))];
    expect(moviesOfItems(items).map((each) => each.movie_id)).toEqual([1, 2, 3, 4, 5]);
  });
});
