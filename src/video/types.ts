import type { Media } from '@/lib/types';

/* The live room, as Meet's screens see it. hundredms.ts is the only file that
   knows the 100ms browser SDK. The server half is src/server/video.ts. */

export type Peer = {
  id: string;
  /** The participant id the server put in the join token, or 'recorder' */
  person: string;
  /** When this connection joined, in ms */
  since: number;
  name: string;
  /** Their photo in Connect. Added by useFaces: the video service doesn't know it. */
  photo?: string | null;
  host: boolean;
  me: boolean;
  mic: boolean;
  /** Track to show, or null when the camera is off */
  cam: string | null;
  screen: string | null;
  hand: boolean;
  speaking: boolean;
};

export type RoomState = {
  /** 'elsewhere': the same person joined from another device or window. 'lost': the connection couldn't be repaired; ask for a new token and join again */
  status: 'idle' | 'connecting' | 'in' | 'reconnecting' | 'ended' | 'removed' | 'elsewhere' | 'lost';
  peers: Peer[];
  /** What this person may turn on. The room enforces it too. */
  can: Media;
  recording: boolean;
  /** The browser is waiting for a tap before it plays sound */
  soundBlocked: boolean;
};

/** Something the server sent to the room. trusted is false when it came from another browser instead. */
export type RoomMessage = { type: string; data: unknown; trusted: boolean };

export interface LiveRoom {
  get(): RoomState;
  subscribe(changed: () => void): () => void;
  onMessage(fn: (m: RoomMessage) => void): void;
  /** Something went wrong that the person can act on (e.g. the camera is blocked) */
  onProblem(fn: (text: string) => void): void;
  /** The sound is suffering: this person's microphone was cut off (and restarted), or their connection is weak */
  onTrouble(fn: (what: 'microphone' | 'connection') => void): void;
  join(o: { token: string; name: string; mic: boolean; cam: boolean }): Promise<void>;
  leave(): Promise<void>;
  setMic(on: boolean): Promise<void>;
  setCam(on: boolean): Promise<void>;
  setScreen(on: boolean): Promise<void>;
  flipCamera(): Promise<void>;
  raiseHand(up: boolean): Promise<void>;
  lowerHand(peerId: string): Promise<void>;
  /** Host only: turn someone's microphone off. They can turn it back on if they're allowed one. */
  mute(peerId: string): Promise<void>;
  muteEveryone(): Promise<void>;
  /** Host only: move people between permission groups, as worked out by the server */
  regroup(moves: { from: string[]; to: string }[]): Promise<void>;
  playSound(): Promise<void>;
  show(track: string, el: HTMLVideoElement): Promise<void>;
  hide(track: string, el: HTMLVideoElement): Promise<void>;
}
