import type { RunEvent } from "./types";

export type RunUi = {
  phase: "idle" | "running" | "break" | "finished" | "stopped";
  total: number; opened: number; pos: number;
  batchNo: number; batches: number; inBatch: number; batchLen: number;
  title: string; url: string;
  /** Wall-clock ms when the current wait ends (UI draws the countdown). */
  waitUntil: number; waitKind: string;
  resumeFrom: number; loops: number;
  alert: boolean; sched: string; error: string;
  log: string[];
};

export const initialRun: RunUi = {
  phase: "idle", total: 0, opened: 0, pos: 0, batchNo: 0, batches: 0, inBatch: 0, batchLen: 0,
  title: "", url: "", waitUntil: 0, waitKind: "", resumeFrom: 1, loops: 0, alert: false, sched: "", error: "", log: [],
};

const LOG_MAX = 300;
const add = (s: RunUi, line: string) => [...s.log, line].slice(-LOG_MAX);

export function reduce(s: RunUi, e: RunEvent, now: number): RunUi {
  switch (e.type) {
    case "started":
      return { ...initialRun, phase: "running", total: e.total, sched: s.sched, log: [`เริ่มรัน ${e.total} ลิงก์`] };
    case "opened":
      return { ...s, phase: "running", opened: e.opened, pos: e.pos, total: e.total, batchNo: e.batch_no, batches: e.batches,
        inBatch: e.in_batch, batchLen: e.batch_len, title: e.title, url: e.url, waitUntil: 0,
        log: add(s, `#${e.pos} (รวม ${e.opened}) ${e.title || e.group || e.url}`) };
    case "wait":
      return { ...s, waitUntil: now + e.secs * 1000, waitKind: e.kind };
    case "alert":
      return { ...s, alert: true, log: add(s, `ครบ ${e.at} tabs`) };
    case "break":
      return { ...s, phase: "break", waitUntil: 0, log: add(s, `หยุดพัก ครบ ${e.opened} tabs`) };
    case "finish":
      return { ...s, phase: "finished", opened: e.opened, loops: e.loops, waitUntil: 0, log: add(s, `เสร็จ เปิด ${e.opened} tabs`) };
    case "stopped":
      return { ...s, phase: "stopped", opened: e.opened, resumeFrom: e.resume_from, waitUntil: 0, log: add(s, `หยุด เปิดแล้ว ${e.opened} tabs`) };
    case "error":
      return { ...s, error: e.msg, log: add(s, `ผิดพลาด: ${e.msg}`) };
    case "schedule":
      return { ...s, sched: e.state };
    case "log":
      return { ...s, log: add(s, e.msg) };
  }
}
