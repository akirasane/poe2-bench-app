import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Library from "./Library";

/** Library starts with every folder collapsed. Tests that look at rows open them all first. */
export async function renderLibrary(props: { refreshKey?: number } = {}) {
  const r = render(<Library {...props} />);
  try {
    await userEvent.click(await screen.findByRole("button", { name: "กางทั้งหมด" }, { timeout: 800 }));
  } catch { /* empty library: no folders to open */ }
  return r;
}
