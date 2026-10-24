import { useEffect, type ReactNode } from 'react';
import { APP } from '@/app/appHead';
import { Brand } from '@/components/Brand';
import { Dish } from '@/components/Dish';

/** The frame for the screens you see before signing in. */
export function AuthLayout({
  title,
  lead,
  children,
}: {
  title: string;
  lead?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} – ${APP}`;
  }, [title]);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 pt-10 pb-12 sm:pt-20">
      <Brand app={APP} />
      {/* The app's one idea, shown before a word is read: a dish fills as a chore comes due. */}
      <div aria-hidden className="mt-10 flex items-center gap-2.5">
        <Dish status="UPCOMING" urgency={0.08} size={30} />
        <Dish status="UPCOMING" urgency={0.3} size={30} />
        <Dish status="UPCOMING" urgency={0.55} size={30} />
        <Dish status="UPCOMING" urgency={0.8} size={30} />
        <Dish status="DUE_TODAY" urgency={1} size={30} />
        <Dish status="OVERDUE" urgency={1.4} size={30} />
      </div>
      <h1 className="mt-6 text-3xl">{title}</h1>
      {lead ? <p className="mt-2 text-ink-soft">{lead}</p> : null}
      <div className="mt-7">{children}</div>
    </div>
  );
}
