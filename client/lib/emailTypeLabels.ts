/*
  One table of email type names, shared by "Việc cần xử lý" (failed emails tab) and "Nhật ký email".
  Every email_type the server writes to email_logs (server/lib/mail-queue.ts) has a row here, in the order of the filter list.
*/

export const EMAIL_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'booking_confirmation', label: 'Email vé' },
  { value: 'reset_password', label: 'Đặt lại mật khẩu' },
  { value: 'otp', label: 'Mã OTP khách hàng' },
  { value: 'staff_otp', label: 'Mã OTP nhân viên' },
  { value: 'staff_credentials', label: 'Tài khoản nhân viên mới' },
  { value: 'welcome', label: 'Chào mừng thành viên mới' }
];

const EMAIL_TYPE_LABEL_LOOKUP: Record<string, string> = Object.fromEntries(
  EMAIL_TYPE_OPTIONS.map((option) => [option.value, option.label])
);

/** The name staff read for an email type; an unknown type shows as it is stored */
export const email_type_label = (email_type: string) => EMAIL_TYPE_LABEL_LOOKUP[email_type] || email_type;
