import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from './AppShell';
import { useAuth } from '../../stores/auth';

// Mock auth store
vi.mock('../../stores/auth', () => ({
  useAuth: vi.fn(),
}));

// Mock api (for TopBar logout)
vi.mock('../../lib/api', () => ({
  api: { post: vi.fn() },
}));

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('AppShell', () => {
  it('renders admin sidebar on large screens for ADMIN role', () => {
    (useAuth as ReturnType<typeof vi.fn>).mockImplementation((sel?: (s: { user: object | null; set: () => void }) => unknown) => {
      const state = { user: { role: 'ADMIN', name: 'Admin' }, set: vi.fn() };
      return sel ? sel(state) : state;
    });

    renderWithRouter(<AppShell />);
    expect(screen.getAllByLabelText('Sidebar').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('navigation', { name: 'Admin navigation' }).length).toBeGreaterThan(0);
  });

  it('does not render sidebar for STUDENT role', () => {
    (useAuth as ReturnType<typeof vi.fn>).mockImplementation((sel?: (s: { user: object | null; set: () => void }) => unknown) => {
      const state = { user: { role: 'STUDENT', name: 'Student' }, set: vi.fn() };
      return sel ? sel(state) : state;
    });

    renderWithRouter(<AppShell />);
    expect(screen.queryByLabelText('Sidebar')).not.toBeInTheDocument();
  });

  it('toggles mobile drawer on menu button click (admin)', () => {
    (useAuth as ReturnType<typeof vi.fn>).mockImplementation((sel?: (s: { user: object | null; set: () => void }) => unknown) => {
      const state = { user: { role: 'ADMIN', name: 'Admin' }, set: vi.fn() };
      return sel ? sel(state) : state;
    });

    renderWithRouter(<AppShell />);
    const menuBtn = screen.getByRole('button', { name: 'Open navigation menu' });
    fireEvent.click(menuBtn);
    expect(screen.getByRole('dialog', { name: 'Navigation menu' })).toBeInTheDocument();
  });
});
