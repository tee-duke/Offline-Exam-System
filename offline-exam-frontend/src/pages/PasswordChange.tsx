import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { Button, Input } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { safeIntendedPath } from '../lib/auth-navigation';
import { useAuth } from '../stores/auth';
import { ThemeToggle } from '../theme/ThemeToggle';

type ChangePasswordResponse = {
  changed: true;
  mustChangePassword: false;
};

const passwordRequirements =
  'Use at least 12 characters with an upper-case letter, a lower-case letter, and a number.';

function validatePassword(value: string) {
  if (value.length < 12) return 'New password must be at least 12 characters.';
  if (!/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/\d/.test(value)) {
    return passwordRequirements;
  }
  return '';
}

function backendPasswordError(error: unknown) {
  if (!(error instanceof ApiError)) return 'Password change failed. Please try again.';
  if (error.kind === 'SERVER_UNAVAILABLE') {
    return 'Cannot reach the local exam server. Check the school network and try again.';
  }
  if (error.code === 'INVALID_CREDENTIALS') return 'The current password is incorrect.';
  if (error.code === 'PASSWORD_REUSE_NOT_ALLOWED') {
    return 'The new password must differ from the current password.';
  }
  if (Array.isArray(error.errors) && error.errors.length) return error.errors.join(' ');
  return error.message;
}

export function PasswordChange() {
  const user = useAuth((state) => state.user);
  const setUser = useAuth((state) => state.set);
  const navigate = useNavigate();
  const location = useLocation();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentPasswordError, setCurrentPasswordError] = useState('');
  const [newPasswordError, setNewPasswordError] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setCurrentPasswordError('');
    setNewPasswordError('');
    setConfirmPasswordError('');
    setSubmitError('');

    if (!currentPassword) {
      setCurrentPasswordError('Current password is required.');
      return;
    }
    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      setNewPasswordError(passwordError);
      return;
    }
    if (newPassword !== confirmPassword) {
      setConfirmPasswordError('New password and confirmation do not match.');
      return;
    }

    setBusy(true);
    try {
      await api.post<ChangePasswordResponse>('/auth/change-password', {
        currentPassword,
        newPassword,
      });
      if (user?.role === 'ADMIN') {
        setUser({ ...user, mustChangePassword: false });
      }
      const intended = (location.state as { from?: string } | null)?.from;
      navigate(safeIntendedPath(intended, 'ADMIN') ?? '/admin', { replace: true });
    } catch (error) {
      const message = backendPasswordError(error);
      if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') {
        setCurrentPasswordError(message);
      } else {
        setSubmitError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <ThemeToggle className="fixed right-4 top-4" />
      <div className="card w-full max-w-lg">
        <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-lg bg-primary-100 text-primary-700">
          <ShieldCheck size={22} aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950">Change administrator password</h1>
        <p className="muted mt-1">
          Replace the initial password before opening administration pages.
        </p>

        <form className="mt-6 space-y-4" onSubmit={submit} noValidate>
          <Input
            label="Current password"
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            error={currentPasswordError}
            startIcon={LockKeyhole}
            autoComplete="current-password"
            maxLength={256}
            required
            autoFocus
          />
          <Input
            label="New password"
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            error={newPasswordError}
            hint={passwordRequirements}
            startIcon={LockKeyhole}
            autoComplete="new-password"
            maxLength={256}
            required
          />
          <Input
            label="Confirm new password"
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            error={confirmPasswordError}
            startIcon={LockKeyhole}
            autoComplete="new-password"
            maxLength={256}
            required
          />

          {submitError && <p className="alert-danger" role="alert">{submitError}</p>}

          <Button type="submit" loading={busy} className="w-full">
            <ShieldCheck size={16} aria-hidden="true" />
            {busy ? 'Changing password' : 'Change password'}
          </Button>
        </form>
      </div>
    </main>
  );
}
