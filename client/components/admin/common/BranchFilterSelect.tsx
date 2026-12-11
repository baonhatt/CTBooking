import { useCallback, useEffect, useState } from 'react';
import { getAdminBranchOptions } from '@/lib/api';
import { useStaffStore } from '@/store/staffStore';
import { short_branch_name } from '@/components/admin/BranchTag';
import { FilterSelect } from './AdminFilterBar';

// The branch filter of every admin list.
//
// - Super admin: "Tất cả chi nhánh" + every branch.
// - Staff with several branches: "Tất cả chi nhánh của tôi" + their branches (the server already limits the rows
//   to the staff member's branches when no branch_id is sent).
// - Staff with one branch: nothing is shown, there is nothing to choose.
// Names are short ("HCM · Vạn Hạnh Mall"), the full name is in the option's tooltip, the width is fixed.
// Value: the branch id as text, '' = all (of mine).

export interface BranchOption {
  id: number;
  name: string;
  is_active?: boolean;
}

// "HCM | CN Vạn Hạnh Mall" -> "HCM · Vạn Hạnh Mall"
export function branch_option_label(name: string): string {
  const region = name.includes('|') ? name.split('|')[0].trim() : '';
  const place = short_branch_name(name);
  return region ? `${region} · ${place}` : place;
}

// The branches this staff member may filter by, loaded once per screen
export function useBranchOptions() {
  const [branches, set_branches] = useState<BranchOption[]>([]);
  const [loading, set_loading] = useState(true);
  const [failed, set_failed] = useState(false);

  const load = useCallback(async () => {
    set_loading(true);
    set_failed(false);
    try {
      const { items } = await getAdminBranchOptions({ includeInactive: true });
      set_branches((items || []).map((item: any) => ({ id: Number(item.id), name: String(item.name), is_active: item.is_active })));
    } catch {
      set_failed(true);
    } finally {
      set_loading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { branches, loading, failed, reload: load };
}

interface BranchFilterSelectProps {
  value: string;
  onChange: (value: string) => void;
  branches: BranchOption[];
  loading?: boolean;
  failed?: boolean;
  // false when the screen needs one branch (no "Tất cả" choice)
  allowAll?: boolean;
  widthClass?: string;
}

export function BranchFilterSelect({
  value,
  onChange,
  branches,
  loading,
  failed,
  allowAll = true,
  widthClass = 'w-52'
}: BranchFilterSelectProps) {
  const is_super_admin = useStaffStore((state) => Boolean(state.staff?.isSuperAdmin));
  // Known at once from the stored session, so a one-branch staff never sees the control appear and then vanish
  const staff_branch_count = useStaffStore((state) => state.branchIds.length);

  if (loading) {
    if (!is_super_admin && staff_branch_count <= 1) return null;
    return <FilterSelect value="" onChange={() => {}} label="Chi nhánh" options={[{ value: '', label: 'Đang tải chi nhánh…' }]} widthClass={widthClass} disabled />;
  }
  if (failed) {
    return <FilterSelect value="" onChange={() => {}} label="Chi nhánh" options={[{ value: '', label: 'Không tải được chi nhánh' }]} widthClass={widthClass} disabled />;
  }
  // One branch and not a super admin: the list is already that branch
  if (!is_super_admin && branches.length <= 1) return null;

  const options = [
    ...(allowAll ? [{ value: '', label: is_super_admin ? 'Tất cả chi nhánh' : 'Tất cả chi nhánh của tôi' }] : []),
    ...branches.map((branch) => ({
      value: String(branch.id),
      label: branch_option_label(branch.name) + (branch.is_active === false ? ' (ngừng)' : '')
    }))
  ];
  return <FilterSelect value={value} onChange={onChange} label="Chi nhánh" options={options} widthClass={widthClass} neutralValue={allowAll ? '' : value} />;
}
