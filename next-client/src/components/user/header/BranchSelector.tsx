'use client';

import { Check, ChevronDown, MapPin } from 'lucide-react';
import { cn } from '@/lib/utils';
import { HEADER_PILL } from '@/components/user/header/AccountAvatar';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu';

interface BranchSelectorProps {
  branches: Array<{ id: number; name: string }>;
  selectedBranch: { id: number; name: string };
  // True while the customer is booking: the branch cannot change then
  disabled: boolean;
  onChange: (branchId: number) => void;
}

// "HCM | CN Vạn Hạnh Mall" -> "Vạn Hạnh Mall": the chip has little room, the city and "CN" add nothing there.
// The full name stays in the chip's tooltip and in the list.
export function shortBranchName(name: string): string {
  const afterCity = name.includes('|') ? name.split('|').slice(1).join('|') : name;
  return afterCity.replace(/^\s*CN\s+/i, '').trim() || name;
}

// The "chip" in the header that shows the current branch and lets the customer pick another one
export default function BranchSelector({ branches, selectedBranch, disabled, onChange }: BranchSelectorProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        title={selectedBranch.name}
        aria-label={`Chi nhánh: ${selectedBranch.name}`}
        className={cn(
          HEADER_PILL,
          // min-w-0: the header lets this pill (and only this one) give up width, so a long name is cut short
          // instead of pushing the cart, account and menu buttons past the edge
          'group h-8 min-w-0 gap-1 px-2.5 outline-none sm:h-10 sm:gap-2 sm:px-3.5',
          disabled ? 'cursor-not-allowed opacity-60 active:scale-100' : 'cursor-pointer'
        )}
      >
        <MapPin className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
        {/* One line, cut with "..." (the full name is in the tooltip, the aria label and the list): two lines made the
            56px phone header taller. Narrower from 640 to 767px, where the cart and login pills already show their
            words. Below 360px only the pin and the arrow: with the name the header did not fit */}
        <span className="hidden min-w-0 max-w-[118px] truncate text-left text-[11px] leading-tight min-[360px]:block sm:max-w-[120px] sm:text-xs md:max-w-[180px] lg:text-[13px]">
          {shortBranchName(selectedBranch.name)}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-hover:text-white group-data-[state=open]:rotate-180" />
      </DropdownMenuTrigger>
      {/* The same navy panel as the account menu: a small heading, then one 44px row per branch */}
      <DropdownMenuContent
        side="bottom"
        align="end"
        sideOffset={8}
        className="z-[100] min-w-[260px] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/10 bg-cs-card-end p-1.5 text-white shadow-[0_20px_50px_rgba(0,0,0,0.55)]"
      >
        <div className="mb-1 flex items-center justify-between border-b border-white/[0.06] px-3 pb-2.5 pt-2 text-xs font-bold uppercase tracking-[0.12em] text-cyan-300">
          <span>Chọn Chi Nhánh</span>
          <MapPin className="h-3.5 w-3.5 text-cyan-300/70" />
        </div>
        <div className="space-y-0.5">
          {branches.map((branch) => {
            const isSelected = branch.id === selectedBranch.id;
            return (
              <DropdownMenuItem
                key={branch.id}
                onClick={() => onChange(branch.id)}
                className={cn(
                  'flex min-h-[44px] cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-[13px] font-semibold outline-none transition-colors duration-150',
                  isSelected
                    ? 'border-cyan-300/30 bg-cyan-300/10 text-cyan-200 focus:bg-cyan-300/15 focus:text-cyan-100'
                    : 'border-transparent text-slate-200 focus:bg-white/[0.06] focus:text-white'
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <MapPin className={cn('h-3.5 w-3.5 shrink-0', isSelected ? 'text-cyan-300' : 'text-slate-400')} />
                  <span className="whitespace-normal leading-snug">{branch.name}</span>
                </div>
                {isSelected && <Check className="ml-2 h-4 w-4 shrink-0 text-cyan-300" />}
              </DropdownMenuItem>
            );
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
