import * as React from 'react';
import * as LabelPrimitive from '@radix-ui/react-label';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

/*
 * The label above a field, in the FIELD_LABEL look of src/components/user/ui-kit.ts (slate-200, semibold) but without its
 * margin and display: forms place their labels with their own gap / ml-…, and a forced mb-1.5 block would move them.
 * leading-snug rather than leading-none, so a label that wraps on a phone does not run its lines together.
 */
const labelVariants = cva(
  'text-sm font-semibold leading-snug text-slate-200 peer-disabled:cursor-not-allowed peer-disabled:opacity-70'
);

const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> & VariantProps<typeof labelVariants>
>(({ className, ...props }, ref) => (
  <LabelPrimitive.Root ref={ref} className={cn(labelVariants(), className)} {...props} />
));
Label.displayName = LabelPrimitive.Root.displayName;

export { Label };
