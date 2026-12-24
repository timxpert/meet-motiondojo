'use client';
import { Bell, CalendarDays, ChartNoAxesColumn, CirclePlay, House, LogOut, Menu, Settings, ShieldCheck, UserCheck, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { api } from '@/lib/request';
import { Avatar } from './ui/bits';
import { Button } from './ui/button';
import { When } from './when';

export type ShellMe = { name: string; avatar: string | null; role: 'admin' | 'instructor' | 'student'; unread: number };
type Note = { id: number; title: string; body: string; url: string; read: boolean; at: string };

const LINKS = [
  { href: '/dashboard', label: 'Dashboard', icon: House },
  { href: '/classes', label: 'Classes', icon: CalendarDays },
  { href: '/attendance', label: 'Attendance', icon: UserCheck },
] as const;
const ADMIN = [
  { href: '/recordings', label: 'Recordings', icon: CirclePlay },
  { href: '/admin', label: 'Admin', icon: ShieldCheck },
  { href: '/admin/analytics', label: 'Analytics', icon: ChartNoAxesColumn },
] as const;

function Notifications({ unread }: { unread: number }) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(unread);
  const [list, setList] = useState<Note[] | null>(null);
  const [more, setMore] = useState(true);
  const load = async (before?: number) => {
    const got = await api<Note[]>(`notifications${before ? `?before=${before}` : ''}`).catch(() => []);
    setList((l) => [...(before ? (l ?? []) : []), ...got]);
    setMore(got.length === 20);
  };
  const toggle = () => {
    setOpen(!open);
    if (open) return;
    void load();
    if (count) void api('notifications', 'POST').then(() => setCount(0), () => {});
  };
  return (
    <div className="relative">
      <Button variant="ghost" size="icon" onClick={toggle} aria-expanded={open} aria-label={count ? `Notifications, ${count} new` : 'Notifications'}><Bell />{count > 0 && <span className="absolute top-1 right-1 min-w-4.5 rounded-full bg-ink px-1 text-center text-[11px] leading-4.5 text-white">{count > 9 ? '9+' : count}</span>}</Button>
      {open && (
        <div className="fixed inset-x-3 top-16 z-40 max-h-[70dvh] overflow-y-auto rounded-panel bg-paper p-2 shadow-[0_24px_60px_-34px_rgb(0_0_0/0.35)] sm:absolute sm:inset-x-auto sm:top-12 sm:right-0 sm:w-96">
          {list === null ? <p className="p-4 text-muted">Loading…</p> : !list.length ? <p className="p-4 text-muted">Nothing yet. New classes and changes show up here.</p> : (
            <ul>{list.map((n) => <li key={n.id}><Link href={n.url} onClick={() => setOpen(false)} className="block rounded-control p-3 hover:bg-tint"><span className={cn('block', !n.read && 'font-semibold')}>{n.title}</span><span className="block text-sm text-muted">{n.body}</span><span className="block text-[13px] text-muted"><When iso={n.at} as="short" /></span></Link></li>)}</ul>
          )}
          {list && list.length > 0 && more && <Button variant="ghost" className="w-full" onClick={() => load(list.at(-1)!.id)}>Show older</Button>}
        </div>
      )}
    </div>
  );
}

export function Shell({ me, children }: { me: ShellMe; children: ReactNode }) {
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [path]);
  const links = [...LINKS, ...(me.role === 'admin' ? ADMIN : []), { href: '/settings', label: 'Settings', icon: Settings }];
  const current = links.filter((l) => path === l.href || path.startsWith(l.href + '/')).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const signOut = async () => {
    await api('auth/session', 'DELETE', {}).catch(() => {});
    location.href = '/login';
  };
  const nav = (
    <ul className="space-y-1">
      {links.map(({ href, label, icon: Icon }) => (
        <li key={href}><Link href={href} aria-current={current === href ? 'page' : undefined} className={cn('flex h-11 items-center gap-3 rounded-control px-3 font-medium hover:bg-tint', current === href && 'bg-ink text-white hover:bg-ink')}><Icon className="size-5" />{label}</Link></li>
      ))}
    </ul>
  );
  const brand = (
    // eslint-disable-next-line @next/next/no-img-element
    <Link href="/dashboard" className="flex items-center gap-2.5 font-display text-[1.05rem] leading-tight font-semibold"><img src="/icon-192.png" alt="" className="size-9 rounded-[10px]" />Motion Dojo Meet</Link>
  );
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <a href="#main" className="sr-only z-50 rounded-control bg-ink px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line p-5 lg:flex">
        <div className="mb-8">{brand}</div>
        <nav aria-label="Main" className="flex-1">{nav}</nav>
        <div className="flex items-center gap-2.5"><Avatar name={me.name} src={me.avatar} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{me.name}</span><span className="block text-[13px] text-muted capitalize">{me.role}</span></span><Button variant="ghost" size="icon" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut /></Button></div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-line bg-ground px-4 lg:justify-end lg:border-0 lg:px-10">
          <div className="lg:hidden">{brand}</div>
          <div className="flex"><Notifications unread={me.unread} /><Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label="Menu">{menu ? <X /> : <Menu />}</Button></div>
        </header>
        {menu && <nav aria-label="Main" className="fixed inset-x-0 top-16 bottom-0 z-30 overflow-y-auto bg-ground p-4 lg:hidden">{nav}<Button variant="outline" className="mt-6 w-full" onClick={signOut}><LogOut />Sign out</Button></nav>}
        <main id="main" className="mx-auto max-w-[1080px] px-4 pt-6 pb-20 sm:px-6 lg:px-10 lg:pt-2">{children}</main>
      </div>
    </div>
  );
}
