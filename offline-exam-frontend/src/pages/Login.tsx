import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, LockKeyhole, LogIn, ShieldCheck, User as UserIcon } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { defaultPathForRole, safeIntendedPath } from '../lib/auth-navigation';
import { useAuth, type User } from '../stores/auth';
import { Button, IconButton, Input } from '../components/ui';
import { ThemeToggle } from '../theme/ThemeToggle';

type PublicSettings = {
  schoolName: string;
  serverDisplayName: string;
};

export function Login({ admin = false }: { admin?: boolean }) {
  const [identifier, setIdentifier] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [identifierError, setIdentifierError] = useState('');
  const [secretError, setSecretError] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const auth = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const { data: settings } = useQuery({
    queryKey: ['public-settings'],
    queryFn: () => api.get<PublicSettings>('/system/public-settings'),
    staleTime: 5 * 60_000,
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const normalizedIdentifier = identifier.trim();
    const pinRequired = admin || secret.trim().length > 0;

    setIdentifierError('');
    setSecretError('');
    setError('');

    if (!normalizedIdentifier) {
      setIdentifierError(admin ? 'Username is required.' : 'Registration number is required.');
      return;
    }

    if (admin && !secret.trim()) {
      setSecretError('Password is required.');
      return;
    }

    setBusy(true);
    try {
      const u = await api.post<User>(
        admin ? '/auth/admin/login' : '/auth/student/login',
        admin
          ? { username: normalizedIdentifier, password: secret }
          : {
              registrationNumber: normalizedIdentifier,
              ...(pinRequired ? { pin: secret } : {}),
            },
      );
      auth.set(u);
      const intended = (location.state as { from?: string } | null)?.from;
      const safeIntent = safeIntendedPath(intended, u.role);
      if (u.role === 'ADMIN' && u.mustChangePassword) {
        nav('/admin/change-password', {
          state: safeIntent ? { from: safeIntent } : undefined,
          replace: true,
        });
      } else {
        nav(safeIntent ?? defaultPathForRole(u.role), { replace: true });
      }
    } catch (e) {
      if (e instanceof ApiError && e.kind === 'RATE_LIMIT') {
        setError('Too many sign-in attempts. Please wait and try again shortly.');
      } else if (e instanceof ApiError && e.kind === 'SERVER_UNAVAILABLE') {
        setError('Cannot reach the local exam server. Check the school network and try again.');
      } else {
        setError(
          admin
            ? 'Sign-in failed. Check your username and password.'
            : 'Sign-in failed. Check your registration number and PIN.',
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <ThemeToggle className="fixed right-4 top-4" />
      <div className="card w-full max-w-md">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary-100 text-primary-700">
            {admin
              ? <ShieldCheck size={22} aria-hidden="true" />
              : <UserIcon size={22} aria-hidden="true" />}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">
              {settings?.schoolName ?? 'Offline Examination System'}
            </p>
            <p className="truncate text-xs text-slate-500">
              {settings?.serverDisplayName ?? 'Local school server'}
            </p>
          </div>
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-slate-950">
          {admin ? 'Administrator sign in' : 'Student sign in'}
        </h1>
        <p className="muted mt-1">
          {admin
            ? 'Use your administrator credentials.'
            : 'Use the registration number issued by your school.'}
        </p>

        <form onSubmit={submit} noValidate className="mt-6 space-y-4">
          <Input
            label={admin ? 'Username' : 'Registration number'}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            error={identifierError}
            startIcon={UserIcon}
            required
            maxLength={100}
            autoComplete={admin ? 'username' : 'username'}
            autoFocus
          />

          <Input
            label={admin ? 'Password' : 'PIN (if required)'}
            type={showSecret ? 'text' : 'password'}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            error={secretError}
            hint={admin ? undefined : 'Leave blank when your account has no PIN.'}
            startIcon={LockKeyhole}
            required={admin}
            maxLength={admin ? 256 : 128}
            inputMode={admin ? 'text' : 'numeric'}
            autoComplete="current-password"
            endSlot={
              <IconButton
                type="button"
                icon={showSecret ? EyeOff : Eye}
                aria-label={showSecret ? `Hide ${admin ? 'password' : 'PIN'}` : `Show ${admin ? 'password' : 'PIN'}`}
                size="sm"
                title={showSecret ? `Hide ${admin ? 'password' : 'PIN'}` : `Show ${admin ? 'password' : 'PIN'}`}
                className="!min-h-9"
                onClick={() => setShowSecret((v) => !v)}
              />
            }
          />

          {error && (
            <p role="alert" className="alert-danger">
              {error}
            </p>
          )}

          <Button type="submit" loading={busy} className="w-full">
            <LogIn size={16} aria-hidden="true" />
            {busy ? 'Signing in' : 'Sign in'}
          </Button>
        </form>

        <p className="mt-5 text-center text-xs leading-5 text-slate-500">
          This system works on your school’s local network and does not require internet access.
        </p>

        <Link
          className="mt-4 flex items-center justify-center gap-2 text-sm font-medium text-primary-700 hover:underline"
          to={admin ? '/' : '/admin/login'}
        >
          {admin && <ArrowLeft size={15} aria-hidden="true" />}
          {admin ? 'Back to student sign in' : 'Administrator sign in'}
        </Link>
      </div>
    </main>
  );
}
