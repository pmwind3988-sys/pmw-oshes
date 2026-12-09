/**
 * pdfStyle.ts — the printed layout every PDF is drawn with.
 *
 * There is one layout: the summary card, journey strip, sign-off cards, page
 * footers and a QR code to the live record (FormPdfDocumentSoft.tsx). The
 * original "classic" layout was removed; submissions, approvals, automatic
 * rebuilds and downloads all print this one.
 */
import type { PdfFormData } from "./pdfTypes";
import { appBaseUrl } from "../config/appBaseUrl";

/** The document component, loaded only when a PDF is drawn. */
export async function loadPdfDocument(): Promise<typeof import("./FormPdfDocumentSoft").default> {
  return (await import("./FormPdfDocumentSoft")).default;
}

/** Where a printed record's QR code points: the public, sign-in-free tracking page. */
export function trackingUrl(reference: string): string {
  return `${appBaseUrl()}/track?ref=${encodeURIComponent(reference)}`;
}

/**
 * Give the PDF its QR code. Only a record with a reference number has
 * something to point at, so unreferenced forms print without one. A QR that
 * cannot be made is left out rather than failing the PDF.
 */
export async function preparePdf(data: PdfFormData): Promise<void> {
  if (data.qrDataUrl || !data.meta.referenceNo) return;
  try {
    const QRCode = (await import("qrcode")).default;
    data.qrDataUrl = await QRCode.toDataURL(trackingUrl(data.meta.referenceNo), { margin: 0, width: 240, errorCorrectionLevel: "M" });
  } catch {
    // The permit still prints; the reference on every page is the fallback.
  }
}
