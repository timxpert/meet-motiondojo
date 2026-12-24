import Link from 'next/link';
import { cn } from '@/lib/cn';
export const Tabs = ({ items }: { items: [href: string, label: string, on: boolean][] }) => (
  <nav aria-label="Views" className="mb-6 flex gap-6 overflow-x-auto border-b border-line">{items.map(([href, label, on]) => <Link key={href} href={href} aria-current={on ? 'page' : undefined} className={cn('-mb-px flex h-11 items-center border-b-2 border-transparent font-semibold whitespace-nowrap text-muted hover:text-ink', on && 'border-ink text-ink')}>{label}</Link>)}</nav>
);
export const adminTabs = (on: string): [string, string, boolean][] => ([['/admin', 'Overview'], ['/admin/users', 'Users'], ['/admin/classes', 'Classes'], ['/admin/recordings', 'Recordings'], ['/admin/analytics', 'Analytics']] as const).map(([h, l]) => [h, l, h === on]);
