import { createContext, useContext } from 'react';
import { LIMITS, type FeedbackError, type FeedbackKind, type FeedbackVisit } from '@chores/shared';

/**
 * What happened before someone reports a problem: the last few screens they
 * visited and errors the app showed them. Kept for this browser tab only, in
 * session storage, so it survives a reload and goes when the tab closes. It
 * leaves the device only when the person sends a report and chooses to
 * include it.
 */
export interface Trail {
  visits: FeedbackVisit[];
  errors: FeedbackError[];
}

const KEY = 'chores.trail';
// What a report can carry is all that is worth keeping.
const MAX = LIMITS.feedbackTrail;

let memory: Trail = { visits: [], errors: [] };

function load(): Trail {
  try {
    // The tab's storage is the record whenever there is one.
    const raw = sessionStorage.getItem(KEY);
    memory = raw ? (JSON.parse(raw) as Trail) : { visits: [], errors: [] };
  } catch {
    // Storage can be missing or blocked; the trail then lasts until a reload.
  }
  return memory;
}

function save(trail: Trail): void {
  memory = trail;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    // As above.
  }
}

const now = () => new Date().toISOString();
const here = () => window.location.pathname;

/** Records arriving at a screen. Its title follows once the screen has one. */
export function recordVisit(path: string): void {
  const trail = load();
  if (trail.visits.at(-1)?.path === path) return;
  save({ ...trail, visits: [...trail.visits, { at: now(), path, title: null }].slice(-MAX) });
}

/**
 * Gives the current screen its title, as the page heading names it. A heading
 * can show before the visit is recorded, so it records the visit too.
 */
export function recordTitle(title: string): void {
  const trail = load();
  const last = trail.visits.at(-1);
  const path = here();
  if (last?.path !== path) {
    save({ ...trail, visits: [...trail.visits, { at: now(), path, title }].slice(-MAX) });
  } else if (last.title !== title) {
    save({ ...trail, visits: [...trail.visits.slice(0, -1), { ...last, title }] });
  }
}

/** Records an error the app showed. The same message on the same screen counts once. */
export function recordError(message: string): void {
  const trail = load();
  const path = here();
  const last = trail.errors.at(-1);
  if (last && last.message === message && last.path === path) return;
  save({ ...trail, errors: [...trail.errors, { at: now(), path, message }].slice(-MAX) });
}

export function readTrail(): Trail {
  return load();
}

/** Opening the report form: what kind of feedback, and the error that prompted it. */
export interface ReportRequest {
  kind?: FeedbackKind;
  /** The error the person pressed "Report this" on. */
  error?: string;
}

export type OpenReport = (request?: ReportRequest) => void;

/**
 * Opens the report form, for components inside the signed-in app. Null
 * elsewhere, such as on the sign-in page, where there is nobody to send it.
 */
export const ReportContext = createContext<OpenReport | null>(null);

export function useReport(): OpenReport | null {
  return useContext(ReportContext);
}

// The toasts sit outside the signed-in app, so they reach the form this way.
let reporter: OpenReport | null = null;

export function setReporter(open: OpenReport | null): void {
  reporter = open;
}

export function currentReporter(): OpenReport | null {
  return reporter;
}
