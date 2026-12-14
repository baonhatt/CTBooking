'use client';
import { AlertTriangle } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog';

interface ErrorModalProps {
  open: boolean;
  title: string;
  message: string;
  onOpenChange: (open: boolean) => void;
}

// The site's default dialog look (ui/alert-dialog); only the red icon chip says it is an error. z-[10000] keeps it above
// the header and drawers it can open from; the backdrop gets the same layer so it dims them too.
export function ErrorModal({ open, title, message, onOpenChange }: ErrorModalProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="z-[10000]" overlayClassName="z-[10000]">
        <AlertDialogHeader>
          <div className="mx-auto mb-1 flex h-11 w-11 items-center justify-center rounded-xl border border-red-400/25 bg-red-500/10 text-red-300 sm:mx-0">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction className="px-6">Đóng</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default ErrorModal;
