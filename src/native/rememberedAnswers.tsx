/**
 * Remembered answers — kept on this device only.
 *
 * After a form is sent, the plain text typed into it (contractor names, work
 * locations…) is saved in this browser's own storage, so the next time the same
 * person opens the same form on the same phone those entries come back as
 * tap-to-fill suggestions. Nothing here is ever sent to the server, and anything
 * that looks like an ID number, password, email or phone number is never kept.
 *
 * Storage can be missing (private window, blocked site data), so every read and
 * write is wrapped and simply does nothing when it fails.
 */

import { createContext, useContext, useMemo, useState } from "react";
import type { NativeElement } from "./schema";

const PREFIX = "oshes:remembered:";
export const MAX_PER_FIELD = 10;

/** Field names whose answers must never be kept, even on the device. */
const SENSITIVE = /(^|[^a-z])(ic|nric|mykad|passport|password|passcode|pin|ssn|email|e-mail|phone|mobile|tel|contact ?no|card|account|bank)([^a-z]|$)/i;

type Store = Record<string, string[]>;

function storageKey(formId: string): string {
  return PREFIX + formId;
}

function read(formId: string): Store {
  try {
    const raw = window.localStorage.getItem(storageKey(formId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function write(formId: string, store: Store): void {
  try {
    if (Object.keys(store).length === 0) window.localStorage.removeItem(storageKey(formId));
    else window.localStorage.setItem(storageKey(formId), JSON.stringify(store));
  } catch {
    /* storage unavailable: remembering is a convenience, never required */
  }
}

/**
 * Only the Permit To Work remembers answers: the form a supervisor fills over
 * and over with the same contractors. Recognised the way the portal does, by
 * its name or its PTW code / slug.
 */
export function isPermitToWorkForm(...names: (string | undefined | null)[]): boolean {
  return names.some((n) => !!n && (/permit\s*to\s*work/i.test(n) || /^ptw([^a-z]|$)/i.test(n.trim())));
}

export function isRememberable(name: string, title = ""): boolean {
  return !SENSITIVE.test(name.replace(/[_.]/g, " ")) && !SENSITIVE.test(title);
}

function isTextField(el: NativeElement): boolean {
  return el.kind === "text" && el.inputType === "text" && isRememberable(el.name, el.title);
}

/** Text answers in `data`, as `[fieldKey, value]` pairs. Tables use `table.column`. */
export function harvest(elements: NativeElement[], data: Record<string, unknown>): [string, string][] {
  const out: [string, string][] = [];
  const push = (key: string, v: unknown) => {
    if (typeof v === "string" && v.trim()) out.push([key, v.trim()]);
  };
  for (const el of elements) {
    if (el.kind === "section") {
      out.push(...harvest(el.elements, data));
    } else if (el.kind === "repeater") {
      const rows = data[el.name];
      if (Array.isArray(rows)) {
        for (const row of rows) if (row && typeof row === "object") out.push(...harvest(el.elements, row as Record<string, unknown>));
      }
    } else if (el.kind === "table") {
      const rows = data[el.name];
      if (!Array.isArray(rows)) continue;
      for (const col of el.columns) {
        if (col.cellType !== "text" || !isRememberable(col.name, col.title)) continue;
        for (const row of rows) if (row && typeof row === "object") push(`${el.name}.${col.name}`, (row as Record<string, unknown>)[col.name]);
      }
    } else if (isTextField(el)) {
      push(el.name, data[el.name]);
    }
  }
  return out;
}

/** Saves a sent form's text answers, newest first, de-duplicated, capped per field. */
export function rememberAnswers(formId: string, elements: NativeElement[], data: Record<string, unknown>): void {
  const pairs = harvest(elements, data);
  if (!formId || pairs.length === 0) return;
  const store = read(formId);
  for (const [key, value] of pairs.reverse()) {
    const list = (store[key] ?? []).filter((v) => v.toLowerCase() !== value.toLowerCase());
    store[key] = [value, ...list].slice(0, MAX_PER_FIELD);
  }
  write(formId, store);
}

export function recallAnswers(formId: string, key: string): string[] {
  const list = read(formId)[key];
  return Array.isArray(list) ? list.filter((v) => typeof v === "string") : [];
}

export function forgetAnswer(formId: string, key: string, value: string): void {
  const store = read(formId);
  const list = (store[key] ?? []).filter((v) => v !== value);
  if (list.length) store[key] = list;
  else delete store[key];
  write(formId, store);
}

// ── React wiring ────────────────────────────────────────────────────────────

interface Remembered {
  suggestions: (key: string) => string[];
  forget: (key: string, value: string) => void;
}

const Ctx = createContext<Remembered | null>(null);

/** Only the live form wraps itself in this; previews and approvals show no suggestions. */
export function RememberedAnswersProvider({ formId, children }: { formId: string; children: React.ReactNode }) {
  const [version, setVersion] = useState(0);
  const value = useMemo<Remembered>(
    () => ({
      suggestions: (key) => recallAnswers(formId, key),
      forget: (key, v) => {
        forgetAnswer(formId, key, v);
        setVersion((n) => n + 1);
      },
    }),
    // `version` re-creates the value so every field re-reads after a forget.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [formId, version],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRememberedAnswers(): Remembered | null {
  return useContext(Ctx);
}

/** Up to `limit` remembered values that match what is typed, minus the exact current value. */
export function matchSuggestions(all: string[], typed: string, limit = 5): string[] {
  const q = typed.trim().toLowerCase();
  return all.filter((v) => v.toLowerCase() !== q && (!q || v.toLowerCase().includes(q))).slice(0, limit);
}
