import type { ReactNode } from 'react';

/** The pages before you're inside: signing in, and joining by link */
export const Door = ({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) => (
  <main className="at-door flex min-h-dvh flex-col items-center px-6 pt-14 pb-10 sm:justify-center sm:bg-soft sm:pt-10">
    <div className="w-full max-w-[400px] sm:max-w-[440px] sm:rounded-panel sm:border sm:border-line sm:bg-paper sm:p-10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/mark.png" alt="Motion Dojo Meet" className="mx-auto h-6 w-auto" />
      <h1 className="mt-7 text-center text-[22px] leading-snug tracking-[-0.015em] break-words">{title}</h1>
      {lead}
      {children && <div className="mt-8">{children}</div>}
    </div>
  </main>
);
