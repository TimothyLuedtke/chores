import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/apiClient';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { ErrorNote } from '@/components/Page';
import { AuthLayout } from './AuthLayout';
import { DeadLink, PASSWORD_HINT, PASSWORD_MIN_LENGTH, useInvite } from './SignupPage';

/** Sets a new password from a reset link an admin issued. */
export function ResetPage() {
  const { token } = useParams();
  const invite = useInvite(token);
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState(false);

  const reset = useMutation({
    mutationFn: () =>
      api.post<void>(`/auth/reset/${encodeURIComponent(token ?? '')}`, { password }),
    onSuccess: () =>
      void navigate('/login', {
        replace: true,
        state: { notice: 'Password changed. Sign in with your new password.' },
      }),
  });

  if (invite.isPending) {
    return (
      <AuthLayout title="Checking your link">
        <p role="status" className="text-ink-soft">
          One moment.
        </p>
      </AuthLayout>
    );
  }
  const gone = reset.error instanceof ApiError && reset.error.status === 404;
  if (invite.isError || invite.data?.kind !== 'PASSWORD_RESET' || gone) {
    return <DeadLink what="Ask an admin of your household for a new reset link." />;
  }

  const tooShort = password.length < PASSWORD_MIN_LENGTH;
  const apiError = reset.error instanceof ApiError ? reset.error : null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!tooShort) reset.mutate();
  };

  return (
    <AuthLayout title="Choose a new password" lead="Changing it signs you out on every device.">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <TextField
          label="New password"
          hint={PASSWORD_HINT}
          type="password"
          name="new-password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={
            (touched && tooShort ? `Use at least ${PASSWORD_MIN_LENGTH} characters` : undefined) ??
            apiError?.fieldMessage('password')
          }
        />
        {reset.error && !apiError?.fieldMessage('password') ? (
          <ErrorNote error={reset.error} />
        ) : null}
        <Button type="submit" variant="primary" pending={reset.isPending}>
          Change password
        </Button>
      </form>
    </AuthLayout>
  );
}
