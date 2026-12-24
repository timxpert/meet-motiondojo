import type { ReactNode } from 'react';

/** The pages before you're inside: signing in, and joining by link. Black says where you're going, white is what to do. */
export const Door = ({ title, above, lead, children }: { title: string; above?: ReactNode; lead?: ReactNode; children?: ReactNode }) => (
  <main className="flex min-h-dvh flex-col lg:grid lg:grid-cols-2">
    <header className="flex min-h-[38dvh] flex-col justify-between gap-8 bg-ink px-6 pt-6 pb-8 text-on-dark lg:min-h-dvh lg:p-12">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/mark-white.png" alt="Motion Dojo Meet" className="h-7 w-auto self-start lg:h-9" />
      <div>
        {above}
        <h1 className="max-w-[16ch] text-[clamp(1.9rem,8.5vw,3.5rem)] leading-[1.08] break-words lg:text-[clamp(2.5rem,4vw,4rem)]">{title}</h1>
        {lead && <p className="mt-3 text-base text-on-dark-muted">{lead}</p>}
      </div>
    </header>
    {children && <div className="flex-1 px-6 pt-8 pb-10 lg:grid lg:place-items-center"><div className="mx-auto w-full max-w-sm">{children}</div></div>}
  </main>
);
