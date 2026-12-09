import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({
  api: {
    browsers: vi.fn(async () => [
      { id: "chrome", name: "Google Chrome", exe: "c", family: "chromium" },
      { id: "firefox", name: "Mozilla Firefox", exe: "f", family: "firefox" },
      { id: "custom", name: "Other", exe: "x", family: "custom" },
    ]),
    extensionPrepare: vi.fn(async () => "C:\data\extension"),
    extensionOpenPage: vi.fn(async () => {}),
    extensionReveal: vi.fn(async () => {}),
  },
}));
import ExtensionInstall from "./ExtensionInstall";
import { api } from "./api";

describe("ExtensionInstall", () => {
  it("prepares files, opens the page and shows Chromium steps", async () => {
    render(<ExtensionInstall />);
    await screen.findByText("Google Chrome");
    expect(screen.queryByText("Other")).toBeNull(); // unsupported browsers are not offered
    fireEvent.click(screen.getByText("เตรียมไฟล์และเปิดหน้า extensions"));
    await waitFor(() => expect(api.extensionOpenPage).toHaveBeenCalledWith("chrome"));
    expect(await screen.findByDisplayValue("C:\data\extension")).toBeTruthy();
    expect(screen.getByText("Load unpacked")).toBeTruthy();
  });

  it("shows Firefox steps with the temporary-install warning", async () => {
    render(<ExtensionInstall />);
    await screen.findByText("Mozilla Firefox");
    fireEvent.change(screen.getByLabelText("เบราว์เซอร์สำหรับ extension"), { target: { value: "firefox" } });
    fireEvent.click(screen.getByText("เตรียมไฟล์และเปิดหน้า extensions"));
    expect(await screen.findByText(/ชั่วคราว/)).toBeTruthy();
    expect(api.extensionOpenPage).toHaveBeenCalledWith("firefox");
  });
});
