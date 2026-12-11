import { describe, it, expect } from 'vitest';
import {
  auto_tick_message,
  branch_change,
  movie_ids_after_branch_change,
  type ScopedMovie
} from './package-movie-autotick';

// Movie package form: ticking a branch ticks its movies, unticking it unticks the movies no ticked branch shows

const everywhere: ScopedMovie = { id: 1, title: 'Mọi nơi', all_branches: true, branch_ids: [] };
const only_a: ScopedMovie = { id: 2, title: 'Chỉ A', all_branches: false, branch_ids: [10] };
const a_and_b: ScopedMovie = { id: 3, title: 'A và B', all_branches: false, branch_ids: [10, 20] };
const only_b: ScopedMovie = { id: 4, title: 'Chỉ B', all_branches: false, branch_ids: [20] };

// What the server lists per branch (active movies shown there)
const movies_by_branch = new Map<number, ScopedMovie[]>([
  [10, [everywhere, only_a, a_and_b]],
  [20, [everywhere, a_and_b, only_b]]
]);

function after(movie_ids: number[], before: number[], ticked: number[]) {
  return movie_ids_after_branch_change({ movie_ids, ticked_branch_ids: ticked, change: branch_change(before, ticked), movies_by_branch });
}

describe('branch_change', () => {
  it('names the branches ticked and unticked', () => {
    expect(branch_change([10], [20])).toEqual({ added: [20], removed: [10] });
    expect(branch_change([], [10, 20])).toEqual({ added: [10, 20], removed: [] });
  });
});

describe('movie_ids_after_branch_change', () => {
  it('ticking a branch adds every movie shown there and keeps the chosen ones', () => {
    const result = after([99], [], [10]);
    expect(result.movie_ids).toEqual([99, 1, 2, 3]);
    expect(result.added).toEqual([1, 2, 3]);
    expect(result.removed).toEqual([]);
  });

  it('ticking a second branch adds only the movies not chosen yet', () => {
    const result = after([1, 2, 3], [10], [10, 20]);
    expect(result.added).toEqual([4]);
    expect(result.movie_ids).toEqual([1, 2, 3, 4]);
  });

  it('"Chọn tất cả" adds the movies of every branch once', () => {
    expect(after([], [], [10, 20]).movie_ids).toEqual([1, 2, 3, 4]);
  });

  it('unticking a branch removes only the movies no ticked branch shows', () => {
    const result = after([1, 2, 3, 4], [10, 20], [20]);
    expect(result.removed).toEqual([2]);
    expect(result.movie_ids).toEqual([1, 3, 4]);
  });

  it('unticking the last branch removes the movies of that branch, movies of every branch too', () => {
    const result = after([1, 2, 3, 99], [10], []);
    expect(result.removed).toEqual([1, 2, 3]);
    expect(result.movie_ids).toEqual([99]);
  });

  it('never touches chosen movies the unticked branch does not show', () => {
    expect(after([4, 99], [10, 20], [20]).movie_ids).toEqual([4, 99]);
  });

  it('only unticks movies that were chosen', () => {
    expect(after([3], [10, 20], [20]).removed).toEqual([]);
  });

  it('a branch with no fetched movies changes nothing', () => {
    expect(after([5], [], [30])).toEqual({ movie_ids: [5], added: [], removed: [] });
  });
});

describe('auto_tick_message', () => {
  const name = (id: number) => (id === 10 ? 'CN Vạn Hạnh Mall' : `CN ${id}`);

  it('names the branch when one changed and counts them otherwise', () => {
    expect(auto_tick_message(after([], [], [10]), branch_change([], [10]), name)).toBe('Đã chọn thêm 3 phim của CN Vạn Hạnh Mall');
    expect(auto_tick_message(after([], [], [10, 20]), branch_change([], [10, 20]), name)).toBe('Đã chọn thêm 4 phim của 2 chi nhánh');
    expect(auto_tick_message(after([1, 2, 3, 4], [10, 20], [20]), branch_change([10, 20], [20]), name)).toBe(
      'Đã bỏ 1 phim chỉ chiếu ở CN Vạn Hạnh Mall'
    );
    expect(auto_tick_message(after([1, 2, 3, 4], [10, 20], []), branch_change([10, 20], []), name)).toBe(
      'Đã bỏ 4 phim chỉ chiếu ở 2 chi nhánh vừa bỏ'
    );
  });

  it('says nothing when no movie changed', () => {
    expect(auto_tick_message(after([1, 2, 3], [], [10]), branch_change([], [10]), name)).toBe('');
  });
});
