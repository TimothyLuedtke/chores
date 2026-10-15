import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import type { ChangePasswordBody, MeDto, MemberDto } from '@chores/shared';
import { ApiError, api } from '@/lib/apiClient';
import { useSession } from '@/lib/data';
import { qk } from '@/lib/queryKeys';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { ErrorNote, Page, PageHeader, Section } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { useSignOut } from '@/app/AppShell';
import { TalkSection } from '@/features/assistant/TalkSection';
import { PASSWORD_HINT, PASSWORD_MIN_LENGTH } from '@/features/auth/SignupPage';
import { AwaySection } from './AwaySection';
import { GoogleSection } from './GoogleSection';

function ProfileSection() {
  const { member, user } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(member.displayName);
  const save = useMutation({
    mutationFn: (displayName: string) => api.patch<MemberDto>('/auth/me', { displayName }),
    onSuccess: (updated) => {
      queryClient.setQueryData<MeDto>(qk.me, (me) => (me ? { ...me, member: updated } : me));
      void queryClient.invalidateQueries({ queryKey: qk.members });
      toast({ message: 'Name saved' });
    },
  });
  const apiError = save.error instanceof ApiError ? save.error : null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) save.mutate(name.trim());
  };

  return (
    <Section title="You">
      <form onSubmit={submit} className="mt-4 flex max-w-md flex-col gap-4" noValidate>
        <TextField
          label="Your name"
          hint="What the others see beside your chores."
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={!name.trim() ? 'Enter your name' : apiError?.fieldMessage('displayName')}
        />
        <TextField
          label="Email"
          hint="You sign in with this."
          value={user.email}
          readOnly
          disabled
        />
        {save.error && (apiError?.details.length ?? 0) === 0 ? (
          <ErrorNote error={save.error} />
        ) : null}
        <div>
          <Button
            type="submit"
            pending={save.isPending}
            disabled={!name.trim() || name.trim() === member.displayName}
          >
            Save name
          </Button>
        </div>
      </form>
    </Section>
  );
}

function PasswordSection() {
  const { user } = useSession();
  const toast = useToast();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [touched, setTouched] = useState(false);
  const change = useMutation({
    mutationFn: (body: ChangePasswordBody) => api.put<void>('/auth/password', body),
    onSuccess: () => {
      setCurrent('');
      setNew('');
      setTouched(false);
      toast({ message: 'Password changed. Your other devices were signed out.' });
    },
  });
  const apiError = change.error instanceof ApiError ? change.error : null;
  const tooShort = newPassword.length < PASSWORD_MIN_LENGTH;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!currentPassword || tooShort) return;
    change.mutate({ currentPassword, newPassword });
  };

  return (
    <Section title="Password">
      <form onSubmit={submit} className="mt-4 flex max-w-md flex-col gap-4" noValidate>
        {/* Lets a password manager tie the new password to the right account. */}
        <input
          type="text"
          name="username"
          autoComplete="username"
          className="hidden"
          readOnly
          value={user.email}
        />
        <TextField
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrent(event.target.value)}
          error={
            (touched && !currentPassword ? 'Enter your current password' : undefined) ??
            apiError?.fieldMessage('currentPassword')
          }
        />
        <TextField
          label="New password"
          hint={PASSWORD_HINT}
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNew(event.target.value)}
          error={
            (touched && tooShort ? `Use at least ${PASSWORD_MIN_LENGTH} characters` : undefined) ??
            apiError?.fieldMessage('newPassword')
          }
        />
        {change.error && (apiError?.details.length ?? 0) === 0 ? (
          <ErrorNote error={change.error} />
        ) : null}
        <div>
          <Button type="submit" pending={change.isPending}>
            Change password
          </Button>
        </div>
      </form>
    </Section>
  );
}

/** Settings that belong to the signed-in person alone. */
export function SettingsPage() {
  const signOut = useSignOut();
  return (
    <Page>
      <PageHeader title="Settings" back={{ to: '/more', label: 'More', phoneOnly: true }} />
      <ProfileSection />
      <AwaySection />
      <GoogleSection />
      <TalkSection />
      <PasswordSection />
      <div className="mt-10">
        <Button
          icon={<LogOut aria-hidden size={18} />}
          pending={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          Sign out
        </Button>
      </div>
    </Page>
  );
}
