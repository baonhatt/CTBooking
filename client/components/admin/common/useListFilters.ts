import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

// The filters, page and page size of one admin list, kept in the address bar (?q=&status=&page=).
//
// - Back, reload and a link sent to a colleague open the same filtered list.
// - Any filter change goes back to page 1.
// - Opened from the menu (no filter in the address), the list takes the filters it had last time from localStorage
//   (only the keys in `remember`: branch, status, type...). The search text and the page are never remembered, so a
//   list never opens on an empty page or an old search.
//
// Every value is a string; '' (or the value in `defaults`) means "no filter" and is left out of the address.

export interface ListFiltersOptions<T extends Record<string, string>> {
  // Name of the list for localStorage, e.g. 'movies'
  key: string;
  // Each filter with its "show everything" value
  defaults: T;
  // Filters brought back when the list is opened without filters in the address
  remember?: Array<keyof T & string>;
  // Rows per page when the address has none (default 10)
  pageSize?: number;
  // Prefix of the address keys, only when one page holds two lists (e.g. 'tf_')
  prefix?: string;
}

export interface ListFilters<T extends Record<string, string>> {
  filters: T;
  setFilter: (name: keyof T & string, value: string) => void;
  setFilters: (values: Partial<T>) => void;
  page: number;
  setPage: (page: number) => void;
  pageSize: number;
  setPageSize: (size: number) => void;
  // How many filters differ from their default (the search text counts)
  activeCount: number;
  isFiltered: boolean;
  // Every filter back to its default, page 1
  clear: () => void;
}

const STORAGE_PREFIX = 'admin_list_filters:';
const PAGE_KEY = 'page';
const SIZE_KEY = 'size';

function read_stored(storage_key: string): Record<string, string> | null {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + storage_key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function write_stored(storage_key: string, values: Record<string, string>) {
  try {
    localStorage.setItem(STORAGE_PREFIX + storage_key, JSON.stringify(values));
  } catch {
    // Private mode or a full storage: the address still holds the filters
  }
}

export function useListFilters<T extends Record<string, string>>(options: ListFiltersOptions<T>): ListFilters<T> {
  const { key: storage_key, defaults, remember = [], pageSize: default_page_size = 10, prefix = '' } = options;
  const [search_params, set_search_params] = useSearchParams();
  const names = Object.keys(defaults) as Array<keyof T & string>;
  const param = (name: string) => prefix + name;

  // Filters to bring back, read once: only when the address carries none of this list's filters
  const [restore] = useState<Record<string, string> | null>(() => {
    const has_any = names.some((name) => search_params.has(param(name))) || search_params.has(param(PAGE_KEY));
    if (has_any) return null;
    const stored = read_stored(storage_key);
    if (!stored) return null;
    const picked: Record<string, string> = {};
    for (const name of remember) {
      if (typeof stored[name] === 'string' && stored[name] !== defaults[name]) picked[name] = stored[name];
    }
    if (typeof stored[SIZE_KEY] === 'string') picked[SIZE_KEY] = stored[SIZE_KEY];
    return Object.keys(picked).length ? picked : null;
  });
  // Until the address changes for the first time, the restored values stand in for it
  const first_params = useRef(search_params);

  // Write the restored filters into the address once, so the address and the screen agree
  useEffect(() => {
    if (!restore) return;
    set_search_params(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [name, value] of Object.entries(restore)) next.set(param(name), value);
        return next;
      },
      { replace: true }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value_of = (name: string, fallback: string) => {
    const from_address = search_params.get(param(name));
    if (from_address !== null) return from_address;
    if (restore && search_params === first_params.current && restore[name] !== undefined) return restore[name];
    return fallback;
  };

  // The same object while the values stay the same, so a screen that loads on [filters] loads once
  const filters_key = names.map((name) => value_of(name, defaults[name])).join('\u0001');
  const filters = useMemo(() => {
    const result = {} as Record<string, string>;
    for (const name of names) result[name] = value_of(name, defaults[name]);
    return result as T;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters_key]);

  const page = Math.max(1, Number(value_of(PAGE_KEY, '1')) || 1);
  const page_size = Math.max(1, Number(value_of(SIZE_KEY, String(default_page_size))) || default_page_size);

  // Remember the chosen filters (and the page size) for the next visit from the menu
  useEffect(() => {
    if (remember.length === 0) return;
    const stored: Record<string, string> = {};
    for (const name of remember) stored[name] = filters[name];
    if (page_size !== default_page_size) stored[SIZE_KEY] = String(page_size);
    write_stored(storage_key, stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, page_size]);

  const update = useCallback(
    (changes: Record<string, string | null>) => {
      set_search_params(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const [name, value] of Object.entries(changes)) {
            const is_default =
              value === null ||
              (name in defaults && value === (defaults as Record<string, string>)[name]) ||
              (name === PAGE_KEY && value === '1') ||
              (name === SIZE_KEY && value === String(default_page_size));
            if (is_default) next.delete(param(name));
            else next.set(param(name), value as string);
          }
          return next;
        },
        { replace: true }
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [set_search_params, prefix, default_page_size]
  );

  const setFilters = useCallback(
    (values: Partial<T>) => {
      const changes: Record<string, string | null> = { [PAGE_KEY]: null };
      for (const [name, value] of Object.entries(values)) changes[name] = value === undefined ? null : String(value);
      update(changes);
    },
    [update]
  );

  const setFilter = useCallback(
    (name: keyof T & string, value: string) => setFilters({ [name]: value } as Partial<T>),
    [setFilters]
  );

  const setPage = useCallback((next_page: number) => update({ [PAGE_KEY]: String(Math.max(1, next_page)) }), [update]);

  const setPageSize = useCallback(
    (size: number) => update({ [SIZE_KEY]: String(size), [PAGE_KEY]: null }),
    [update]
  );

  const clear = useCallback(() => {
    const changes: Record<string, string | null> = { [PAGE_KEY]: null };
    for (const name of names) changes[name] = null;
    update(changes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [update]);

  const activeCount = names.filter((name) => filters[name] !== defaults[name]).length;

  return {
    filters,
    setFilter,
    setFilters,
    page,
    setPage,
    pageSize: page_size,
    setPageSize,
    activeCount,
    isFiltered: activeCount > 0,
    clear
  };
}
