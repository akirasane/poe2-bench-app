import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const check = vi.fn();
vi.mock("@tauri-apps/plugin-updater", () => ({ check: (...a: unknown[]) => check(...a) }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: vi.fn() }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => Promise.resolve("0.1.0") }));
import UpdateCheck from "./UpdateCheck";

describe("UpdateCheck", () => {
  beforeEach(() => check.mockReset());

  it("shows the version and stays quiet when up to date at startup", async () => {
    check.mockResolvedValue(null);
    render(<UpdateCheck />);
    expect(await screen.findByText(/เวอร์ชัน 0\.1\.0/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("ตรวจสอบอัปเดต")).toBeInTheDocument());
    expect(screen.queryByText(/มีเวอร์ชันใหม่/)).toBeNull();
  });

  it("offers the update when one exists", async () => {
    check.mockResolvedValue({ version: "0.2.0", downloadAndInstall: vi.fn() });
    render(<UpdateCheck />);
    expect(await screen.findByText(/มีเวอร์ชันใหม่ 0\.2\.0/)).toBeInTheDocument();
    expect(screen.getByText("อัปเดตและรีสตาร์ต")).toBeInTheDocument();
  });

  it("manual check reports latest, and errors only when manual", async () => {
    check.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    render(<UpdateCheck />);
    await userEvent.click(await screen.findByText("ตรวจสอบอัปเดต"));
    expect(await screen.findByText("เป็นเวอร์ชันล่าสุดแล้ว")).toBeInTheDocument();
    check.mockRejectedValueOnce(new Error("offline"));
    await userEvent.click(screen.getByText("ตรวจสอบอัปเดต"));
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
  });
});
