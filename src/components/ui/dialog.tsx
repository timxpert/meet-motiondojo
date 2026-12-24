'use client';
import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Button } from './button';

/** The browser's own dialog: focus is kept inside, and Escape closes it */
export function Dialog({ open, onClose, title, children, className }: { open: boolean; onClose: () => void; title: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (open && !d?.open) d?.showModal();
    if (!open && d?.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-label={title} className={cn('w-[min(480px,calc(100vw-32px))] rounded-panel bg-paper p-0 text-ink', className)}>
      {open && (
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2>{title}</h2>
            <Button variant="ghost" size="icon" className="-mt-2.5 -mr-3" onClick={onClose} aria-label="Close"><X /></Button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function Confirm({ open, onClose, title, body, action, onConfirm, busy }: { open: boolean; onClose: () => void; title: string; body: string; action: string; onConfirm: () => void; busy?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <p className="mb-6 text-muted">{body}</p>
      <div className="flex justify-end gap-2.5">
        <Button variant="outline" onClick={onClose}>Go back</Button>
        <Button variant="danger" onClick={onConfirm} disabled={busy}>{action}</Button>
      </div>
    </Dialog>
  );
}
