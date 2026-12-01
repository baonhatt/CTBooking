import { request } from './http';

export async function confirmBookingApi(body: {
  user_id: number;
  payment_id: number;
  payment_status: string;
  transaction_id?: string;
  paid_at?: string;
  /** The waiting money rows (payments) the staff member accepts; [] = none */
  payment_ids?: number[];
  /** Why the staff member confirms by hand (required, 3 to 300 characters) */
  note: string;
}) {
  return request<{ message: string; voucher_slot_unavailable?: boolean }>('/api/admin/confirm-booking', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export async function resendBookingEmailApi(bookingId: number) {
  return request<{ message: string }>('/api/admin/bookings-resend-email', {
    method: 'POST',
    body: JSON.stringify({ booking_id: bookingId })
  });
}

export async function getBookingByCodeApi(code: string) {
  return request<{
    id: number;
    booking_code: string;
    payment_status: string;
    user_id: number;
    name: string;
    phone: string;
    email: string;
    ticket_count: number;
    total_price: number;
    created_at: string;
    paid_at: string | null;
    expiry_date: string | null;
    checked_in_at: string | null;
    payment_method: string | null;
    is_used: boolean;
    valid: boolean;
    can_use: boolean;
    expired: boolean;
    transaction_id?: string | null;
    email_status?: { state: 'sent' | 'failed' | 'pending' | 'none'; at: string | null };
  }>(`/api/admin/bookings-code/${code}`);
}

export async function useTicketApi(code: string, allowExpired: boolean = false) {
  return request<{
    status: string;
    message: string;
    booking: { id: number; is_used: boolean; checked_in_at?: string | null; checked_in_by_staff_name?: string | null };
  }>(`/api/admin/bookings-use`, {
    method: 'POST',
    body: JSON.stringify({ code, allow_expired: allowExpired })
  });
}

export async function checkSepayTransactionApi(code: string, amount: number) {
  return request<{
    success: boolean;
    message: string;
    transaction?: any;
  }>(`/api/admin/sepay/check?code=${encodeURIComponent(code)}&amount=${amount}`, {
    method: 'GET'
  });
}
