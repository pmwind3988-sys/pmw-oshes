/**
 * A line of text under one question, supplied by the host page.
 *
 * The engine knows nothing about what the line says — the live form uses it to
 * show a permit's end date under "No of Days", but that knowledge stays in the
 * page. A question with no note draws exactly as before.
 */

import { createContext, useContext } from "react";
import type { ReactNode } from "react";

/** Name of a question → what to show under its input. */
export type FieldNotes = Record<string, ReactNode>;

const NotesCtx = createContext<FieldNotes>({});

export function FieldNotesProvider({ notes, children }: { notes: FieldNotes; children: ReactNode }) {
  return <NotesCtx.Provider value={notes}>{children}</NotesCtx.Provider>;
}

export function useFieldNote(name: string): ReactNode {
  return useContext(NotesCtx)[name] ?? null;
}
