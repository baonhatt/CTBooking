import { request } from './http';

export type ShowtimeItem = {
  id: number;
  branch_id: number;
  movie_id: number;
  start_time: string;
  end_time: string;
  created_at?: string;
  updated_at?: string;
  movie_title?: string | null;
  movie_duration_min?: number;
  movie_cover_image?: string | null;
  movie_deleted?: boolean;
  /** The movie is turned off: customers do not see it, so the slot shows nothing on the site */
  movie_inactive?: boolean;
};

/** Every branch's schedule in one request (only the staff member's branches); rows carry branch_id */
export async function getAllBranchShowtimesAdmin() {
  return request<{ items: ShowtimeItem[] }>('/api/admin/showtimes?branch_id=all');
}

export async function getShowtimesAdmin(branchId: number) {
  return request<{ items: ShowtimeItem[] }>(`/api/admin/showtimes?branch_id=${branchId}`);
}

export async function createShowtimeApi(body: {
  branch_id: number;
  movie_id: number;
  start_time: string;
  end_time: string;
}) {
  return request<{ status: string; item?: ShowtimeItem; message?: string }>('/api/admin/showtimes', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export async function updateShowtimeApi(
  id: number,
  body: { movie_id?: number; start_time?: string; end_time?: string }
) {
  return request<{ status: string; item?: ShowtimeItem; message?: string }>(`/api/admin/showtimes/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body)
  });
}

export async function deleteShowtimeApi(id: number) {
  return request<{ status: string; message?: string }>(`/api/admin/showtimes/${id}`, {
    method: 'DELETE'
  });
}

export async function copyShowtimesApi(body: { from_branch_id: number; to_branch_id: number }) {
  return request<{ status: string; copied?: number; skipped?: number; replaced?: number; message?: string }>('/api/admin/showtimes/copy', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

/** Replaces the branch's whole schedule with these slots (the Excel import); nothing changes when one slot is wrong */
export async function replaceShowtimesApi(body: {
  branch_id: number;
  slots: Array<{ row_no: number; movie_id: number; start_time: string; end_time: string }>;
}) {
  return request<{ status: string; imported?: number; replaced?: number; message?: string }>('/api/admin/showtimes/replace', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}
