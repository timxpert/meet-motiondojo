# Glossary

- **Class**: one scheduled or live lesson. It has one status: scheduled, live, ended or cancelled. _Avoid_: meeting, session.
- **Room**: the video service's space for a class. Its id never reaches a browser. `/room/<slug>` is the class's address, not the room's id.
- **Host**: whoever may manage a class: its instructor, or any admin.
- **Audience**: the students allowed in a class: all, certain phases, or picked students.
- **Participant**: someone who asked to enter a class. Being one doesn't mean they attended.
- **Admission**: waiting, admitted, rejected or removed.
- **Attendance**: time actually connected to the room, reported by the video service.
- **Guest**: someone without an account, let into one class by a guest link.
- **Recording status**: requested, recording, processing, ready, failed. _Ready_ always means the video is in our own storage and its size was checked. The audio is made after that and has its own status.
- **Phase**: one of the four Black Belt phases, set in Connect.
