import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({
  api: {
    bridgeInfo: vi.fn(async () => ({ port: 47219, token: "abc", connected: true, seen: 2, expected: 3, ext_version: "", last_reject: "" })),
    bridgeCloseAll: vi.fn(async () => {}),
  },
}));
import BridgePanel from "./BridgePanel";
import { api } from "./api";

describe("BridgePanel", () => {
  it("shows state and needs two clicks to close tabs", async () => {
    render(<BridgePanel />);
    expect(await screen.findByText(/เชื่อมต่อแล้ว/)).toBeTruthy();
    expect(screen.getByText(/2\/3/)).toBeTruthy();
    expect(screen.getByRole("alert")).toHaveTextContent("เวอร์ชันเก่า");
    fireEvent.click(screen.getByText("ปิดแท็บที่แอปเปิด"));
    expect(api.bridgeCloseAll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("กดอีกครั้งเพื่อปิดแท็บทั้งหมด"));
    await waitFor(() => expect(api.bridgeCloseAll).toHaveBeenCalledTimes(1));
  });

  it("shows no warning once the extension reports its version", async () => {
    vi.mocked(api.bridgeInfo).mockResolvedValueOnce({ port: 47219, token: "abc", connected: true, seen: 0, expected: 0, ext_version: "0.2.0", last_reject: "" });
    render(<BridgePanel />);
    await screen.findByText(/เชื่อมต่อแล้ว/);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
