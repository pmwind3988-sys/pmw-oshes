import { describe, expect, it } from "vitest";
import { exportFileName, guardhouseCsv } from "./export";

const BOM = String.fromCharCode(0xfeff);

describe("guardhouseCsv", () => {
  it("starts with the BOM so Excel reads Malay text as UTF-8", () => {
    expect(guardhouseCsv(["Nama"], [["Ali"]]).startsWith(BOM)).toBe(true);
  });

  it("writes the header and rows as quoted CSV lines ending in CRLF", () => {
    expect(guardhouseCsv(["Nama", "Lokasi"], [["Ali", "F3"]])).toBe(`${BOM}"Nama","Lokasi"\r\n"Ali","F3"\r\n`);
  });

  it("doubles embedded quotes", () => {
    expect(guardhouseCsv(["Nama"], [['Ali "Abu" Bakar']])).toContain('"Ali ""Abu"" Bakar"');
  });

  it("writes a signature picture as Ada", () => {
    const csv = guardhouseCsv(["Tandatangan"], [["data:image/png;base64,iVBORw0KGgo="]]);
    expect(csv).toContain('"Ada"');
    expect(csv).not.toContain("base64");
  });

  it("keeps a typed formula as text, but not a phone number", () => {
    const csv = guardhouseCsv(["Nama", "Tel"], [["=HYPERLINK(\"x\")", "+6012-3456789"]]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"+6012-3456789"');
  });
});

describe("exportFileName", () => {
  it("names a visitor export for every gate", () => {
    expect(exportFileName("visitor", "all", "2026-12-01", "2026-12-04", "csv")).toBe(
      "rekod-pelawat-semua-2026-12-01-2026-12-04.csv",
    );
  });

  it("names a contractor export for one gate", () => {
    expect(exportFileName("contractor", "f3", "2026-12-01", "2026-12-04", "xlsx")).toBe(
      "rekod-kenderaan-f3-2026-12-01-2026-12-04.xlsx",
    );
  });
});
