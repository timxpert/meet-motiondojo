import type { Metadata } from 'next';
import { Door } from '@/components/door';
import { LoginForm } from '@/components/login-form';
import { safeNext } from '@/lib/next-path';
import { query, type Search } from '@/server/page';

export const metadata: Metadata = { title: 'Sign in' };
export default async function Login({ searchParams }: { searchParams: Search }) {
  const { get } = await query(searchParams);
  return <Door title="Sign in" lead="Use your Motion Dojo account."><LoginForm next={safeNext(get('next'))} notice={get('no') === 'access' ? 'This account doesn’t have access to Meet. Sign in with the email you enrolled with.' : ''} /></Door>;
}
