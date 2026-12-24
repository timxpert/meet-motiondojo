import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
export default function NotFound() {
  return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="mb-3">We couldn’t find that</h1><p className="mb-6 max-w-md text-muted">It was removed or isn’t open to your account. Ask your instructor if you need access.</p><Link href="/dashboard" className={buttonVariants()}>Go to dashboard</Link></div></main>;
}
