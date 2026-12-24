import { HMSNotificationTypes, HMSReactiveStore, HMSRoomState, selectConnectionQualityByPeerID, selectLocalPeer, selectLocalPeerRole, selectPeers, selectRecordingState, selectRoomState, selectSpeakers, selectTracksMap } from '@100mslive/hms-video-store';
import { onePerPerson } from './people';
import { soundWatch } from './sound';
import { cameraSizes } from './uplink';
import type { LiveRoom, Peer, RoomMessage, RoomState } from './types';

const idle: RoomState = { status: 'idle', peers: [], can: { mic: false, cam: false, screen: false }, recording: false, soundBlocked: false };

export function createRoom(): LiveRoom {
  const hms = new HMSReactiveStore();
  const store = hms.getStore();
  const actions = hms.getActions();
  const listeners = new Set<() => void>();
  let message: (m: RoomMessage) => void = () => {};
  let problem: (t: string) => void = () => {};
  let trouble: (what: 'microphone' | 'connection') => void = () => {};
  let ending: 'ended' | 'removed' | 'elsewhere' | 'lost' | null = null;
  let joined = false;
  let leaving = false;
  let soundBlocked = false;
  let state = idle;
  let last = '';

  const read = (): RoomState => {
    const phase = store.getState(selectRoomState);
    const tracks = store.getState(selectTracksMap);
    const speakers = store.getState(selectSpeakers);
    const allowed = store.getState(selectLocalPeerRole)?.publishParams?.allowed ?? [];
    const rec = store.getState(selectRecordingState);
    const on = (id?: string) => Boolean(id && tracks[id]?.enabled);
    const peers = onePerPerson(store.getState(selectPeers).map((p): Peer => ({
      id: p.id,
      person: p.customerUserId ?? '',
      since: p.joinedAt ? +new Date(p.joinedAt) : 0,
      name: p.name,
      host: p.roleName === 'host',
      me: p.isLocal,
      mic: on(p.audioTrack),
      cam: on(p.videoTrack) ? p.videoTrack! : null,
      screen: p.auxiliaryTracks.find((t) => tracks[t]?.type === 'video' && tracks[t]?.source === 'screen') ?? null,
      hand: p.isHandRaised,
      speaking: Object.values(speakers).some((s) => s.peerID === p.id && s.audioLevel > 5),
    })).filter((p) => p.person !== 'recorder'));
    const status: RoomState['status'] = ending
      ?? (phase === HMSRoomState.Connected ? 'in'
        : phase === HMSRoomState.Reconnecting ? 'reconnecting'
        : phase === HMSRoomState.Connecting ? 'connecting'
        : joined && !leaving ? 'lost' : 'idle');
    return {
      status, peers, soundBlocked,
      can: { mic: allowed.includes('audio'), cam: allowed.includes('video'), screen: allowed.includes('screen') },
      recording: Boolean(rec?.browser?.running),
    };
  };
  // Sound levels change many times a second. Screens hear about it at most 5 times a second, and only when something differs.
  let timer: ReturnType<typeof setTimeout> | null = null;
  const refresh = () => {
    timer = null;
    const next = read();
    const key = JSON.stringify(next);
    if (key === last) return;
    last = key;
    state = next;
    listeners.forEach((f) => f());
  };
  const changed = () => {
    timer ??= setTimeout(refresh, 200);
  };
  store.subscribe(changed);

  hms.getNotifications().onNotification((n) => {
    switch (n.type) {
      case HMSNotificationTypes.NEW_MESSAGE: {
        const m = n.data;
        let data: unknown = null;
        try {
          data = typeof m.message === 'string' ? JSON.parse(m.message) : m.message;
        } catch {}
        // Messages from our server have no sender; one sent by a person's browser does
        return message({ type: m.type, data, trusted: !m.sender && !m.senderUserId });
      }
      case HMSNotificationTypes.ROOM_ENDED:
        ending = 'ended';
        return changed();
      case HMSNotificationTypes.REMOVED_FROM_ROOM:
        ending = n.data.roomEnded ? 'ended' : n.data.reason === 'elsewhere' ? 'elsewhere' : 'removed';
        return changed();
      case HMSNotificationTypes.ERROR: {
        const e = n.data;
        if (e.code === 3008) soundBlocked = true; // autoplay
        else if (e.code === 3001) problem('Your browser is blocking the camera or microphone. Allow them for this site, then try again.');
        else if (e.code === 3002) problem('We couldn’t find a camera or microphone.');
        else if (e.code === 3003) problem('Another app is using your camera or microphone. Close it, then try again.');
        else if (e.isTerminal && joined && !leaving) ending ??= 'lost';
        return changed();
      }
    }
  });

  const screenTrack = () => {
    const mine = store.getState(selectPeers).find((p) => p.isLocal);
    const t = store.getState(selectTracksMap);
    return mine?.auxiliaryTracks.find((id) => t[id]?.type === 'video' && t[id]?.source === 'screen');
  };

  /** Leaves room for a shared screen (see uplink.ts) */
  const shareUplink = async () => {
    const id = store.getState(selectLocalPeer)?.videoTrack;
    const sender = id ? (actions.getTrackById(id) as { transceiver?: RTCRtpTransceiver } | undefined)?.transceiver?.sender : undefined;
    const p = sender?.getParameters();
    const sizes = p?.encodings && cameraSizes(p.encodings, Boolean(screenTrack()));
    if (sizes) await sender!.setParameters({ ...p!, encodings: sizes }).catch(() => {});
  };

  const listen = soundWatch({
    // Off and on again makes 100ms ask Android for the microphone afresh
    restartMic: () => void actions.setLocalAudioEnabled(false).then(() => actions.setLocalAudioEnabled(true)).catch(() => {}),
    report: (what) => trouble(what),
  });
  setInterval(() => {
    const me = store.getState(selectLocalPeer);
    if (!joined || !me) return;
    void shareUplink(); // a camera turned on during sharing too
    const id = me.audioTrack;
    const track = id && store.getState(selectTracksMap)[id]?.enabled ? actions.getNativeTrackById(id) : undefined;
    const quality = store.getState(selectConnectionQualityByPeerID(me.id))?.downlinkQuality ?? 5;
    listen({ mic: !track ? 'off' : track.muted || track.readyState === 'ended' ? 'silent' : 'working', weak: quality >= 0 && quality <= 1 });
    // Another app's sound can pause ours, and nothing starts it again
    if (!soundBlocked) document.querySelectorAll('audio').forEach((a) => a.srcObject && a.paused && void a.play().catch(() => {}));
  }, 2000);

  return {
    get: () => state,
    subscribe(f) {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    onMessage: (f) => void (message = f),
    onProblem: (f) => void (problem = f),
    onTrouble: (f) => void (trouble = f),

    async join({ token, name, mic, cam }) {
      ending = null;
      leaving = false;
      await actions.join({
        authToken: token,
        userName: name,
        rememberDeviceSelection: true,
        // Videos off screen aren't downloaded, and small tiles get small video
        autoManageVideo: true,
        autoManageWakeLock: true,
        settings: { isAudioMuted: !mic, isVideoMuted: !cam },
      });
      joined = true;
      refresh();
    },
    async leave() {
      leaving = true;
      joined = false;
      await actions.leave();
      changed();
    },
    setMic: (on) => actions.setLocalAudioEnabled(on),
    setCam: (on) => actions.setLocalVideoEnabled(on),
    async setScreen(on) {
      await actions.setScreenShareEnabled(on);
      const id = on && screenTrack();
      const track = id && actions.getNativeTrackById(id);
      // When the connection is weak, drop frames before sharpness: menus and timelines must stay readable
      if (track) track.contentHint = 'detail';
      void shareUplink();
    },
    flipCamera: () => actions.switchCamera(),
    raiseHand: (up) => (up ? actions.raiseLocalPeerHand() : actions.lowerLocalPeerHand()),
    lowerHand: (id) => actions.lowerRemotePeerHand(id),
    async mute(id) {
      const track = store.getState(selectPeers).find((p) => p.id === id)?.audioTrack;
      if (track) await actions.setRemoteTrackEnabled(track, false);
    },
    async muteEveryone() {
      const t = store.getState(selectTracksMap);
      const ids = store.getState(selectPeers).filter((p) => !p.isLocal && p.roleName !== 'host' && p.audioTrack && t[p.audioTrack]?.enabled).map((p) => p.audioTrack!);
      if (ids.length) await actions.setRemoteTrackEnabled(ids, false);
    },
    async regroup(moves) {
      for (const m of moves) await actions.changeRoleOfPeersWithRoles(m.from, m.to);
    },
    async playSound() {
      await actions.unblockAudio();
      soundBlocked = false;
      changed();
    },
    show: (track, el) => actions.attachVideo(track, el),
    hide: (track, el) => actions.detachVideo(track, el),
  };
}
