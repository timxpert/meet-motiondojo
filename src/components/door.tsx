import type { ReactNode } from 'react';
/** The pages before you're inside: signing in, and joining by link */
export const Door = ({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) => (
  <main className="grid min-h-dvh place-items-center px-6 py-10">
    <div className="w-full max-w-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon-192.png" alt="Motion Dojo Meet" className="mb-8 size-12 rounded-xl" />
      <h1>{title}</h1>
      {lead && <p className="mt-1 text-muted">{lead}</p>}
      <div className="mt-6">{children}</div>
    </div>
  </main>
);
