import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { LoginBody, MeDto } from '@chores/shared';
import { ApiError, api } from '@/lib/apiClient';
import { qk } from '@/lib/queryKeys';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { ErrorNote } from '@/components/Page';
import { AuthLayout } from './AuthLayout';

export function LoginPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as { from?: string; notice?: string } | null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const login = useMutation({
    mutationFn: (body: LoginBody) => api.post<MeDto>('/auth/login', body),
    onSuccess: (me) => {
      queryClient.clear();
      queryClient.setQueryData(qk.me, me);
      void navigate(state?.from ?? '/', { replace: true });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate({ email: email.trim(), password });
  };

  const wrongDetails = login.error instanceof ApiError && login.error.status === 401;

  return (
    <AuthLayout title="Sign in">
      {state?.notice ? (
        <p
          role="status"
          className="mb-5 rounded-md bg-celadon-wash px-3 py-2.5 font-medium text-celadon"
        >
          {state.notice}
        </p>
      ) : null}
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <TextField
          label="Password"
          type="password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={wrongDetails ? 'That email and password do not match an account.' : undefined}
        />
        {login.error && !wrongDetails ? <ErrorNote error={login.error} /> : null}
        <Button
          type="submit"
          variant="primary"
          pending={login.isPending}
          disabled={!email || !password}
        >
          Sign in
        </Button>
      </form>
      <div className="mt-8 space-y-3 text-sm text-ink-soft">
        <p>
          <strong className="font-semibold text-ink">Forgot your password?</strong> Ask an admin of
          your household for a reset link. They can make one under Household.
        </p>
        <p>
          <strong className="font-semibold text-ink">New here?</strong> Chores is invite-only. Open
          the invite link you were sent to create your account.
        </p>
      </div>
    </AuthLayout>
  );
}
