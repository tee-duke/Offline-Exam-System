import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Pencil } from 'lucide-react';
import { IconButton } from './IconButton';

describe('IconButton', () => {
  it('has aria-label on every icon button', () => {
    render(<IconButton icon={Pencil} aria-label="Edit item" />);
    expect(screen.getByRole('button', { name: 'Edit item' })).toBeInTheDocument();
  });

  it('has title attribute for tooltip', () => {
    render(<IconButton icon={Pencil} aria-label="Edit item" />);
    expect(screen.getByTitle('Edit item')).toBeInTheDocument();
  });

  it('accepts a custom title distinct from aria-label', () => {
    render(<IconButton icon={Pencil} aria-label="Edit item" title="Edit this record" />);
    expect(screen.getByTitle('Edit this record')).toBeInTheDocument();
  });

  it('renders the icon svg as aria-hidden', () => {
    render(<IconButton icon={Pencil} aria-label="Edit" />);
    const svg = screen.getByRole('button').querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders ghost variant by default', () => {
    render(<IconButton icon={Pencil} aria-label="Edit" />);
    expect(screen.getByRole('button')).toHaveClass('btn-ghost');
  });
});
