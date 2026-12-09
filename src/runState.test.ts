import { describe, expect, it } from "vitest";
import { initialRun, reduce } from "./runState";
import type { RunEvent } from "./types";

const opened = (n: number): RunEvent => ({ type: "opened", title: `t${n}`, url: `u${n}`, group: "g", pos: n, total: 5, opened: n, batch_no: 1, batches: 1, in_batch: n, batch_len: 5, since_break: n });

describe("run reducer", () => {
  it("follows a normal run", () => {
    let s = reduce(initialRun, { type: "started", total: 5 }, 0);
    expect(s.phase).toBe("running");
    s = reduce(s, opened(1), 0);
    s = reduce(s, { type: "wait", secs: 2, kind: "delay" }, 1000);
    expect(s.waitUntil).toBe(3000);
    s = reduce(s, opened(2), 3000);
    expect(s.waitUntil).toBe(0);
    expect(s.pos).toBe(2);
    s = reduce(s, { type: "finish", opened: 5, loops: 0 }, 9000);
    expect(s.phase).toBe("finished");
    expect(s.log[s.log.length - 1]).toContain("เสร็จ");
  });
  it("break then stop keeps resume point", () => {
    let s = reduce(initialRun, { type: "started", total: 5 }, 0);
    s = reduce(s, { type: "break", opened: 100 }, 0);
    expect(s.phase).toBe("break");
    s = reduce(s, { type: "stopped", opened: 100, resume_from: 101 }, 0);
    expect(s).toMatchObject({ phase: "stopped", resumeFrom: 101 });
  });
  it("new run clears old state but keeps schedule text", () => {
    let s = reduce(initialRun, { type: "schedule", state: "รอ 10:00" }, 0);
    s = reduce(s, { type: "error", msg: "boom" }, 0);
    s = reduce(s, { type: "started", total: 2 }, 0);
    expect(s.error).toBe("");
    expect(s.sched).toBe("รอ 10:00");
  });
  it("caps the log", () => {
    let s = initialRun;
    for (let i = 0; i < 400; i++) s = reduce(s, { type: "alert", at: i }, 0);
    expect(s.log).toHaveLength(300);
  });
});
