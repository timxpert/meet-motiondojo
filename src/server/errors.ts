/* Every way a request can be refused: the code the database or server raises,
   the HTTP status, and what the person reads. */
const ERRORS = {
  signed_out: [401, 'Sign in to continue.'],
  no_access: [403, 'This account doesn’t have access to Motion Dojo Meet.'],
  not_allowed: [403, 'Only the instructor or an admin can do that.'],
  not_found: [404, 'We couldn’t find that. It was removed or isn’t open to you.'],
  bad_input: [400, 'Something in that form isn’t right. Check it and try again.'],
  bad_origin: [403, 'That request came from another site.'],
  slow_down: [429, 'Too many tries. Wait a minute, then try again.'],
  not_yourself: [400, 'You can’t change your own role.'],
  bad_instructor: [400, 'Pick someone who is an instructor or admin.'],
  in_the_past: [400, 'Pick a start time that hasn’t passed.'],
  pick_phases: [400, 'Pick at least one phase.'],
  pick_students: [400, 'Pick at least one student.'],
  already_started: [409, 'This class has already started, ended or been cancelled.'],
  class_over: [409, 'This class is over.'],
  not_live: [409, 'This class isn’t live.'],
  no_room: [500, 'The room isn’t ready. Try again.'],
  end_it_first: [409, 'End the class before deleting it.'],
  over_budget: [409, 'This month’s video minutes are used up. An admin can raise the limit in Settings.'],
  guests_off: [409, 'Guests are switched off for this class.'],
  bad_invite: [410, 'This link doesn’t work any more. Ask the instructor for a new one.'],
  not_in_class: [403, 'Join the class first.'],
  chat_closed: [403, 'The instructor has paused the chat.'],
  cant_retry: [409, 'There’s no file to retry for this recording.'],
  setup: [503, 'This part of Meet isn’t set up yet. An admin needs to add its keys.'],
  video_down: [502, 'The video service didn’t answer. Try again in a moment.'],
  video_keys: [502, 'The video service refused Meet’s keys. An admin needs to check HMS_ACCESS_KEY and HMS_APP_SECRET in Vercel.'],
  wrong_login: [401, 'That email and student ID don’t match. Check both, or ask the community manager for your ID.'],
  suspended: [403, 'This account has been suspended. Contact Motion Dojo if you think this is a mistake.'],
  no_profile: [403, 'Set up your profile in Motion Dojo Connect first, then come back here.'],
  unknown: [500, 'Something went wrong. Try again in a minute.'],
} as const satisfies Record<string, readonly [number, string]>;

export type ErrorCode = keyof typeof ERRORS;

export class AppError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, readonly detail = '') {
    super(ERRORS[code][1]);
    this.status = ERRORS[code][0];
  }
  /** The database raises the code as its message; a failed check is bad input */
  static fromDb(message: string): AppError {
    const m = message.trim();
    if (m in ERRORS) return new AppError(m as ErrorCode);
    if (/violates (check|not-null|foreign key) constraint|invalid input syntax/.test(m)) return new AppError('bad_input', m);
    return new AppError('unknown', m);
  }
}
