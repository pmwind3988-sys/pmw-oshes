import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildXlsxTable, columnWidth, xlsxValue } from "./xlsxTable";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("xlsxTable", () => {
  it("types numbers, keeps leading zeros and drops the formula guard", () => {
    expect(xlsxValue("12.5")).toBe(12.5);
    expect(xlsxValue("0123")).toBe("0123");
    expect(xlsxValue("'=SUM(A1)")).toBe("=SUM(A1)");
  });

  it("sizes a column to its longest line, within bounds", () => {
    expect(columnWidth("Ref", ["PTW-0001"])).toBe(10);
    expect(columnWidth("Notes", ["x".repeat(200)])).toBe(60);
  });

  it("writes every column as one table, with pictures as images", async () => {
    const blob = await buildXlsxTable(
      ["Reference", "Count", "Remarks", "Signature", "Count"],
      [["PTW-1", "3", "line one\nline two", PNG, "4"]],
    );
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await blob.arrayBuffer());
    const sheet = book.worksheets[0];
    expect(sheet.getRow(1).values).toEqual([undefined, "Reference", "Count", "Remarks", "Signature", "Count (2)"]);
    expect(sheet.getCell("B2").value).toBe(3);
    expect(sheet.getImages()).toHaveLength(1);
    expect(sheet.getRow(2).height).toBeGreaterThanOrEqual(60);
  });
});
