/**
 * Toolbox Form — names, words and on-device memory for the browser.
 *
 * The form is built in the form builder (title "Toolbox Form", no approval
 * layers, public) with the question names in TOOLBOX_FIELDS. This app adds the
 * extras the builder does not have: a language choice, answers remembered on
 * the worker's phone, and a toolbox type that OSHES sets and the worker cannot
 * change. Server half: `api/_utils/toolbox.ts` — keep the names in step.
 */

export const TOOLBOX_FORM_TITLE = "Toolbox Form";
export const TOOLBOX_TYPES_LIST = "Toolbox Types";
export const TOOLBOX_FACTORIES = ["F1", "F2", "F3", "F4", "F5"] as const;
export const TOOLBOX_PATH = "/toolbox";

export const TOOLBOX_FIELDS = {
  fullName: "FullName",
  passportNo: "PassportNo",
  icNumber: "ICNumber",
  factory: "Factory",
  toolboxType: "ToolboxType",
  signature: "Signature",
} as const;

export type ToolboxLang = "ms" | "en";

export interface RememberedWorker {
  fullName: string;
  passportNo: string;
  icNumber: string;
}

const LANG_KEY = "oshes.toolbox.lang";
const WORKER_KEY = "oshes.toolbox.worker";

export function readLang(): ToolboxLang | null {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === "ms" || v === "en" ? v : null;
  } catch {
    return null;
  }
}

export function saveLang(lang: ToolboxLang | null): void {
  try {
    if (lang) localStorage.setItem(LANG_KEY, lang);
    else localStorage.removeItem(LANG_KEY);
  } catch {
    /* private mode: the choice just isn't remembered */
  }
}

export function readWorker(): RememberedWorker | null {
  try {
    const raw = localStorage.getItem(WORKER_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<RememberedWorker>;
    const worker = {
      fullName: typeof v.fullName === "string" ? v.fullName : "",
      passportNo: typeof v.passportNo === "string" ? v.passportNo : "",
      icNumber: typeof v.icNumber === "string" ? v.icNumber : "",
    };
    return worker.fullName || worker.passportNo || worker.icNumber ? worker : null;
  } catch {
    return null;
  }
}

/** Only name, passport and IC are kept — never the factory, type or signature. */
export function saveWorker(worker: RememberedWorker | null): void {
  try {
    if (worker) localStorage.setItem(WORKER_KEY, JSON.stringify(worker));
    else localStorage.removeItem(WORKER_KEY);
  } catch {
    /* ignore */
  }
}

/** dd/mm/yyyy h:mm AM in Malaysia time, whatever the device's zone. */
export function formatToolboxDateTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const myt = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const dd = String(myt.getUTCDate()).padStart(2, "0");
  const mm = String(myt.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = myt.getUTCFullYear();
  const h24 = myt.getUTCHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const min = String(myt.getUTCMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${h12}:${min} ${h24 < 12 ? "AM" : "PM"}`;
}

const EN = {
    title: "Toolbox Form",
    intro: "Log the toolbox you’re taking out. Takes under a minute.",
    switchLang: "EN · BM",
    remembered: "Filled in from your last visit on this device.",
    forget: "Not you? Clear",
    toolboxType: "Toolbox type",
    toolboxTypeHint: "Set by OSHES for this toolbox. You can’t change it.",
    fullName: "Full name",
    passportNo: "Passport no.",
    icNumber: "IC number",
    optional: "Optional",
    factory: "Factory",
    signature: "Signature",
    tapToSign: "Tap to sign",
    signedTapAgain: "Signed · tap to re-sign",
    signHere: "Sign here",
    signHint: "Sign with your finger inside the box",
    clear: "Clear",
    cancel: "Cancel",
    saveClose: "Save & close",
    close: "Close",
    consent: "I agree to the Privacy Notice and to OSHES keeping this record.",
    privacy: "Privacy notice",
    memoryNote: "Your name, passport and IC number are saved on this device to fill in next time. Only OSHES can see what you submit.",
    submit: "Submit",
    submitting: "Submitting…",
    keepOpen: "Please keep this page open.",
    failedTitle: "Couldn’t submit",
    failedBody: "No connection, or the server didn’t answer. Your answers are still here — nothing was lost.",
    tryAgain: "Try again",
    backToForm: "Back to form",
    needName: "Enter your full name.",
    needFactory: "Choose your factory.",
    needSign: "Please sign before submitting.",
    needConsent: "Tick the box to agree to the Privacy Notice.",
    doneBadge: "Submitted",
    doneTitle: "Toolbox use logged",
    name: "Name",
    toolbox: "Toolbox",
    time: "Time",
    savedNote: "Your details are saved on this phone, so next time you only pick your factory and sign.",
    closeNow: "You can close this page now.",
    loading: "Opening the toolbox form…",
    notReadyTitle: "Not open yet",
    notReadyBody: "OSHES hasn’t set up the toolbox form yet. Please ask OSHES.",
    loadFailed: "Couldn’t open the form. Check your connection and try again.",
};

export type ToolboxText = Record<keyof typeof EN, string>;

const MS: ToolboxText = {
    title: "Borang Toolbox",
    intro: "Rekod toolbox yang anda ambil. Kurang dari seminit.",
    switchLang: "BM · EN",
    remembered: "Diisi daripada lawatan terakhir anda pada peranti ini.",
    forget: "Bukan anda? Kosongkan",
    toolboxType: "Jenis toolbox",
    toolboxTypeHint: "Ditetapkan oleh OSHES. Tidak boleh diubah.",
    fullName: "Nama penuh",
    passportNo: "No. pasport",
    icNumber: "No. kad pengenalan",
    optional: "Pilihan",
    factory: "Kilang",
    signature: "Tandatangan",
    tapToSign: "Tekan untuk tandatangan",
    signedTapAgain: "Sudah ditandatangani · tekan untuk tandatangan semula",
    signHere: "Tandatangan di sini",
    signHint: "Tandatangan dengan jari anda di dalam kotak",
    clear: "Padam",
    cancel: "Batal",
    saveClose: "Simpan & tutup",
    close: "Tutup",
    consent: "Saya bersetuju dengan Notis Privasi dan OSHES menyimpan rekod ini.",
    privacy: "Notis privasi",
    memoryNote: "Nama, no. pasport dan no. kad pengenalan anda disimpan pada peranti ini untuk diisi semula. Hanya OSHES boleh melihat apa yang anda hantar.",
    submit: "Hantar",
    submitting: "Sedang menghantar…",
    keepOpen: "Sila jangan tutup halaman ini.",
    failedTitle: "Tidak dapat dihantar",
    failedBody: "Tiada sambungan atau pelayan tidak menjawab. Jawapan anda masih ada — tiada yang hilang.",
    tryAgain: "Cuba lagi",
    backToForm: "Kembali ke borang",
    needName: "Masukkan nama penuh anda.",
    needFactory: "Pilih kilang anda.",
    needSign: "Sila tandatangan sebelum menghantar.",
    needConsent: "Tandakan kotak untuk bersetuju dengan Notis Privasi.",
    doneBadge: "Berjaya dihantar",
    doneTitle: "Penggunaan toolbox direkodkan",
    name: "Nama",
    toolbox: "Toolbox",
    time: "Masa",
    savedNote: "Butiran anda disimpan pada telefon ini, jadi lain kali anda hanya perlu pilih kilang dan tandatangan.",
    closeNow: "Anda boleh tutup halaman ini sekarang.",
    loading: "Membuka borang toolbox…",
    notReadyTitle: "Belum dibuka",
    notReadyBody: "OSHES belum menyediakan borang toolbox. Sila hubungi OSHES.",
    loadFailed: "Tidak dapat membuka borang. Semak sambungan anda dan cuba lagi.",
};

export const TOOLBOX_TEXT: Record<ToolboxLang, ToolboxText> = { en: EN, ms: MS };
