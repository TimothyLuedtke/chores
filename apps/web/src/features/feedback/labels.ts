import { Bug, Lightbulb, NotebookPen } from 'lucide-react';
import type { FeedbackApp, FeedbackKind, FeedbackStatus, FeedbackVisit } from '@chores/shared';
import { APP } from '@/app/appHead';

/** The app this page is, whose feedback it lists and sends. Each app keeps its own. */
export const FEEDBACK_APP: FeedbackApp = APP === 'Projects' ? 'PROJECTS' : 'CHORES';

export const KINDS: Record<FeedbackKind, { label: string; Icon: typeof Bug }> = {
  SUGGESTION: { label: 'Suggestion', Icon: Lightbulb },
  PROBLEM: { label: 'Something’s not working', Icon: Bug },
  NOTE: { label: 'Note', Icon: NotebookPen },
};

export const STATUSES: Record<FeedbackStatus, string> = {
  NEW: 'New',
  PLANNED: 'Planned',
  DONE: 'Done',
  WONT_DO: 'Won’t do',
};

export const isOpenStatus = (status: FeedbackStatus) => status === 'NEW' || status === 'PLANNED';

/** The screens someone went through, by their titles: "Today → Vacuum → Feedback". */
export function describeVisits(visits: FeedbackVisit[]): string {
  return visits.map((visit) => visit.title ?? visit.path).join(' → ');
}

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** "3:12 PM", for the errors listed in a report. */
export function timeOf(iso: string): string {
  return time.format(new Date(iso));
}
