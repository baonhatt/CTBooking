import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface Staff {
  id: number;
  email: string;
  fullname: string;
  phone?: string;
  isSuperAdmin: boolean;
  forcePasswordChange: boolean;
  lastLoginAt?: string;
}

interface StaffState {
  staff: Staff | null;
  permissions: Array<{ module: string; action: string }>;
  branchIds: number[];
  // No token here: the session is the HttpOnly staff_session cookie, which page scripts cannot read.
  // This store only remembers who is signed in (for the screens) and when the session ends.
  sessionExpiresAt: string | null;
  isAuthenticated: boolean;
  setStaff: (
    staff: Staff,
    permissions: Array<{ module: string; action: string }>,
    branchIds: number[],
    expiresAt?: string | null
  ) => void;
  setSessionExpiresAt: (expiresAt: string | null) => void;
  /** Name / email / phone read fresh from the server (the top bar shows the name) */
  updateStaffProfile: (profile: { fullname?: string; email?: string; phone?: string | null }) => void;
  clearStaff: () => void;
  hasPermission: (module: string, action: string) => boolean;
}

export const useStaffStore = create<StaffState>()(
  persist(
    (set, get) => ({
      staff: null,
      permissions: [],
      branchIds: [],
      sessionExpiresAt: null,
      isAuthenticated: false,
      setStaff: (staff, permissions, branchIds, expiresAt) => {
        // If expiresAt not provided, default to now + 24 hours
        const defaultExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        set({
          staff,
          permissions,
          branchIds,
          sessionExpiresAt: expiresAt || defaultExpiry,
          isAuthenticated: true
        });
      },
      setSessionExpiresAt: (expiresAt) => set({ sessionExpiresAt: expiresAt }),
      updateStaffProfile: (profile) => {
        const staff = get().staff;
        if (!staff) return;
        const next = {
          ...staff,
          fullname: profile.fullname ?? staff.fullname,
          email: profile.email ?? staff.email,
          phone: profile.phone ?? undefined
        };
        if (next.fullname === staff.fullname && next.email === staff.email && next.phone === staff.phone) return;
        set({ staff: next });
      },
      clearStaff: () =>
        set({
          staff: null,
          permissions: [],
          branchIds: [],
          sessionExpiresAt: null,
          isAuthenticated: false
        }),
      hasPermission: (module, action) => {
        const { staff, permissions } = get();
        if (!staff) return false;
        if (staff.isSuperAdmin) return true;
        return permissions.some((p) => p.module === module && p.action === action);
      }
    }),
    {
      name: 'staff-storage'
    }
  )
);
