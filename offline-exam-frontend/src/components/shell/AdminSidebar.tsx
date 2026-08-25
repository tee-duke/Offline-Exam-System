import {
  Activity,
  BarChart3,
  BookOpen,
  CircleHelp,
  ClipboardList,
  DatabaseBackup,
  FileUp,
  LayoutDashboard,
  ListTree,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { IconButton } from '../ui/IconButton';

interface NavItem {
  to: string;
  icon: LucideIcon;
  label: string;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/admin',              icon: LayoutDashboard,              label: 'Dashboard',    end: true },
  { to: '/admin/students',     icon: Users,                        label: 'Students' },
  { to: '/admin/examinations', icon: ClipboardList,                label: 'Examinations' },
  { to: '/admin/subjects',     icon: BookOpen,                     label: 'Subjects' },
  { to: '/admin/topics',       icon: ListTree,                     label: 'Topics' },
  { to: '/admin/questions',    icon: CircleHelp,                   label: 'Questions' },
  { to: '/admin/import',       icon: FileUp,                       label: 'Import' },
  { to: '/admin/results',      icon: BarChart3,                    label: 'Results' },
  { to: '/admin/backups',      icon: DatabaseBackup,               label: 'Backups' },
  { to: '/admin/settings',     icon: Settings,                     label: 'Settings' },
  { to: '/admin/health',       icon: Activity,                     label: 'Health' },
];

interface AdminSidebarProps {
  onClose?: () => void;
  showCloseButton?: boolean;
}

export function AdminSidebar({ onClose, showCloseButton }: AdminSidebarProps) {
  return (
    <div className="flex h-full flex-col bg-slate-950 text-slate-200">
      {/* Brand */}
      <div className="flex h-16 flex-shrink-0 items-center justify-between border-b border-slate-800 px-5">
        <span className="text-sm font-semibold tracking-wide text-white">
          Offline Exam
        </span>
        {showCloseButton && (
          <IconButton
            icon={X}
            size="sm"
            className="text-slate-400 hover:!bg-slate-800 hover:text-white"
            aria-label="Close navigation"
            title="Close navigation"
            onClick={onClose}
          />
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto p-3" aria-label="Admin navigation">
        <ul className="space-y-0.5" role="list">
          {NAV_ITEMS.map(({ to, icon: Icon, label, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                onClick={onClose}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors
                  ${isActive
                    ? 'bg-primary-700 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`
                }
              >
                <Icon size={18} aria-hidden="true" />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export { NAV_ITEMS };
export type { NavItem };
