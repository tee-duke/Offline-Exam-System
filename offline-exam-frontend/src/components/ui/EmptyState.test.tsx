import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { EmptyState } from './EmptyState';
import { BookOpen } from 'lucide-react';

describe('EmptyState', () => {
  it('renders title', () => {
    render(<EmptyState title="Nothing here" />);
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
  });

  it('renders description when provided', () => {
    render(<EmptyState title="Empty" description="No items to show." />);
    expect(screen.getByText('No items to show.')).toBeInTheDocument();
  });

  it('renders action when provided', () => {
    render(
      <EmptyState
        title="Empty"
        action={<button>Create one</button>}
      />,
    );
    expect(screen.getByRole('button', { name: 'Create one' })).toBeInTheDocument();
  });

  it('does not render action when not provided', () => {
    render(<EmptyState title="Empty" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('uses custom icon when provided', () => {
    render(<EmptyState title="Empty" icon={BookOpen} />);
    // Icon renders as svg
    const svg = document.querySelector('svg');
    expect(svg).toBeInTheDocument();
  });
});
