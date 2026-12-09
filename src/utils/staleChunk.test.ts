import { describe, expect, it } from "vitest";
import { STALE_APP_MESSAGE, explainStaleChunk, importFresh, isStaleChunkError } from "./staleChunk";

describe("staleChunk", () => {
  it("recognises each browser's missing-module wording", () => {
    expect(isStaleChunkError(new TypeError("Failed to fetch dynamically imported module: https://x/assets/react-pdf.browser-BozdcKpM.js"))).toBe(true);
    expect(isStaleChunkError(new TypeError("error loading dynamically imported module"))).toBe(true);
    expect(isStaleChunkError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isStaleChunkError(new Error("Unable to preload CSS for /assets/a.css"))).toBe(true);
  });

  it("leaves other errors alone", () => {
    const other = new Error("SharePoint said 403");
    expect(isStaleChunkError(other)).toBe(false);
    expect(explainStaleChunk(other)).toBe(other);
  });

  it("tells the person to refresh when the code is out of date", async () => {
    await expect(importFresh(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module: x")))).rejects.toThrow(STALE_APP_MESSAGE);
  });
});
