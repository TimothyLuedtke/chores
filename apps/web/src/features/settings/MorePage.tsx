import { Link } from 'react-router';
import { ChevronRight, LogOut } from 'lucide-react';
import { useHouseholdLists, useSession } from '@/lib/data';
import { Avatar } from '@/components/Avatar';
import { Page, PageHeader } from '@/components/Page';
import { FeedbackBadge, OTHER_APP, SETUP_NAV, VIEW_NAV, useSignOut } from '@/app/AppShell';
import { useApp } from '@/app/appHead';

const DESCRIPTIONS: Record<string, string> = {
  '/projects': 'One-off projects, their steps, and the time they take',
  '/': 'The household’s chores',
  '/areas': 'How each part of the home is doing',
  '/tags': 'Chores to do in one go',
  '/as-needed': 'Chores with no schedule',
  '/lists': 'Areas, tags, and presets',
  '/household': 'Members, invites, and the fair split',
  '/feedback': 'Suggestions, notes, and problems to report',
  '/settings': 'Your name, password, away dates, and Google Calendar',
};

/**
 * The rest of the app, for a phone: everything that does not fit in the tab
 * bar, and the way to the other app. Chores and Projects each have one.
 */
export function MorePage() {
  const app = useApp();
  const { member, household, user } = useSession();
  const { members } = useHouseholdLists();
  const signOut = useSignOut();

  const group = (items: typeof VIEW_NAV) => (
    <ul className="border-t-2 border-ink">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <li key={item.to}>
            <Link
              to={item.to}
              className="flex min-h-16 items-center gap-3.5 border-b border-line py-2 hover:bg-sunken"
            >
              <span
                className={
                  app === 'Projects'
                    ? 'inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-celadon-wash text-celadon'
                    : 'inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-cobalt-wash text-cobalt'
                }
              >
                <Icon aria-hidden size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{item.label}</span>
                <span className="block text-sm text-ink-soft">{DESCRIPTIONS[item.to]}</span>
              </span>
              {item.to === '/feedback' ? <FeedbackBadge className="shrink-0" /> : null}
              <ChevronRight aria-hidden size={18} className="shrink-0 text-ink-faint" />
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <Page>
      <PageHeader title="More" />
      <div className="mb-7 flex items-center gap-3">
        <Avatar member={member} members={members.length ? members : [member]} size="lg" />
        <div className="min-w-0">
          <p className="truncate font-semibold">{member.displayName}</p>
          <p className="truncate text-sm text-ink-soft">
            {household.name}
            <span className="ml-3 text-ink-faint">{user.email}</span>
          </p>
        </div>
      </div>
      <nav aria-label="More" className="flex flex-col gap-7">
        {group([OTHER_APP[app]])}
        {app === 'Chores' ? group(VIEW_NAV) : null}
        {group(SETUP_NAV)}
      </nav>
      <button
        type="button"
        onClick={() => signOut.mutate()}
        disabled={signOut.isPending}
        className="mt-7 inline-flex h-11 items-center gap-2 rounded-md pr-3 font-semibold text-ink-soft hover:text-ink"
      >
        <LogOut aria-hidden size={18} />
        Sign out
      </button>
    </Page>
  );
}
