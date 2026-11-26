import { CVEntrySchema, type CVEntry, type MasterCV } from "@shipnote/shared";
import { mergeCV } from "./cvMerge";

/**
 * How the CV is put together, shared by the PDF route, the "Add to my CV" action and the CV page preview, so what you
 * see before downloading is exactly what the PDF contains: the saved master CV, plus each accepted project's CURRENT
 * bullets (read at render time, so editing a project's bullets updates the CV too).
 */
export interface ProjectCv { id: string; name?: string; cv_entry: unknown }

export interface BuiltCv {
  cv: MasterCV;
  /** Names of the project entries that were added, in the order they appear. */
  added: string[];
  /** Accepted ids whose project no longer exists. */
  missing: string[];
}

export function buildCv(master: MasterCV, acceptedIds: string[], projects: ProjectCv[]): BuiltCv {
  const entries: CVEntry[] = [];
  const missing: string[] = [];
  for (const id of acceptedIds) {
    const p = projects.find((x) => x.id === id);
    if (!p) { missing.push(id); continue; }
    entries.push(CVEntrySchema.parse(p.cv_entry));
  }
  return { cv: mergeCV(master, entries), added: entries.map((e) => e.name), missing };
}

/** Add a project to the accepted list (at the end), without duplicates. */
export const addAccepted = (accepted: string[], id: string): string[] => (accepted.includes(id) ? accepted : [...accepted, id]);
export const removeAccepted = (accepted: string[], id: string): string[] => accepted.filter((x) => x !== id);

const pad = (n: number) => String(n).padStart(2, "0");

/** A different file name every minute (cv-2026-11-25-2210.pdf), so a download can never be mistaken for an older one. */
export function pdfFilename(now: Date): string {
  return `cv-${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}.pdf`;
}
