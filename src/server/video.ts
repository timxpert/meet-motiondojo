/* The live-video service, as the rest of the server sees it. 100ms is one
   adapter (adapters/hundredms.ts); the tests use another. To change provider,
   write a new adapter and a new src/video client, and nothing else moves. */

export type Media = { mic: boolean; cam: boolean; screen: boolean };

/** Who someone is in the room. The server decides this; it's sealed in the join token. */
export type Seat = { kind: 'host' } | { kind: 'member'; media: Media } | { kind: 'recorder' };

/** Something that happened in a room, in the shape meet_event() takes */
export type RoomEvent = { id: string; room: string; at: string } & (
  | { type: 'joined' | 'left'; person: string; peer: string; joinedAt: string }
  | { type: 'closed' }
  | { type: 'rec_started'; recording: string[] }
  | { type: 'rec_finished'; recording: string[]; url: string | null; seconds: number; bytes: number | null; began: string | null; stopped: string | null }
  | { type: 'rec_failed'; recording: string[]; reason: string }
);

export type RecordingState = { status: 'busy' } | { status: 'failed' } | { status: 'finished'; seconds: number; bytes: number | null };

/** How a recording is held when it's watched */
export type Shape = 'portrait' | 'landscape';

export interface VideoProvider {
  /** Makes the class's room, or returns the one it already has */
  createRoom(classId: string, title: string): Promise<string>;
  joinToken(roomId: string, person: string, seat: Seat): string;
  /** The provider role a seat uses, for changing people already in the room */
  roleOf(seat: Seat): string;
  changeSeat(roomId: string, peerId: string, seat: Seat): Promise<void>;
  /** The reason 'elsewhere' tells their screen that they joined from another device */
  removePeer(roomId: string, peerId: string, reason: string): Promise<void>;
  /** Sends to everyone in the room. Only the server can send these. */
  broadcast(roomId: string, type: string, data: unknown): Promise<void>;
  endRoom(roomId: string): Promise<void>;
  startRecording(roomId: string, pageUrl: string, shape: Shape): Promise<string>;
  stopRecording(roomId: string): Promise<void>;
  recordingState(recordingId: string): Promise<RecordingState>;
  /** A fresh, short-lived link to a finished recording's file */
  recordingUrl(recordingId: string): Promise<string>;
  /** Checks a webhook is genuine and simplifies it. Null for events we don't use. */
  readWebhook(headers: Headers, body: string): RoomEvent | null;
}
