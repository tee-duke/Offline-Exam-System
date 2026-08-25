import { LogOut, Menu } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../stores/auth';
import { api } from '../../lib/api';
import { useNavigate } from 'react-router-dom';
import { ConnectionStatus } from '../ui/ConnectionStatus';
import { queryClient } from '../../lib/queryClient';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { ThemeToggle } from '../../theme/ThemeToggle';

interface TopBarProps {
  onMenuClick?: () => void;
}

export function TopBar({ onMenuClick }: TopBarProps) {
  const { user, clearSession } = useAuth();
  const navigate = useNavigate();
  const displayName = user?.role === 'ADMIN' ? user.username : user?.name;

  async function handleLogout() {
    const role = user?.role;
    try {
      await api.post('/auth/logout');
    } finally {
      queryClient.clear();
      clearSession();
      navigate(role === 'ADMIN' ? '/admin/login' : '/', { replace: true });
    }
  }

  return (
    <header
      className="sticky top-0 z-[20] border-b border-slate-200 bg-white"
      role="banner"
    >
      <div className="flex h-16 items-center justify-between px-4 sm:px-6">
        {user?.role === 'ADMIN' ? (
          <IconButton
            icon={Menu}
            className="lg:hidden"
            aria-label="Open navigation menu"
            title="Open navigation menu"
            onClick={onMenuClick}
          />
        ) : (
          <Link
            to="/student"
            className="text-sm font-semibold text-primary-900 hover:text-primary-700"
          >
            Offline Exam
          </Link>
        )}

        <div className="ml-auto flex items-center gap-3">
          <ConnectionStatus />
          <ThemeToggle />

          {displayName && (
            <span className="hidden text-sm text-slate-600 sm:inline">
              {displayName}
            </span>
          )}

          {user && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={16} aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
