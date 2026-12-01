import { appBaseUrl } from "../../config/appBaseUrl";
import { generateQrWithLogo } from "../qrWithLogo";
import { TOOLBOX_PATH } from "./config";

export function toolboxFormUrl(baseUrl: string = appBaseUrl()): string {
  return `${baseUrl.replace(/\/+$/, "")}${TOOLBOX_PATH}`;
}

const escape = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A4 poster: PMW logo on top, the form's title, and a large QR in the middle. */
export function toolboxPosterHtml(qrDataUrl: string, logoUrl: string, formUrl: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Toolbox Form — QR poster</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  body { font-family: "Barlow", system-ui, sans-serif; text-align: center; color: #0c0e14; margin: 0; }
  .logo { height: 26mm; margin-top: 6mm; }
  .kicker { font-size: 13pt; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: #00658e; margin-top: 6mm; }
  h1 { font-family: "Barlow Condensed", "Barlow", system-ui, sans-serif; font-size: 58pt; line-height: 1; margin: 2mm 0 0; color: #2b2870; }
  .ms { font-size: 20pt; color: #343b4b; margin: 3mm 0 0; }
  .qr { margin: 10mm auto 0; padding: 6mm; border: 1mm solid #2b2870; border-radius: 4mm; display: inline-block; }
  .qr img { width: 125mm; height: 125mm; display: block; }
  .how { font-size: 17pt; margin-top: 6mm; color: #343b4b; }
  .url { font-size: 9pt; color: #6b7484; margin-top: 5mm; word-break: break-all; }
</style></head><body>
  <img class="logo" src="${escape(logoUrl)}" alt="PMW">
  <div class="kicker">PMW OSHES</div>
  <h1>TOOLBOX FORM</h1>
  <p class="ms">Borang Toolbox</p>
  <div class="qr"><img src="${qrDataUrl}" alt="QR code"></div>
  <div class="how">Imbas untuk rekod toolbox · Scan to log your toolbox</div>
  <div class="url">${escape(formUrl)}</div>
</body></html>`;
}

export async function printToolboxPoster(): Promise<void> {
  const formUrl = toolboxFormUrl();
  const qr = await generateQrWithLogo(formUrl, { width: 1400, logoUrl: "/logo-128.png" });
  const win = window.open("", "_blank", "width=820,height=1100");
  if (!win) throw new Error("Allow pop-ups for this site to print the poster.");
  win.document.write(toolboxPosterHtml(qr, `${window.location.origin}/logo.png`, formUrl));
  win.document.close();
  win.onload = () => win.print();
}
