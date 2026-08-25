import type { UserRole } from '../stores/auth';

const roleRoot: Record<UserRole, '/admin' | '/student'> = {
  ADMIN: '/admin',
  STUDENT: '/student',
};

export function defaultPathForRole(role: UserRole) {
  return roleRoot[role];
}

export function safeIntendedPath(value: unknown, role: UserRole): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) {
    return null;
  }

  try {
    const parsed = new URL(value, 'http://offline-exam.local');
    const root = roleRoot[role];
    if (parsed.origin !== 'http://offline-exam.local') return null;
    if (parsed.pathname !== root && !parsed.pathname.startsWith(`${root}/`)) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}
