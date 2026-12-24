export type ClassStatus = 'scheduled' | 'live' | 'ended' | 'cancelled';
export type Person = { id: string; name: string; avatar?: string | null; bio?: string };
export type ClassCard = {
  id: string; slug: string; title: string; description: string; startsAt: string; durationMin: number; phase: number | null;
  status: ClassStatus; startedAt: string | null; endedAt: string | null; recorded: boolean;
  instant: boolean; instructor: Person | null;
};
export type RecordingStatus = 'requested' | 'recording' | 'processing' | 'ready' | 'failed' | 'deleted';
export type Resource = { title: string; url: string };
export type ClassFull = ClassCard & {
  objectives: string[]; resources: Resource[]; canManage: boolean;
  recordings: { id: string; status: RecordingStatus; durationS: number | null; error: string | null }[];
  audience?: 'all' | 'phases' | 'selected'; audiencePhases?: number[]; guestsAllowed?: boolean; students?: Person[];
};
export type RecordingCard = {
  id: string; status: RecordingStatus; audio: 'none' | 'making' | 'ready' | 'failed'; audioBytes: number | null; durationS: number | null; sizeBytes: number | null; at: string;
  /** When its files are deleted, while it still has them */
  deletesAt: string | null; error: string | null;
  thumbnailKey: string | null; thumbnail?: string | null; class: ClassCard;
};
export type Page<T> = { total: number; items: T[] };
export type Media = { mic: boolean; cam: boolean; screen: boolean };
/** The answer to "let me in" */
export type Entry = {
  state: 'waiting' | 'in' | 'rejected' | 'removed' | 'over' | 'full';
  class: ClassCard; participant: string; name: string; photo: string | null; kind: 'host' | 'student' | 'guest'; started: boolean;
  media: Media; classMedia: Media; chatOpen: boolean; recording: boolean; canRecord: boolean; spentS: number; token: string | null;
};
/** Names and photos from Connect, by participant id */
export type Faces = Record<string, { name: string; photo: string | null }>;
export type ChatRow = { id: number; by: string | null; author: string; kind: 'message' | 'announcement' | 'system'; body: string; at: string; host: boolean };
export type Usage = { minutes: number; recordingMinutes: number };
export type Analytics = {
  people: { users: number; students: number; instructors: number }; classes: { upcoming: number; live: number; conducted: number };
  recorded: { seconds: number; bytes: number; failed: number }; usage: Usage & { budget: number; minuteRate: number; recordingRate: number };
  months: (Usage & { month: string; classes: number })[]; activity: { at: string; who: string | null; action: string; detail: string }[];
};
export type AttendanceItem = { class: ClassCard; seconds: number | null; reconnects: number | null; joinedAt: string | null; attended: number | null };
export type Dashboard = { upcoming: ClassCard[]; past: ClassCard[] };
