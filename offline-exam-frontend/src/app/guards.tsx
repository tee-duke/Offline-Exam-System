import { useEffect } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LoaderCircle } from 'lucide-react';
import { api } from '../lib/api';
import { ApiError } from '../lib/api-error';
import { defaultPathForRole, safeIntendedPath } from '../lib/auth-navigation';
import { useAuth, type User, type UserRole } from '../stores/auth';

const intentState = (pathname: string, search: string) => ({ from: `${pathname}${search}` });

export function SessionBootstrap() {
	const { loading, set, setLoading, clearSession } = useAuth();
	const navigate = useNavigate();

	useEffect(() => {
		let active = true;
		setLoading(true);
		Promise.resolve(api.get<User>('/auth/me'))
			.then((user) => {
				if (active) set(user ?? null);
			})
			.catch((error) => {
				if (!active) return;
				if (error instanceof ApiError && error.kind === 'SERVER_UNAVAILABLE') {
					clearSession();
					navigate('/server-unavailable', { replace: true });
					return;
				}
				set(null);
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => {
			active = false;
		};
	}, [clearSession, navigate, set, setLoading]);

	if (loading) {
		return (
			<div className="grid min-h-screen place-items-center bg-slate-50">
				<div className="flex flex-col items-center gap-3">
					<LoaderCircle size={32} className="animate-spin text-primary-700" aria-hidden="true" />
					<p className="text-sm text-slate-600" aria-live="polite">
						Loading session
					</p>
				</div>
			</div>
		);
	}

	return <Outlet />;
}

export function GuestOnly() {
	const { user } = useAuth();
	const location = useLocation();

	if (!user) return <Outlet />;

	const intended = (location.state as { from?: string } | null)?.from;
	const safeIntent = safeIntendedPath(intended, user.role);

	if (user.role === 'ADMIN' && user.mustChangePassword) {
		return (
			<Navigate
				to="/admin/change-password"
				state={safeIntent ? { from: safeIntent } : undefined}
				replace
			/>
		);
	}

	return <Navigate to={safeIntent ?? defaultPathForRole(user.role)} replace />;
}

export function RoleGuard({ role }: { role: UserRole }) {
	const { user } = useAuth();
	const location = useLocation();

	if (!user) {
		return (
			<Navigate
				to={role === 'ADMIN' ? '/admin/login' : '/'}
				state={intentState(location.pathname, location.search)}
				replace
			/>
		);
	}

	if (user.role !== role) {
		return <Navigate to="/unauthorized" replace />;
	}

	if (user.role === 'ADMIN' && user.mustChangePassword && location.pathname !== '/admin/change-password') {
		const intended = safeIntendedPath(`${location.pathname}${location.search}`, 'ADMIN');
		return (
			<Navigate
				to="/admin/change-password"
				state={intended ? { from: intended } : undefined}
				replace
			/>
		);
	}

	if (user.role === 'ADMIN' && !user.mustChangePassword && location.pathname === '/admin/change-password') {
		return <Navigate to="/admin" replace />;
	}

	return <Outlet />;
}
