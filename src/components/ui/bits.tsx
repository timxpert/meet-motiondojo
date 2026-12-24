import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const Panel = ({ className, children }: { className?: string; children: ReactNode }) => <section className={cn('rounded-panel bg-soft p-5 sm:p-6', className)}>{children}</section>;

export function Avatar({ name, src, className }: { name: string; src?: string | null; className?: string }) {
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  return src
    // eslint-disable-next-line @next/next/no-img-element -- photos live in Connect's storage
    ? <img src={src} alt="" className={cn('size-10 shrink-0 rounded-full object-cover', className)} />
    : <span aria-hidden className={cn('grid size-10 shrink-0 place-items-center rounded-full bg-line text-sm font-semibold text-ink', className)}>{initials}</span>;
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="py-4">
    <p className="font-semibold">{title}</p>
    {children && <div className="mt-1 text-muted">{children}</div>}
  </div>
);

export const PageHead = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="mb-7 flex flex-wrap items-center justify-between gap-4"><h1>{title}</h1>{children && <div className="flex flex-wrap gap-2.5">{children}</div>}</div>
);
