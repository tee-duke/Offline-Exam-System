import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Login } from './Login';
import { describe, it, expect } from 'vitest';

// Mock api
import { vi } from 'vitest';
vi.mock('../lib/api', () => ({
  api: { post: vi.fn() },
}));

describe('Login', () => {
  it('labels student credentials correctly', () => {
    render(<MemoryRouter><Login /></MemoryRouter>);
    expect(screen.getByLabelText('Registration number')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument();
  });

  it('labels admin credentials correctly', () => {
    render(<MemoryRouter><Login admin /></MemoryRouter>);
    expect(screen.getByLabelText('Username')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('shows admin sign-in heading for admin mode', () => {
    render(<MemoryRouter><Login admin /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Administrator sign in' })).toBeInTheDocument();
  });

  it('shows student sign-in heading for student mode', () => {
    render(<MemoryRouter><Login /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Student sign in' })).toBeInTheDocument();
  });

  it('has a link to administrator sign-in from student page', () => {
    render(<MemoryRouter><Login /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Administrator sign in' })).toBeInTheDocument();
  });

  it('has a link to student sign-in from admin page', () => {
    render(<MemoryRouter><Login admin /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Student sign in' })).toBeInTheDocument();
  });
});
