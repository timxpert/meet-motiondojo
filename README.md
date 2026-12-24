# Motion Dojo Meet

Live classes and attendance for Black Belt in Motion Design, at `meet.joinmotiondojo.com`.

Meet is its own Next.js app on the **same Supabase project as Motion Dojo Connect**. Students, enrolments, phases, lessons and phone notifications are Connect's. Meet only adds tables and functions that start with `meet_`, and changes nothing that Connect uses.

## Set up

You need: the Connect Supabase project, Cloudflare R2, a [100ms](https://dashboard.100ms.live) account, and Vercel.

1. **Database.** In Supabase, open SQL Editor, and run the files in `supabase/parts` one at a time, in order. Each one ends with "Part … is done". They're `meet.sql` cut into short pieces, because the editor can break a long paste. They're safe to run again. After changing `meet.sql`, run `npm run sql:parts`. Connect's own files (`schema`, `learn`, `phases`, `team`, `admin`, `push`) must have been run first.
2. **R2.** Make a **private** bucket called `md-meet`. Connect's R2 key must be allowed to use it. No CORS rules are needed.
3. **Vercel.** Import this repo as a new project and add the seven settings in `.env.example`. Add the domain `meet.joinmotiondojo.com`.
4. **Timer.** Once Meet is online, run `supabase/cron.sql` in the SQL Editor. It sends reminders, finishes recordings that were interrupted, deletes ones older than 5 days, and closes forgotten classes.
5. **Email sign-in links (optional).** In Supabase, Authentication, URL Configuration, add `https://meet.joinmotiondojo.com/auth/callback` to Redirect URLs. Member ID sign-in works without this.
6. **Instructors.** Sign in as the Grand Sensei (always an admin) and choose instructors under Admin, Users.

There's nothing to set up inside 100ms. Meet makes its own template there when the first class starts, and gives each room its own webhook. Meet's own secrets are worked out from the Supabase key.

Recording needs a public address, because 100ms opens `/recorder/...` in its own browser. It can't work from `localhost` or from a Vercel preview that asks visitors to sign in.

## Before your first real class

Try these with the real services. They can't be tested without your keys.

- [ ] Sign in with a member ID, and with an email link
- [ ] Two people in one class, one on an Android phone in Chrome: see and hear each other
- [ ] Share a screen from a computer, and check the text is readable on the phone
- [ ] Turn the phone's data off for 20 seconds: it reconnects
- [ ] Turn everyone's microphone off, then on again
- [ ] Send a chat message from each side
- [ ] Copy the class link and open it on a phone that isn't signed in: type a name, ask to join, let them in
- [ ] End the class: the recording becomes ready for an admin
- [ ] Download the video and the audio: both save with the class name, and both play
- [ ] A student and an instructor can't open Recordings
- [ ] Attendance shows the right people and times
- [ ] Connect still works as before

Starting a **scheduled** class alerts every student who can join. **New class** alerts nobody: you share its link.

## What it costs

100ms bills per person per minute. At its list price of $0.004, 100 people for 90 minutes is about $36, and recording that class about $1.20 (prices checked December 2026). It includes 10,000 free minutes a month, roughly one such class. Admin, then Analytics, shows the running estimate, and Settings can block new classes past a monthly limit.

## Recordings

Nothing is recorded until an admin taps Record in the class. Only admins can open, play, download or delete recordings. Each one can be downloaded as video (MP4) or audio (M4A, which phones, YouTube and WhatsApp accept). Admins get an alert when one is ready, and post it in Connect. Its files are deleted from R2 after 5 days (`meet_recording_life` in `meet.sql`).

Connect's limits matter here: its class cards take a YouTube link, posts take videos up to 100 MB, and group files up to 50 MB. A 90-minute class is larger than that, so upload it to YouTube as Unlisted and paste the link on the class card.

## How it works

| Where | What |
|---|---|
| `supabase/meet.sql` | Tables, and every permission check. Browsers can't call any of it; only the server can |
| `src/server/classroom.ts` | Entering, starting, ending, and what an instructor can do |
| `src/server/recordings.ts` | Starting recordings, copying them to R2 in pieces, making the audio |
| `src/server/audio.ts` | Takes the sound out of a recording without converting it |
| `src/server/video.ts`, `src/video/types.ts` | What Meet needs from a video service: server half and browser half |
| `src/server/adapters/hundredms.ts`, `src/video/hundredms.ts` | The only two files that know 100ms |
| `android/`, `src/lib/phone-app.ts` | The Android app: this site, plus sharing the phone's screen and staying in class behind other apps. GitHub's Android app workflow builds `DojoMeet.apk` and tries it on a virtual phone |
| `src/server/api.ts` | The wrapper most API routes are made with: same-site check, limits, errors (the 100ms webhook and the timer check their own secrets instead) |
| `src/server/deliver.ts` | Phone notifications and email. Add a channel here |

To change video provider, write new versions of the two adapter files and change the export in `src/video/index.ts` and `src/server/deps.ts`.

Words with an exact meaning are in `GLOSSARY.md`. Decisions that would be expensive to undo, and why they were made, are in `docs/adr/`.

## Tests

`npm test` needs Postgres 15 or newer installed (not running: the tests start their own). It runs `meet.sql` on Connect's real table definitions and calls the real API routes. The 100ms adapter is tested against 100ms's documented requests and webhooks. GitHub runs these, the type check and the build on every push.
