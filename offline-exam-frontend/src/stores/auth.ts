import { create } from 'zustand';

export type UserRole = 'ADMIN' | 'STUDENT';

export type AdminUser = {
  id: string;
  role: 'ADMIN';
  username: string;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
};

export type StudentUser = {
  id: string;
  role: 'STUDENT';
  registrationNumber: string;
  firstName: string;
  lastName: string;
  name: string;
  classLevel: string;
};

export type User = AdminUser | StudentUser;

type AuthState = {
	user: User | null;
	loading: boolean;
	set: (user: User | null) => void;
	setLoading: (loading: boolean) => void;
	clearSession: () => void;
};

export const useAuth = create<AuthState>((set) => ({
	user: null,
	loading: true,
	set: (user) => set({ user }),
	setLoading: (loading) => set({ loading }),
	clearSession: () => set({ user: null, loading: false }),
}));
