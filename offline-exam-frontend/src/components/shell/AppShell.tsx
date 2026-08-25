import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../../stores/auth';
import { AdminSidebar } from './AdminSidebar';
import { MobileNavigationDrawer } from './MobileNavigationDrawer';
import { TopBar } from './TopBar';

export function AppShell() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50">
      <a
        href="#main-content"
        className="fixed left-3 top-3 z-[80] -translate-y-20 rounded-lg bg-primary-800 px-4 py-2 text-sm font-semibold text-white transition-transform focus:translate-y-0"
      >
        Skip to content
      </a>

      {isAdmin && (
        <aside
          className="fixed inset-y-0 left-0 z-sidebar hidden w-64 border-r border-slate-800 lg:flex lg:flex-col"
          aria-label="Sidebar"
        >
          <AdminSidebar />
        </aside>
      )}

      {isAdmin && (
        <MobileNavigationDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
        />
      )}

      <div className={isAdmin ? 'lg:pl-64' : ''}>
        <TopBar onMenuClick={() => setDrawerOpen(true)} />
        <main
          id="main-content"
          className={`mx-auto w-full p-4 sm:p-6 lg:p-8 ${
            isAdmin ? 'max-w-screen-xl' : 'max-w-6xl'
          }`}
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
