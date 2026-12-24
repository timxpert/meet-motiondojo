/* The Motion Dojo Meet Android app (see android/) opens this site and adds
   what a browser can't do. It only offers this to Meet's own address. */

type Bridge = { postMessage(text: string): void; onmessage: ((e: { data: string }) => void) | null };
const bridge = () => (typeof window === 'undefined' ? undefined : (window as unknown as { MeetApp?: Bridge }).MeetApp);
const send = (m: object) => bridge()?.postMessage(JSON.stringify(m));

export const inPhoneApp = () => Boolean(bridge());

/** Asks Android for the screen, then shows it in the class. False if they said no. */
export function sharePhoneScreen(pass: { token: string; name: string }): Promise<boolean> {
  const b = bridge()!;
  return new Promise((done, fail) => {
    b.onmessage = (e) => {
      const m = JSON.parse(e.data) as { type: 'sharing' | 'cancelled' | 'failed'; why?: string };
      if (m.type === 'failed') return fail(new Error(m.why));
      done(m.type === 'sharing');
    };
    send({ type: 'share', ...pass });
  });
}
export const stopPhoneScreen = () => send({ type: 'stop' });
/** Android's share menu, which web pages inside an app don't have */
export const sendLink = (title: string, url: string) => send({ type: 'send', text: `${title}\n${url}` });
