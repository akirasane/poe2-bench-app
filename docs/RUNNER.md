# Runner behaviour (ported from the legacy Opener; keep it)

- Batches (default 20) with a pause between batches (default 60 s).
- Delay between tabs plus a random extra (`delay`, `rand`).
- Manual break every N tabs: alarm + Continue button; the alarm repeats up to 3 times, 20 s apart, until muted.
- Shuffle inside each group; order modes; skip links checked within N hours; max count; start from index; total target with looping.
- Alert after N tabs, delayed start, scheduler (time of day, daily repeat).
- Stop reports the resume index. Every opened link gets `last` and `opens` written into the library directly.
- Browsers: Chrome, Edge, Opera, Opera GX, Brave, Vivaldi, Firefox, custom exe with a template containing `{url}`. Launch is shell-free, one URL argument, http/https only. Without the extension a launch can only be "dispatched", not confirmed.
- Plan / run-log JSON contracts (`v:1`) still exist for import/export compatibility.

## Rune scripts (optional strategy)
Scripts are **synchronous** (`pub fn main()`, no `.await`) and run on a dedicated thread. Host API only: `links()`, `count()`, `open(l)`, `sleep(s)`, `rand(a,b)`, `wait_user(msg)`, `alarm(msg)`, `log(msg)`. `open()` takes the URL from the plan by index (a script cannot launch arbitrary URLs) and enforces ≥1 s between opens. Stop aborts at the next host call. `std::fs`, process and net are absent (tested). Three templates are compile-tested. Rune is pre-1.0: keep it behind `script.rs`.
