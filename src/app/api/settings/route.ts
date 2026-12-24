import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { bool, int } from '@/server/input';

export const POST = memberRoute('settings', [30, 600], ({ body: b, who }) =>
  rpc('meet_settings_save', {
    actor: who,
    d: {
      max_participants: int(b.max_participants, 2, 2500), reminder_minutes: int(b.reminder_minutes, 5, 1440), monthly_minutes: int(b.monthly_minutes, 0, 100_000_000),
      student_mic: bool(b.student_mic), student_cam: bool(b.student_cam), student_screen: bool(b.student_screen),
      chat_open: bool(b.chat_open), recording_enabled: bool(b.recording_enabled), block_over_budget: bool(b.block_over_budget),
    },
  }));
