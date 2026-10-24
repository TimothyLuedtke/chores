import { useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Pencil, ShieldCheck, ShieldOff, UserMinus, UserPlus } from 'lucide-react';
import type {
  HouseholdDto,
  HouseholdInviteDto,
  IssuedLinkDto,
  MemberDto,
  UpdateMemberBody,
} from '@chores/shared';
import { ApiError, api, errorMessage } from '@/lib/apiClient';
import { useHouseholdLists, useIsAdmin, useMembers, useSession } from '@/lib/data';
import { formatTimestamp } from '@/lib/dates';
import { qk } from '@/lib/queryKeys';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { CopyLink } from '@/components/CopyLink';
import { TextField } from '@/components/Field';
import { Menu, type MenuItem } from '@/components/Menu';
import { ErrorNote, Loaded, Page, PageHeader, Section } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { TimezoneField } from '@/components/TimezoneField';
import { useToast } from '@/components/Toast';
import { invalidateChoreData } from '@/features/chores/mutations';
import { useOtherApp } from '@/app/AppShell';
import { useApp } from '@/app/appHead';

const linkTo = (path: string) => `${window.location.origin}${path}`;

/**
 * Chores and Projects are one household: the same members, invite link, name,
 * and time zone, whichever app they are changed in.
 */
function SharedNote() {
  const app = useApp();
  const other = useOtherApp(app);
  if (!other) return null;
  return (
    <p className="mb-6 max-w-prose rounded-md bg-sunken px-3 py-2 text-sm text-ink-soft">
      The same household as in {other.label}: its members, invite link, name, and time zone are
      shared, and everyone signs in to both apps with the same account.{' '}
      <a
        href={`${other.href.replace(/\/$/, '')}/household`}
        className="font-semibold text-ink underline underline-offset-4"
      >
        Open it in {other.label}
      </a>
    </p>
  );
}

function HouseholdSection() {
  const app = useApp();
  const { household } = useSession();
  const isAdmin = useIsAdmin();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(household.name);
  const [timezone, setTimezone] = useState(household.timezone);
  const save = useMutation({
    mutationFn: () => api.patch<HouseholdDto>('/household', { name: name.trim(), timezone }),
    onSuccess: () => {
      // A new time zone changes what "today" is, so everything is fetched again.
      void queryClient.invalidateQueries();
      toast({ message: 'Household saved' });
    },
  });
  const apiError = save.error instanceof ApiError ? save.error : null;
  const changed = name.trim() !== household.name || timezone !== household.timezone;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) save.mutate();
  };

  if (!isAdmin) {
    return (
      <Section title="Household">
        <dl className="mt-1">
          <div className="grid grid-cols-[7.5rem_1fr] gap-3 border-b border-line py-2.5">
            <dt className="text-sm text-ink-soft">Name</dt>
            <dd>{household.name}</dd>
          </div>
          <div className="grid grid-cols-[7.5rem_1fr] gap-3 border-b border-line py-2.5">
            <dt className="text-sm text-ink-soft">Time zone</dt>
            <dd>{household.timezone.replaceAll('_', ' ')}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-ink-soft">
          {app === 'Projects'
            ? 'An admin can change these and add members.'
            : 'An admin can change these, add members, and set the target split.'}
        </p>
      </Section>
    );
  }

  return (
    <Section title="Household">
      <form onSubmit={submit} className="mt-4 flex max-w-md flex-col gap-4" noValidate>
        <TextField
          label="Name"
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={!name.trim() ? 'Enter a name' : apiError?.fieldMessage('name')}
        />
        <TimezoneField
          value={timezone}
          onChange={setTimezone}
          error={apiError?.fieldMessage('timezone')}
        />
        {save.error && (apiError?.details.length ?? 0) === 0 ? (
          <ErrorNote error={save.error} />
        ) : null}
        <div>
          <Button type="submit" pending={save.isPending} disabled={!changed || !name.trim()}>
            Save household
          </Button>
        </div>
      </form>
    </Section>
  );
}

function RenameSheet({ member, onClose }: { member: MemberDto; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(member.displayName);
  const rename = useMutation({
    mutationFn: () => api.patch<MemberDto>(`/members/${member.id}`, { displayName: name.trim() }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.members });
      void queryClient.invalidateQueries({ queryKey: qk.me });
      onClose();
    },
  });
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()} title={`Rename ${member.displayName}`}>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) rename.mutate();
        }}
      >
        <TextField
          label="Name"
          autoFocus
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={!name.trim() ? 'Enter a name' : undefined}
        />
        {rename.error ? <ErrorNote error={rename.error} /> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" pending={rename.isPending}>
            Save name
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function IssuedLinkSheet({
  title,
  description,
  label,
  link,
  onClose,
}: {
  title: string;
  description: string;
  label: string;
  link: { url: string; expiresAt: string };
  onClose: () => void;
}) {
  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={description}
      footer={
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <CopyLink label={label} url={link.url} />
      <p className="mt-3 text-sm text-ink-soft">
        It works once, until {formatTimestamp(link.expiresAt)}. It is shown only now, so copy it
        before closing.
      </p>
    </Sheet>
  );
}

function MembersSection() {
  const app = useApp();
  const { member: me } = useSession();
  const isAdmin = useIsAdmin();
  const members = useMembers();
  const queryClient = useQueryClient();
  const toast = useToast();
  const fail = (error: unknown) => toast({ message: errorMessage(error), tone: 'error' });

  const [renaming, setRenaming] = useState<MemberDto | null>(null);
  const [resetLink, setResetLink] = useState<{
    member: MemberDto;
    url: string;
    expiresAt: string;
  } | null>(null);
  const [newName, setNewName] = useState('');

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: qk.members });
    void queryClient.invalidateQueries({ queryKey: qk.me });
    void invalidateChoreData(queryClient);
  };
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateMemberBody & { isActive?: boolean } }) =>
      api.patch<MemberDto>(`/members/${id}`, body),
    onSuccess: refresh,
    onError: fail,
  });
  const [removing, setRemoving] = useState<MemberDto | null>(null);
  const deactivate = useMutation({
    mutationFn: (member: MemberDto) => api.delete(`/members/${member.id}`),
    onSuccess: (_, member) => {
      refresh();
      void queryClient.invalidateQueries({ queryKey: qk.invite });
      setRemoving(null);
      toast({ message: `${member.displayName} was removed. The invite link was replaced.` });
    },
  });
  const issueReset = useMutation({
    mutationFn: (member: MemberDto) =>
      api.post<IssuedLinkDto>(`/members/${member.id}/password-reset`),
    onSuccess: (link, member) =>
      setResetLink({ member, url: linkTo(`/reset/${link.token}`), expiresAt: link.expiresAt }),
    onError: fail,
  });
  const add = useMutation({
    mutationFn: (displayName: string) => api.post<MemberDto>('/members', { displayName }),
    onSuccess: (member) => {
      refresh();
      setNewName('');
      toast({ message: `Added ${member.displayName}` });
    },
  });

  const menuFor = (member: MemberDto): MenuItem[] => [
    {
      label: 'Rename',
      icon: <Pencil aria-hidden size={16} />,
      onSelect: () => setRenaming(member),
    },
    ...(member.hasLogin
      ? [
          member.role === 'ADMIN'
            ? {
                label: 'Remove admin role',
                icon: <ShieldOff aria-hidden size={16} />,
                onSelect: () => update.mutate({ id: member.id, body: { role: 'MEMBER' } }),
              }
            : {
                label: 'Make an admin',
                icon: <ShieldCheck aria-hidden size={16} />,
                onSelect: () => update.mutate({ id: member.id, body: { role: 'ADMIN' } }),
              },
          {
            label: 'Make a password reset link',
            icon: <KeyRound aria-hidden size={16} />,
            onSelect: () => issueReset.mutate(member),
          },
        ]
      : []),
    ...(member.id !== me.id
      ? [
          {
            label: 'Remove from household',
            icon: <UserMinus aria-hidden size={16} />,
            danger: true,
            onSelect: () => {
              deactivate.reset();
              setRemoving(member);
            },
          },
        ]
      : []),
  ];

  return (
    <Section title="Members">
      <Loaded query={members} rows={2}>
        {(all) => {
          const active = all.filter((m) => m.isActive);
          const former = all.filter((m) => !m.isActive);
          return (
            <>
              <ul>
                {active.map((member) => (
                  <li
                    key={member.id}
                    className="flex min-h-14 items-center gap-3 border-b border-line"
                  >
                    <Avatar member={member} members={all} size="lg" className="size-9" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {member.displayName}
                        {member.id === me.id ? (
                          <span className="font-normal text-ink-soft"> (you)</span>
                        ) : null}
                      </p>
                      <p className="text-sm text-ink-soft">
                        {member.role === 'ADMIN'
                          ? 'Admin'
                          : member.hasLogin
                            ? 'Member'
                            : 'Does not sign in'}
                      </p>
                    </div>
                    {isAdmin ? (
                      <Menu
                        label={`More for ${member.displayName}`}
                        items={menuFor(member)}
                        className="-mr-2"
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
              {former.length > 0 ? (
                <div className="mt-5">
                  <h3 className="text-sm font-semibold text-ink-soft">Removed</h3>
                  <ul className="mt-1">
                    {former.map((member) => (
                      <li
                        key={member.id}
                        className="flex min-h-12 items-center gap-3 border-b border-line text-ink-soft"
                      >
                        <span className="min-w-0 flex-1 truncate">{member.displayName}</span>
                        {isAdmin ? (
                          <Button
                            size="sm"
                            variant="quiet"
                            icon={<UserPlus aria-hidden size={16} />}
                            pending={update.isPending && update.variables?.id === member.id}
                            onClick={() =>
                              update.mutate({ id: member.id, body: { isActive: true } })
                            }
                          >
                            Bring back
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-sm text-ink-soft">Their history stays in the reports.</p>
                </div>
              ) : null}
            </>
          );
        }}
      </Loaded>

      {isAdmin ? (
        <form
          className="mt-5 flex max-w-md items-end gap-2"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (newName.trim()) add.mutate(newName.trim());
          }}
        >
          <TextField
            label="Add someone who will not sign in"
            hint={
              app === 'Projects'
                ? 'Such as a child. Others name them on projects and log their time.'
                : 'Such as a child. Others check chores off for them.'
            }
            className="flex-1"
            maxLength={60}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            error={add.error ? errorMessage(add.error) : undefined}
          />
          <Button type="submit" pending={add.isPending} disabled={!newName.trim()}>
            Add member
          </Button>
        </form>
      ) : null}

      {renaming ? (
        <RenameSheet key={renaming.id} member={renaming} onClose={() => setRenaming(null)} />
      ) : null}
      {removing ? (
        <ConfirmSheet
          title={`Remove ${removing.displayName} from the household?`}
          confirmLabel={`Remove ${removing.displayName}`}
          pending={deactivate.isPending}
          error={deactivate.error}
          onClose={() => setRemoving(null)}
          onConfirm={() => deactivate.mutate(removing)}
        >
          <p>This takes effect at once, and bringing them back later does not restore all of it:</p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Chores that were theirs alone become open to anyone.</li>
            <li>They leave every rotation they were in.</li>
            {removing.targetSharePct !== null ? (
              <li>The target split is cleared for everyone, to be set again.</li>
            ) : null}
            {removing.hasLogin ? (
              <li>They are signed out, and their Google Calendar connection is removed.</li>
            ) : null}
            <li>Their project timer stops, if it is running.</li>
            <li>They stay named on the projects and steps they were on.</li>
            <li>The household’s invite link is replaced, so the old one stops working.</li>
          </ul>
          <p>Everything they have done stays in the history and the reports.</p>
        </ConfirmSheet>
      ) : null}
      {resetLink ? (
        <IssuedLinkSheet
          title={`Reset link for ${resetLink.member.displayName}`}
          description="Send them this link. Opening it lets them choose a new password."
          label="Password reset link"
          link={resetLink}
          onClose={() => setResetLink(null)}
        />
      ) : null}
    </Section>
  );
}

function InviteSection() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const invite = useQuery({
    queryKey: qk.invite,
    queryFn: () => api.get<HouseholdInviteDto>('/household/invite'),
  });
  const replace = useMutation({
    mutationFn: () => api.post<HouseholdInviteDto>('/household/invite/reset'),
    onSuccess: (data) => {
      queryClient.setQueryData(qk.invite, data);
      toast({ message: 'New invite link made. The old one no longer works.' });
    },
    onError: (error) => toast({ message: errorMessage(error), tone: 'error' }),
  });

  return (
    <Section title="Invite link">
      <p className="mt-3 max-w-prose text-ink-soft">
        Send this to someone to let them create an account and join this household, in Chores and
        Projects alike. Anyone with the link can join, so replace it once everyone is in.
      </p>
      <Loaded query={invite} rows={1}>
        {(data) => (
          <div className="mt-4 max-w-xl">
            <CopyLink label="Link to join this household" url={linkTo(`/join/${data.token}`)} />
            <Button
              className="mt-3"
              size="sm"
              pending={replace.isPending}
              onClick={() => replace.mutate()}
            >
              Replace with a new link
            </Button>
          </div>
        )}
      </Loaded>
    </Section>
  );
}

function SplitSection() {
  const isAdmin = useIsAdmin();
  const { activeMembers, members } = useHouseholdLists();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<Record<string, string> | null>(null);

  const stored = Object.fromEntries(
    activeMembers.map((m) => [m.id, m.targetSharePct === null ? '' : String(m.targetSharePct)]),
  );
  const shares = draft ?? stored;
  const hasStored = activeMembers.some((m) => m.targetSharePct !== null);
  const numbers = activeMembers.map((m) => Number(shares[m.id] || 0));
  const total = numbers.reduce((sum, n) => sum + n, 0);
  const valid = numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 100) && total === 100;

  const save = useMutation({
    mutationFn: (body: { memberId: string; targetSharePct: number }[]) =>
      api.put<MemberDto[]>('/household/target-split', { shares: body }),
    onSuccess: (_, body) => {
      void queryClient.invalidateQueries({ queryKey: qk.members });
      void queryClient.invalidateQueries({ queryKey: qk.reports.all });
      setDraft(null);
      toast({ message: body.length === 0 ? 'Target split cleared' : 'Target split saved' });
    },
  });

  const even = () => {
    const base = Math.floor(100 / activeMembers.length);
    const extra = 100 - base * activeMembers.length;
    setDraft(
      Object.fromEntries(activeMembers.map((m, i) => [m.id, String(base + (i < extra ? 1 : 0))])),
    );
  };

  if (!isAdmin) {
    return (
      <Section title="Target split">
        {hasStored ? (
          <ul className="mt-1">
            {activeMembers.map((member) => (
              <li key={member.id} className="flex justify-between border-b border-line py-2.5">
                <span>{member.displayName}</span>
                <span className="tabular font-medium">{member.targetSharePct ?? 0}%</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-ink-soft">No target split is set. An admin can set one.</p>
        )}
      </Section>
    );
  }

  return (
    <Section title="Target split">
      <p className="mt-3 max-w-prose text-ink-soft">
        The share of the household’s chore time each person aims to do. The Fair share report
        compares it with what happened. It is a yardstick only: it does not change who is given
        what.
      </p>
      <form
        className="mt-4 max-w-md"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (valid)
            save.mutate(
              activeMembers.map((m) => ({
                memberId: m.id,
                targetSharePct: Number(shares[m.id] || 0),
              })),
            );
        }}
      >
        <ul className="border-t border-line">
          {activeMembers.map((member) => (
            <li key={member.id} className="flex min-h-14 items-center gap-3 border-b border-line">
              <Avatar member={member} members={members} />
              <label htmlFor={`share-${member.id}`} className="min-w-0 flex-1 truncate font-medium">
                {member.displayName}
              </label>
              <input
                id={`share-${member.id}`}
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={shares[member.id] ?? ''}
                onChange={(event) => setDraft({ ...shares, [member.id]: event.target.value })}
                className="tabular h-10 w-20 rounded-md border border-line-strong bg-surface px-3 text-right"
              />
              <span aria-hidden className="w-4 text-ink-soft">
                %
              </span>
            </li>
          ))}
        </ul>
        <p
          aria-live="polite"
          className={`tabular mt-2 text-sm ${total === 100 ? 'text-ink-soft' : 'font-medium text-iron'}`}
        >
          {total === 100 ? 'Adds up to 100%.' : `Adds up to ${total}%. It needs to be 100%.`}
        </p>
        {save.error ? <ErrorNote error={save.error} /> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            type="submit"
            pending={save.isPending && (save.variables?.length ?? 0) > 0}
            disabled={!valid || draft === null}
          >
            Save target split
          </Button>
          <Button variant="quiet" onClick={even}>
            Split evenly
          </Button>
          {hasStored ? (
            <Button
              variant="quiet"
              pending={save.isPending && save.variables?.length === 0}
              onClick={() => save.mutate([])}
            >
              Clear targets
            </Button>
          ) : null}
        </div>
      </form>
    </Section>
  );
}

function OwnerSection() {
  const toast = useToast();
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const issue = useMutation({
    mutationFn: () => api.post<IssuedLinkDto>('/admin/signup-invites'),
    onSuccess: (data) =>
      setLink({ url: linkTo(`/signup/${data.token}`), expiresAt: data.expiresAt }),
    onError: (error) => toast({ message: errorMessage(error), tone: 'error' }),
  });
  return (
    <Section title="Invite another household">
      <p className="mt-3 max-w-prose text-ink-soft">
        You run this copy of Chores and Projects, so you can let another household use them. They
        get their own chores, projects, members, and reports, kept apart from yours.
      </p>
      <Button className="mt-4" pending={issue.isPending} onClick={() => issue.mutate()}>
        Make a sign-up link
      </Button>
      {link ? (
        <IssuedLinkSheet
          title="Sign-up link for a new household"
          description="Send this to the person who will set the household up."
          label="Sign-up link"
          link={link}
          onClose={() => setLink(null)}
        />
      ) : null}
    </Section>
  );
}

/**
 * Projects' stand-in for the target split, which is about chores: where to
 * set it, in Chores.
 */
function SplitElsewhere() {
  const other = useOtherApp('Projects');
  return (
    <Section title="Target split">
      <p className="mt-3 max-w-prose text-ink-soft">
        The share of the household’s chore time each person aims to do is set in Chores.
      </p>
      {other ? (
        <a
          href={`${other.href.replace(/\/$/, '')}/household#split`}
          className="mt-2 inline-block text-sm font-semibold text-celadon underline underline-offset-4"
        >
          Set it in Chores
        </a>
      ) : null}
    </Section>
  );
}

/**
 * The household: its name and time zone, who is in it, and how they aim to
 * split the work. One household for Chores and Projects alike.
 */
export function HouseholdPage() {
  const app = useApp();
  const { user } = useSession();
  const isAdmin = useIsAdmin();
  const location = useLocation();

  // A link such as /household#split lands on that section.
  useEffect(() => {
    if (!location.hash) return;
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [location.hash]);

  return (
    <Page>
      <PageHeader title="Household" back={{ to: '/more', label: 'More', phoneOnly: true }} />
      <SharedNote />
      <HouseholdSection />
      <MembersSection />
      {isAdmin ? <InviteSection /> : null}
      <div id="split" className="mt-8 scroll-mt-4">
        {app === 'Projects' ? <SplitElsewhere /> : <SplitSection />}
      </div>
      {user.isAppOwner ? <OwnerSection /> : null}
    </Page>
  );
}
