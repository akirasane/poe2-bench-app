import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RunEvent } from "./types";

let emit: (e: RunEvent) => void = () => {};
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (n: string, cb: (e: { payload: RunEvent }) => void) => { if (n === "runner") emit = (p) => cb({ payload: p }); return () => {}; }),
}));
vi.mock("./sound", () => ({ beep: vi.fn(), startAlarm: vi.fn(() => vi.fn()) }));
vi.mock("./api", () => ({
  api: {
    bridgeInfo: vi.fn(async () => ({ port: 47219, token: "t", connected: false, seen: 0, expected: 0 })),
    settingsGet: vi.fn(async () => null),
    settingsSave: vi.fn(async () => {}),
    browsers: vi.fn(async () => [{ id: "chrome", name: "Google Chrome", exe: "C:\chrome.exe", family: "chromium" }]),
    runPreview: vi.fn(async () => ({ n: 868, batches: 44, secs: 9000, manual: 8 })),
    scriptTemplates: vi.fn(async () => [["เทียบเท่า built-in", "pub fn main() {}"]]),
    scriptCheck: vi.fn(async () => {}),
    runStart: vi.fn(async () => {}),
    runStop: vi.fn(async () => {}),
    runContinue: vi.fn(async () => {}),
    testOpen: vi.fn(async () => {}),
    scheduleSet: vi.fn(async () => {}),
    scheduleCancel: vi.fn(async () => {}),
  },
}));
import { api } from "./api";
import Runner, { fmtDur } from "./Runner";

beforeEach(() => vi.clearAllMocks());

describe("Runner", () => {
  it("shows preview and lists detected browsers", async () => {
    render(<Runner />);
    expect(await screen.findByText(/868 ลิงก์ · 44 ชุด/)).toBeInTheDocument();
    expect(within(screen.getByLabelText("เบราว์เซอร์")).getByRole("option", { name: "Google Chrome" })).toBeInTheDocument();
  });

  it("starts with the chosen browser and settings", async () => {
    const u = userEvent.setup();
    render(<Runner />);
    await screen.findByText(/868 ลิงก์/);
    await u.selectOptions(screen.getByLabelText("เบราว์เซอร์"), "chrome");
    await u.click(screen.getByText("▶ Start"));
    const a = vi.mocked(api.runStart).mock.calls[0][0];
    expect(a.browser).toMatchObject({ id: "chrome", exe: "C:\chrome.exe" });
    expect(a.settings).toMatchObject({ delay: 10, bs: 20, ps: 60, brk: 100 });
    expect(a.start).toBe(1);
  });

  it("break shows Continue, which calls the backend", async () => {
    const u = userEvent.setup();
    render(<Runner />);
    await screen.findByText(/868 ลิงก์/);
    await waitFor(() => expect(emit).not.toBe(undefined));
    act(() => emit({ type: "started", total: 868 }));
    act(() => emit({ type: "break", opened: 100 }));
    expect(screen.getByRole("status")).toHaveTextContent("หยุดพัก");
    await u.click(screen.getByText("▶ ทำต่อ"));
    expect(api.runContinue).toHaveBeenCalled();
  });

  it("after Stop, resume starts from the reported index", async () => {
    const u = userEvent.setup();
    render(<Runner />);
    await screen.findByText(/868 ลิงก์/);
    act(() => emit({ type: "started", total: 868 }));
    act(() => emit({ type: "stopped", opened: 41, resume_from: 42 }));
    await u.click(screen.getByText("▶ เริ่มต่อที่ #42"));
    expect(vi.mocked(api.runStart).mock.calls[0][0].start).toBe(42);
  });

  it("custom browser without {url} is passed through for the backend to reject; error is shown", async () => {
    vi.mocked(api.runStart).mockRejectedValueOnce("args template ต้องมี {url}");
    const u = userEvent.setup();
    render(<Runner />);
    await screen.findByText(/868 ลิงก์/);
    await u.click(screen.getByText("▶ Start"));
    expect(await screen.findByRole("alert")).toHaveTextContent("ต้องมี {url}");
  });

  it("formats durations", () => {
    expect(fmtDur(45)).toBe("45 วิ");
    expect(fmtDur(125)).toBe("2 น. 5 วิ");
    expect(fmtDur(9000)).toBe("2 ชม. 30 น.");
  });
});

describe("Runner script mode", () => {
  it("loads a template, checks it, and starts with the script", async () => {
    const u = userEvent.setup();
    render(<Runner />);
    await screen.findByText(/868 ลิงก์/);
    expect(screen.queryByLabelText("เนื้อหาสคริปต์")).toBeNull();
    await u.click(screen.getByLabelText("สคริปต์", { selector: "input" }));
    await u.selectOptions(screen.getByLabelText("เทมเพลต"), "เทียบเท่า built-in");
    expect(screen.getByLabelText("เนื้อหาสคริปต์")).toHaveValue("pub fn main() {}");
    await u.click(screen.getByText("ตรวจสคริปต์"));
    expect(await screen.findByText("✓ สคริปต์ถูกต้อง")).toBeInTheDocument();
    await u.click(screen.getByText("▶ Start"));
    expect(vi.mocked(api.runStart).mock.calls[0][0].script).toBe("pub fn main() {}");
  });
  it("built-in strategy sends script: null; compile error text is shown", async () => {
    const u = userEvent.setup();
    vi.mocked(api.scriptCheck).mockRejectedValueOnce("error: missing `nope`");
    render(<Runner />);
    await screen.findByText(/868 ลิงก์/);
    await u.click(screen.getByText("▶ Start"));
    expect(vi.mocked(api.runStart).mock.calls[0][0].script).toBeNull();
    await u.click(screen.getByLabelText("สคริปต์", { selector: "input" }));
    await u.click(screen.getByText("ตรวจสคริปต์"));
    expect(await screen.findByText(/missing `nope`/)).toBeInTheDocument();
  });
});
