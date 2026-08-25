import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GuestOnly, RoleGuard, SessionBootstrap } from './guards';
import { Login } from '../pages/Login';
import { TopBar } from '../components/shell/TopBar';
import { useAuth } from '../stores/auth';
import { api } from '../lib/api';
import { queryClient } from '../lib/queryClient';

vi.mock('../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
}));

vi.mock('../stores/auth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../lib/queryClient', () => ({
  queryClient: { clear: vi.fn() },
}));

const mockedUseAuth = useAuth as unknown as ReturnType<typeof vi.fn>;
const mockedApi = api as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };
const mockedQueryClient = queryClient as unknown as { clear: ReturnType<typeof vi.fn> };

function renderApp(initialEntries: string[]) {
  const router = createMemoryRouter(
    [
      {
        element: <SessionBootstrap />,
        children: [
          {
            element: <GuestOnly />,
            children: [
              { path: '/', element: <div>student login</div> },
              { path: '/admin/login', element: <div>admin login</div> },
            ],
          },
          {
            element: <RoleGuard role="STUDENT" />,
            children: [
              { path: '/student', element: <div>student page</div> },
            ],
          },
          {
            element: <RoleGuard role="ADMIN" />,
            children: [
              { path: '/admin', element: <div>admin page</div> },
              { path: '/admin/change-password', element: <div>password change</div> },
            ],
          },
        ],
      },
      { path: '/server-unavailable', element: <div>server unavailable</div> },
      { path: '/unauthorized', element: <div>unauthorized</div> },
    ],
    { initialEntries },
  );

  return render(<RouterProvider router={router} />);
}

describe('auth routing', () => {
  beforeEach(() => {
    mockedUseAuth.mockReset();
    vi.mocked(mockedApi.get).mockReset();
    vi.mocked(mockedApi.post).mockReset();
    vi.mocked(mockedQueryClient.clear).mockReset();
  });

  it('shows a full-page loading state while bootstrapping', () => {
    mockedUseAuth.mockReturnValue({
      loading: true,
      set: vi.fn(),
      setLoading: vi.fn(),
      clearSession: vi.fn(),
      user: null,
    });
    mockedApi.get.mockReturnValue(new Promise(() => {}));

    renderApp(['/']);

    expect(screen.getByText('Loading session')).toBeInTheDocument();
  });

  it('queries /auth/me during bootstrap', async () => {
    const set = vi.fn();
    const setLoading = vi.fn();

    mockedUseAuth.mockReturnValue({
      loading: true,
      set,
      setLoading,
      clearSession: vi.fn(),
      user: null,
    });
    mockedApi.get.mockResolvedValue({ role: 'STUDENT', id: 's1' });

    renderApp(['/']);

    await waitFor(() => expect(mockedApi.get).toHaveBeenCalledWith('/auth/me'));
    await waitFor(() => expect(set).toHaveBeenCalledWith({ role: 'STUDENT', id: 's1' }));
    expect(setLoading).toHaveBeenCalledWith(false);
  });

  it('redirects logged-in users away from login', async () => {
    mockedUseAuth.mockReturnValue({
      loading: false,
      set: vi.fn(),
      setLoading: vi.fn(),
      clearSession: vi.fn(),
      user: { role: 'STUDENT', id: 's1' },
    });

    renderApp(['/']);

    await waitFor(() => expect(screen.getByText('student page')).toBeInTheDocument());
  });

  it('keeps student users out of admin routes', async () => {
    mockedUseAuth.mockReturnValue({
      loading: false,
      set: vi.fn(),
      setLoading: vi.fn(),
      clearSession: vi.fn(),
      user: { role: 'STUDENT', id: 's1' },
    });

    renderApp(['/admin']);

    await waitFor(() => expect(screen.getByText('unauthorized')).toBeInTheDocument());
  });

  it('sends admin users who need a password change to the right page', async () => {
    mockedUseAuth.mockReturnValue({
      loading: false,
      set: vi.fn(),
      setLoading: vi.fn(),
      clearSession: vi.fn(),
      user: { role: 'ADMIN', id: 'a1', mustChangePassword: true },
    });

    renderApp(['/admin']);

    await waitFor(() => expect(screen.getByText('password change')).toBeInTheDocument());
  });

  it('renders the server unavailable page when bootstrapping cannot reach the backend', async () => {
    const { ApiError } = await import('../lib/api-error');
    mockedUseAuth.mockReturnValue({
      loading: true,
      set: vi.fn(),
      setLoading: vi.fn(),
      clearSession: vi.fn(),
      user: null,
    });
    mockedApi.get.mockRejectedValue(new ApiError('Cannot reach the local exam server.', 'SERVER_UNAVAILABLE'));

    renderApp(['/']);

    await waitFor(() => expect(screen.getByText('server unavailable')).toBeInTheDocument());
  });

  it('clears the session and caches on logout', async () => {
    const clearSession = vi.fn();
    mockedUseAuth.mockReturnValue({
      loading: false,
      set: vi.fn(),
      setLoading: vi.fn(),
      clearSession,
      user: { role: 'ADMIN', id: 'a1', name: 'Admin' },
    });
    mockedApi.post.mockResolvedValue({ loggedOut: true });

    render(
      <MemoryRouter>
        <TopBar />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(mockedApi.post).toHaveBeenCalledWith('/auth/logout'));
    expect(clearSession).toHaveBeenCalled();
    expect(mockedQueryClient.clear).toHaveBeenCalled();
  });

  it('shows validation feedback for empty login form submit', () => {
    mockedUseAuth.mockReturnValue({
      loading: false,
      set: vi.fn(),
      setLoading: vi.fn(),
      clearSession: vi.fn(),
      user: null,
    });

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(screen.getByText('Registration number is required.')).toBeInTheDocument();
  });
});