import type { ReactNode } from 'react';
/** The pages before you're inside: signing in, and joining by link */
export const Door = ({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) => (
  <main className="grid min-h-dvh lg:grid-cols-2">
    <div className="on-dark flex flex-col justify-between gap-8 bg-ink p-6 text-on-dark sm:p-10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <p className="flex items-center gap-3 font-display text-lg font-semibold"><img src="/icon-192.png" alt="" className="size-10 rounded-xl" />Motion Dojo Meet</p>
      <p className="font-display text-[clamp(2rem,6vw,4.5rem)] leading-[1.02] font-semibold">Learn together.<br />Create better.</p>
      <p className="hidden max-w-sm text-on-dark-muted lg:block">Live classes for Black Belt in Motion Design.</p>
    </div>
    <div className="grid place-items-center px-6 py-10"><div className="w-full max-w-sm"><h1 className="mb-2">{title}</h1>{lead && <div className="mb-6 text-muted">{lead}</div>}{children}</div></div>
  </main>
);
