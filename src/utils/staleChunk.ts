/**
 * staleChunk.ts — keeping the PDF tools working across a redeploy.
 *
 * The PDF code is loaded only when a PDF is drawn, from a file whose name
 * changes on every deploy. A page opened before a deploy still asks for the
 * old name, which no longer exists, and the browser reports "Failed to fetch
 * dynamically imported module". Two defences:
 *
 * - `warmPdfModules()` loads the PDF code quietly while the page is idle, so it
 *   is already in memory by the time a button asks for it, whatever has been
 *   deployed since.
 * - `explainStaleChunk()` turns the browser's raw message into one that tells
 *   the person what to do: refresh the page.
 */

export const STALE_APP_MESSAGE =
  "OSHES was updated since this page was opened. Refresh the page (Ctrl+F5) and try again.";

/** The wording each browser uses when a code file it asked for is missing. */
const STALE_PATTERNS = [
  /failed to fetch dynamically imported module/i, // Chrome, Edge
  /error loading dynamically imported module/i, // Firefox
  /importing a module script failed/i, // Safari
  /unable to preload css/i, // Vite, a stylesheet that went with it
  /chunkloaderror/i,
];

export function isStaleChunkError(error: unknown): boolean {
  if (!error) return false;
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return STALE_PATTERNS.some((pattern) => pattern.test(text));
}

/** The same error, or one that says to refresh when the page's code is out of date. */
export function explainStaleChunk(error: unknown): unknown {
  return isStaleChunkError(error) ? new Error(STALE_APP_MESSAGE, { cause: error }) : error;
}

/** Run a dynamic import, explaining a missing file in plain words. */
export async function importFresh<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    throw explainStaleChunk(error);
  }
}

let warming: Promise<void> | null = null;

/**
 * Load the PDF code in the background, once per page. A module that loaded
 * once is served from memory on every later import, so a deploy after this
 * cannot take it away. Failures are ignored here: the button that needs the
 * code will report them when it is pressed.
 */
export function warmPdfModules(): void {
  if (warming || typeof window === "undefined") return;
  warming = new Promise<void>((resolve) => {
    const start = () => {
      Promise.allSettled([
        import("@react-pdf/renderer"),
        import("./generateFormPdf"),
        import("./pdfStyle").then(({ pdfDocumentFor, DEFAULT_PDF_STYLE }) => pdfDocumentFor(DEFAULT_PDF_STYLE)),
      ]).then(() => resolve());
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    if (idle) idle(start, { timeout: 5000 });
    else window.setTimeout(start, 2000);
  });
}
