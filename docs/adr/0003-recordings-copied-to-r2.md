# Recordings are copied from 100ms to R2 by Meet

100ms can upload to AWS, Google, Alibaba and Azure storage, but its documentation doesn't list R2. It keeps files for up to 15 days. So when a recording finishes, Meet copies it in 16 MB pieces, saves its place after each one, and carries on from there if the server stops. It becomes available only after the saved size matches.

Recordings are for admins only. They download the video or the audio and post it in Connect, which is where students watch, so Meet has no student library.

The audio is separated by our own code (`src/server/audio.ts`). It copies the sound out of the MP4 without converting it, so Meet doesn't need ffmpeg on the server. It can't read fragmented MP4 files. If 100ms ever sends one, the video still works and the admin sees that the audio failed.

100ms doesn't sign its webhooks. Meet gives each room a secret header, which 100ms sends back and Meet checks.
