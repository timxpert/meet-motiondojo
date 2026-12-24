import { Recorder } from '@/components/room/recorder';
import { query, type Search } from '@/server/page';

export const metadata = { referrer: 'no-referrer' as const };
export default async function RecorderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  return <Recorder classId={(await params).id} sealed={(await query(searchParams)).get('key') ?? ''} />;
}
