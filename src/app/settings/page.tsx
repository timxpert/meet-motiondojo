import { SettingsForm, type Settings } from '@/components/admin';
import { Shell } from '@/components/shell';
import { Avatar, PageHead, Panel } from '@/components/ui/bits';
import { buttonVariants } from '@/components/ui/button';
import { load } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Settings' };
export default async function SettingsPage() {
  const me = await member('/settings');
  const s = me.role === 'admin' ? await load<Settings>('meet_settings_get', { actor: me.id }) : null;
  const connect = process.env.CONNECT_URL || 'https://connect.joinmotiondojo.com';
  return (
    <Shell me={me}>
      <div className="mx-auto max-w-3xl">
        <PageHead title="Settings" />
        <Panel className="mb-5">
          <div className="mb-4 flex items-center gap-4"><Avatar name={me.name} src={me.avatar} className="size-14" /><div><p className="font-semibold">{me.name}</p><p className="text-muted capitalize">{me.role}{me.phase ? `, phase ${me.phase}` : ''}</p></div></div>
          <p className="mb-4 max-w-[62ch] text-muted">Your name, photo and phone notifications come from Motion Dojo Connect. Change them there. Turn on notifications in Connect to get class alerts on your phone.</p>
          <a href={connect} className={buttonVariants({ variant: 'outline' })}>Open Connect</a>
        </Panel>
        {s && <SettingsForm initial={s} />}
      </div>
    </Shell>
  );
}
