import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
export default function NotFound() {
  return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="mb-6">Page not found</h1><Link href="/dashboard" className={buttonVariants()}>Dashboard</Link></div></main>;
}
