import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/cn';

const box = 'w-full rounded-control border border-[#c4c4c4] bg-paper px-3.5 text-ink placeholder:text-[#737373] disabled:bg-tint';
export const Input = ({ className, ...p }: ComponentProps<'input'>) => <input className={cn(box, 'h-11', className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<'textarea'>) => <textarea className={cn(box, 'min-h-28 py-2.5', className)} {...p} />;
export const Select = ({ className, ...p }: ComponentProps<'select'>) => <select className={cn(box, 'h-11', className)} {...p} />;

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[13px] text-muted">{hint}</span>}
    </label>
  );
}

/** Fields that belong together, as one box with a line between them */
export const Rows = ({ children }: { children: ReactNode }) => <div className="divide-y divide-[#c4c4c4] overflow-hidden rounded-control border border-[#c4c4c4] focus-within:border-ink focus-within:ring-1 focus-within:ring-ink">{children}</div>;
export const Row = ({ label, className, ...p }: { label: string } & ComponentProps<'input'>) => (
  <label className="flex h-15 cursor-text items-center gap-3 px-4">
    <span className="w-22 shrink-0 text-sm text-muted">{label}</span>
    <input className={cn('h-full min-w-0 flex-1 bg-transparent text-base font-medium text-ink outline-none placeholder:font-normal placeholder:text-[#737373]', className)} {...p} />
  </label>
);

/** On or off, with its meaning beside it */
export function Switch({ label, hint, checked, onChange, disabled, dark }: { label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; dark?: boolean }) {
  return (
    <label className={cn('flex min-h-11 cursor-pointer items-center justify-between gap-4 py-1.5', disabled && 'cursor-not-allowed opacity-60')}>
      <span>
        <span className="block text-[15px] font-medium">{label}</span>
        {hint && <span className={cn('block text-[13px]', dark ? 'text-on-dark-muted' : 'text-muted')}>{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className={cn('relative h-6.5 w-11 shrink-0 rounded-full transition-colors after:absolute after:top-0.75 after:left-0.75 after:size-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-ink peer-checked:after:translate-x-4.5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink', dark ? 'bg-stage-line peer-checked:bg-white peer-checked:after:bg-ink peer-focus-visible:outline-white' : 'bg-[#8a8a8a]')} />
    </label>
  );
}

export const Problem = ({ children, className }: { children: ReactNode; className?: string }) => (children ? <p role="alert" className={cn('rounded-control bg-danger-tint px-3.5 py-2.5 text-sm font-medium text-[#8f1537]', className)}>{children}</p> : null);
