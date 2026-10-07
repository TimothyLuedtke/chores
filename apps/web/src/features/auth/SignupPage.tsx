import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InviteInfoDto, MeDto, SignupBody } from '@chores/shared';
import { ApiError, api } from '@/lib/apiClient';
import { qk } from '@/lib/queryKeys';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { ErrorNote } from '@/components/Page';
import { TimezoneField, deviceTimezone } from '@/components/TimezoneField';
import { AuthLayout } from './AuthLayout';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_HINT = `At least ${PASSWORD_MIN_LENGTH} characters. A few unrelated words work well.`;

export function useInvite(token: string | undefined) {
  return useQuery({
    queryKey: ['invite-info', token],
    queryFn: () => api.get<InviteInfoDto>(`/invites/${encodeURIComponent(token ?? '')}`),
    enabled: Boolean(token),
    retry: false,
    staleTime: Infinity,
  });
}

export function DeadLink({ what }: { what: string }) {
  return (
    <AuthLayout
      title="This link no longer works"
      lead={`${what} They stop working once used, replaced, or expired.`}
    >
      <Link to="/login" className="font-semibold text-cobalt underline underline-offset-4">
        Go to sign in
      </Link>
    </AuthLayout>
  );
}

/** Creates an account from an invite: either joining a household or starting a new one. */
export function SignupPage() {
  const { token } = useParams();
  const invite = useInvite(token);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [householdName, setHouseholdName] = useState('');
  const [timezone, setTimezone] = useState(deviceTimezone);
  const [touched, setTouched] = useState(false);

  const signup = useMutation({
    mutationFn: (body: SignupBody) => api.post<MeDto>('/auth/signup', body),
    onSuccess: (me) => {
      queryClient.clear();
      queryClient.setQueryData(qk.me, me);
      void navigate('/', { replace: true });
    },
  });

  if (invite.isPending) {
    return (
      <AuthLayout title="Checking your invite">
        <p role="status" className="text-ink-soft">
          One moment.
        </p>
      </AuthLayout>
    );
  }
  if (invite.isError || !invite.data || invite.data.kind === 'PASSWORD_RESET') {
    if (invite.error instanceof ApiError && invite.error.status !== 404) {
      return (
        <AuthLayout title="Could not check your invite">
          <ErrorNote error={invite.error} onRetry={() => void invite.refetch()} />
        </AuthLayout>
      );
    }
    return <DeadLink what="Ask whoever invited you for a new invite link." />;
  }

  const startsHousehold = invite.data.kind === 'SIGNUP';
  const apiError = signup.error instanceof ApiError ? signup.error : null;
  const local = {
    displayName: !displayName.trim() ? 'Enter your name' : undefined,
    email: !/^\S+@\S+\.\S+$/.test(email.trim()) ? 'Enter your email address' : undefined,
    password:
      password.length < PASSWORD_MIN_LENGTH
        ? `Use at least ${PASSWORD_MIN_LENGTH} characters`
        : undefined,
    householdName:
      startsHousehold && !householdName.trim() ? 'Enter a name for your household' : undefined,
  };
  const invalid = Object.values(local).some(Boolean);
  const errorFor = (field: keyof typeof local) =>
    (touched ? local[field] : undefined) ?? apiError?.fieldMessage(field);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (invalid || !token) return;
    signup.mutate({
      token,
      displayName: displayName.trim(),
      email: email.trim(),
      password,
      ...(startsHousehold ? { householdName: householdName.trim(), timezone } : {}),
    });
  };

  const emailTaken = apiError?.status === 409;

  return (
    <AuthLayout
      title={
        startsHousehold
          ? 'Set up your household'
          : `Join ${invite.data.householdName ?? 'the household'}`
      }
      lead={
        startsHousehold
          ? 'Create your account and name your household. You can invite the others next.'
          : 'Create your account to share the chores.'
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <TextField
          label="Your name"
          hint="What the others will see beside your chores."
          name="name"
          autoComplete="given-name"
          maxLength={60}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          error={errorFor('displayName')}
        />
        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={
            emailTaken ? 'That email already has an account. Sign in instead.' : errorFor('email')
          }
        />
        <TextField
          label="Password"
          hint={PASSWORD_HINT}
          type="password"
          name="new-password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errorFor('password')}
        />
        {startsHousehold ? (
          <>
            <TextField
              label="Household name"
              hint="Shown at the top of the app, such as “Maple Street”."
              maxLength={80}
              value={householdName}
              onChange={(event) => setHouseholdName(event.target.value)}
              error={errorFor('householdName')}
            />
            <TimezoneField
              value={timezone}
              onChange={setTimezone}
              error={apiError?.fieldMessage('timezone')}
            />
          </>
        ) : null}
        {signup.error && !emailTaken && (apiError?.details.length ?? 0) === 0 ? (
          <ErrorNote error={signup.error} />
        ) : null}
        <Button type="submit" variant="primary" pending={signup.isPending}>
          {startsHousehold ? 'Create account and household' : 'Create account and join'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-ink-soft">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-cobalt underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
