'use client';
import { Button } from '@/components/ui/button';
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="mb-6">This page didn’t load</h1><Button onClick={reset}>Try again</Button></div></main>;
}
