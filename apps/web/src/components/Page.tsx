import { useEffect, useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useApp } from '@/app/appHead';
import { ChevronLeft, CircleAlert } from 'lucide-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ApiError, errorMessage } from '@/lib/apiClient';
import { recordError, recordTitle, useReport } from '@/lib/trail';
import { cn } from '@/lib/cn';
import { BrandMark, ProjectsMark } from './Brand';
import { Button } from './Button';

/** The frame every signed-in screen sits in. `wide` suits tables and the calendar. */
export function Page({
  children,
  wide = false,
  className,
}: {
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'mx-auto w-full px-4 pt-5 pb-10 sm:px-6 lg:px-10 lg:pt-9',
        wide ? 'max-w-6xl' : 'max-w-3xl',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  lead,
  back,
  actions,
  brandOnPhone = false,
}: {
  title: string;
  /** A line under the title. */
  lead?: ReactNode;
  /** Where the back link goes, and what it says. */
  back?: { to: string; label: string; phoneOnly?: boolean };
  actions?: ReactNode;
  /** On a phone, the app's mark stands in for the title, leaving room for the actions. */
  brandOnPhone?: boolean;
}) {
  const app = useApp();
  useEffect(() => {
    document.title = `${title} – ${app}`;
    recordTitle(title);
  }, [title, app]);

  return (
    <header className="mb-6">
      {back ? (
        <Link
          to={back.to}
          className={cn(
            '-ml-1.5 mb-1 inline-flex h-9 items-center gap-0.5 rounded-md pr-2 text-sm font-medium text-ink-soft hover:text-ink',
            // On a wide screen the side rail already leads everywhere "More" does.
            back.phoneOnly && 'lg:hidden',
          )}
        >
          <ChevronLeft aria-hidden size={18} />
          {back.label}
        </Link>
      ) : null}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl sm:text-3xl">
            {brandOnPhone ? (
              <>
                <span className="sm:hidden">
                  {app === 'Projects' ? (
                    <ProjectsMark size={40} className="block" />
                  ) : (
                    <BrandMark size={40} className="block" />
                  )}
                  <span className="sr-only">{title}</span>
                </span>
                <span className="hidden sm:inline">{title}</span>
              </>
            ) : (
              title
            )}
          </h1>
          {lead ? <p className="mt-1 text-ink-soft">{lead}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}

/** A titled part of a page, with a rule above it. */
export function Section({
  title,
  aside,
  children,
  className,
  id,
}: {
  title: string;
  /** For linking straight to the section. */
  id?: string;
  /** Shown at the right of the heading: a count, or a small action. */
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const headingId = useId();
  return (
    <section id={id} aria-labelledby={headingId} className={cn('mt-8 first:mt-0', className)}>
      <div className="flex items-baseline justify-between gap-3 border-b-2 border-ink pb-1.5">
        <h2 id={headingId} className="text-lg">
          {title}
        </h2>
        {aside ? <div className="shrink-0 text-sm text-ink-soft">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** What a list shows when it has nothing in it: what that means, and what to do. */
export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="py-8">
      <p className="font-semibold">{title}</p>
      {children ? <p className="mt-1 max-w-prose text-ink-soft">{children}</p> : null}
      {action ? <div className="mt-4 flex flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

/** A form's own complaint, such as a missing name, is not a fault worth reporting. */
const isFault = (error: unknown) =>
  !(error instanceof ApiError && error.code === 'VALIDATION_FAILED');

export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = errorMessage(error);
  const report = useReport();
  const fault = isFault(error);

  // Remembered, so a problem report can say what went wrong and where.
  useEffect(() => {
    if (fault) recordError(message);
  }, [fault, message]);

  return (
    <div
      role="alert"
      className="my-4 flex items-start gap-3 rounded-md border border-iron/40 bg-iron-wash p-3 text-iron"
    >
      <CircleAlert aria-hidden size={20} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{message}</p>
        {onRetry || (report && fault) ? (
          <div className="mt-1 -ml-3 flex flex-wrap gap-1">
            {onRetry ? (
              <Button
                variant="quiet"
                size="sm"
                className="text-iron hover:bg-iron/10"
                onClick={onRetry}
              >
                Try again
              </Button>
            ) : null}
            {report && fault ? (
              <Button
                variant="quiet"
                size="sm"
                className="text-iron hover:bg-iron/10"
                onClick={() => report({ kind: 'PROBLEM', error: message })}
              >
                Report this
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Grey bars standing in for rows that are on their way. */
export function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="animate-fade">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-line py-3.5">
          <div className="size-8 rounded-full bg-sunken" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 rounded bg-sunken" style={{ width: `${62 - i * 9}%` }} />
            <div className="h-3 w-1/4 rounded bg-sunken" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Renders a query: rows while it loads, a note if it failed, the content once it has data. */
export function Loaded<T>({
  query,
  children,
  rows,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
  rows?: number;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isError) return <ErrorNote error={query.error} onRetry={() => void query.refetch()} />;
  return <LoadingRows rows={rows} />;
}
