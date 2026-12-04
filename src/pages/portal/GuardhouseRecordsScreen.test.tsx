import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { RecordsPage, RecordsParams } from "../../utils/guardhouse/recordsApi";

vi.mock("../../utils/guardhouse/recordsApi", () => ({
  COUNT_CAP: 5000,
  fetchRecords: vi.fn(),
  fetchAllForExport: vi.fn(),
}));

vi.mock("../../utils/xlsxTable", () => ({
  buildXlsxTable: vi.fn(async () => new Blob(["x"])),
  downloadBlob: vi.fn(),
}));

import { fetchAllForExport, fetchRecords } from "../../utils/guardhouse/recordsApi";
import { downloadBlob } from "../../utils/xlsxTable";
import { RecordsView, clampRange, createRecordsController, type RecordsController } from "./GuardhouseRecordsScreen";

/**
 * The repo has no jsdom / Testing Library, so "clicking" is the controller
 * method the button calls, and what the person sees is the view rendered to
 * static markup for that state. Real clicks are checked in the browser.
 */

const fetchMock = vi.mocked(fetchRecords);
const filters = { kind: "contractor", gate: "all", from: "2026-12-01", to: "2026-12-04" } as const;

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function pageOf(name: string, total = 1284, page = 1, pageSize = 50): RecordsPage {
  return { rows: [{ Masuk: "04/12/2026 15:37", "Nama Penuh": name }], total, page, pageSize, columns: ["Masuk", "Nama Penuh"] };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const lastParams = (): RecordsParams => fetchMock.mock.calls.at(-1)![0];
const view = (c: RecordsController) => renderToStaticMarkup(<RecordsView state={c.getState()} actions={c} />);
/** Every button, input and select in the markup, as its opening tag. */
const controls = (html: string) => html.match(/<(button|input|select)\b[^>]*>/g) ?? [];

let controller: RecordsController;
beforeEach(() => {
  fetchMock.mockReset();
  controller = createRecordsController(filters);
});

describe("Rekod Pengawal while loading", () => {
  it("shows skeleton rows in a busy region and disables every control", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    controller.start();
    const html = view(controller);
    expect(html).toContain('aria-busy="true"');
    expect(html.match(/MuiSkeleton-root/g)?.length ?? 0).toBeGreaterThanOrEqual(6);
    const all = controls(html);
    expect(all.length).toBeGreaterThan(5);
    for (const tag of all) expect(tag).toMatch(/\bdisabled\b/);
  });

  it("turns the shimmer off for people who ask for reduced motion", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    controller.start();
    expect(view(controller)).toMatch(/prefers-reduced-motion: reduce\)\{[^}]*MuiSkeleton-root\{[^}]*animation:none/);
  });
});

describe("Rekod Pengawal paging", () => {
  it("shows the range and total of the loaded page", async () => {
    fetchMock.mockResolvedValue(pageOf("Ali"));
    controller.start();
    await flush();
    const html = view(controller);
    expect(html).toContain("1–50 daripada 1,284");
    expect(html).toContain('aria-busy="false"');
    expect(html).toContain("Ali");
    expect(html).toContain('aria-label="Halaman 2"');
  });

  it("shows 5,000+ when Dataverse stops counting, with pages up to that", async () => {
    fetchMock.mockResolvedValue(pageOf("Ali", 5000));
    controller.start();
    await flush();
    const html = view(controller);
    expect(html).toContain("1–50 daripada 5,000+");
    expect(html).toContain('aria-label="Halaman 100"');
    expect(html).not.toContain('aria-label="Halaman 101"');
  });

  it("asks for page 2 when page 2 is pressed", async () => {
    fetchMock.mockResolvedValue(pageOf("Ali"));
    controller.start();
    await flush();
    controller.goToPage(2);
    expect(lastParams()).toMatchObject({ page: 2, pageSize: 50, kind: "contractor", gate: "all" });
  });

  it("goes back to page 1 when the gate changes", async () => {
    fetchMock.mockResolvedValue(pageOf("Ali"));
    controller.start();
    await flush();
    controller.goToPage(3);
    await flush();
    controller.setFilters({ gate: "f3" });
    expect(lastParams()).toMatchObject({ page: 1, gate: "f3" });
  });

  it("goes back to page 1 when the page size changes", async () => {
    fetchMock.mockResolvedValue(pageOf("Ali"));
    controller.start();
    await flush();
    controller.goToPage(3);
    await flush();
    controller.setPageSize(100);
    expect(lastParams()).toMatchObject({ page: 1, pageSize: 100 });
  });

  it("never shows a late answer over a newer page, and cancels the older request", async () => {
    const first = deferred<RecordsPage>();
    const second = deferred<RecordsPage>();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    controller.start();
    controller.setFilters({ gate: "f3" });
    const firstSignal = fetchMock.mock.calls[0][1];
    expect(firstSignal.aborted).toBe(true);

    second.resolve(pageOf("Kedua"));
    await flush();
    first.resolve(pageOf("Pertama"));
    await flush();

    const html = view(controller);
    expect(html).toContain("Kedua");
    expect(html).not.toContain("Pertama");
    expect(controller.getState().status).toBe("ready");
  });
});

describe("Rekod Pengawal on error", () => {
  it("shows the message and Cuba lagi, with the filters usable again", async () => {
    fetchMock.mockRejectedValueOnce(new Error("Akses ditolak."));
    controller.start();
    await flush();
    const html = view(controller);
    expect(html).toContain("Akses ditolak.");
    expect(html).toContain("Cuba lagi");
    expect(html).toContain('aria-busy="false"');
    const filterControls = controls(html).filter((t) => /id="guard-(gate|from|to)"|aria-pressed/.test(t));
    expect(filterControls).toHaveLength(5);
    for (const tag of filterControls) expect(tag).not.toMatch(/\bdisabled\b/);
    const retry = html.match(/<button\b[^>]*>(?:(?!<\/button>).)*Cuba lagi/)?.[0] ?? "";
    expect(retry).not.toMatch(/\bdisabled\b/);
    const gate = html.match(/<select\b[^>]*id="guard-gate"[^>]*>/)?.[0] ?? "";
    expect(gate).not.toBe("");
    expect(gate).not.toMatch(/\bdisabled\b/);
  });

  it("loads the same page again on Cuba lagi", async () => {
    fetchMock.mockResolvedValueOnce(pageOf("Ali")).mockRejectedValueOnce(new Error("Ralat pelayan.")).mockResolvedValueOnce(pageOf("Ali"));
    controller.start();
    await flush();
    controller.goToPage(2);
    await flush();
    controller.retry();
    expect(lastParams()).toMatchObject({ page: 2 });
    await flush();
    expect(controller.getState().status).toBe("ready");
  });
});

describe("Rekod Pengawal download", () => {
  it("is cancelled when the screen closes, and no file is saved", async () => {
    fetchMock.mockResolvedValue(pageOf("A"));
    controller.start();
    await flush();
    const done = deferred<{ columns: string[]; rows: string[][]; capped: boolean }>();
    vi.mocked(fetchAllForExport).mockReturnValue(done.promise);
    vi.mocked(downloadBlob).mockClear();
    const running = controller.download("xlsx");
    const signal = vi.mocked(fetchAllForExport).mock.calls.at(-1)![2] as AbortSignal;
    expect(signal.aborted).toBe(false);
    controller.dispose();
    expect(signal.aborted).toBe(true);
    done.resolve({ columns: ["Masuk"], rows: [["x"]], capped: false });
    await running;
    expect(downloadBlob).not.toHaveBeenCalled();
  });
});

describe("clampRange", () => {
  it("keeps the range within 92 days when the start moves back", () => {
    expect(clampRange({ ...filters, from: "2026-08-01", to: "2026-12-04" }, "from")).toMatchObject({ from: "2026-08-01", to: "2026-10-31" });
  });

  it("moves the start when the end is set before it", () => {
    expect(clampRange({ ...filters, from: "2026-12-01", to: "2026-11-20" }, "to")).toMatchObject({ from: "2026-11-20", to: "2026-11-20" });
  });
});
