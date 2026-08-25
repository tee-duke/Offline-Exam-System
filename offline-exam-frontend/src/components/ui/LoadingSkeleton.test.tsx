import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { LoadingSkeleton } from './LoadingSkeleton';

describe('LoadingSkeleton', () => {
  it('renders 3 lines by default', () => {
    render(<LoadingSkeleton />);
    // Each line is a div with class "skeleton"
    const lines = document.querySelectorAll('.skeleton');
    expect(lines).toHaveLength(3);
  });

  it('renders the specified number of lines', () => {
    render(<LoadingSkeleton lines={5} />);
    expect(document.querySelectorAll('.skeleton')).toHaveLength(5);
  });

  it('has role="status" and aria-busy for screen readers', () => {
    render(<LoadingSkeleton />);
    const el = screen.getByRole('status');
    expect(el).toHaveAttribute('aria-busy', 'true');
  });

  it('has an sr-only loading text', () => {
    render(<LoadingSkeleton />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });
});
