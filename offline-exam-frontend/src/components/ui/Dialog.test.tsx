import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Dialog } from './Dialog';

// jsdom doesn't implement showModal / close — stub them
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  });
});

describe('Dialog', () => {
  it('calls showModal when open=true', () => {
    render(
      <Dialog open title="Test dialog" onClose={vi.fn()}>
        Content
      </Dialog>,
    );
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
  });

  it('shows title and children when open', () => {
    render(
      <Dialog open title="Confirmation" onClose={vi.fn()}>
        <p>Are you sure?</p>
      </Dialog>,
    );
    expect(screen.getByText('Confirmation')).toBeInTheDocument();
    expect(screen.getByText('Are you sure?')).toBeInTheDocument();
  });

  it('close button calls onClose', () => {
    const onClose = vi.fn();
    render(
      <Dialog open title="Test" onClose={onClose}>
        Body
      </Dialog>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('calls showModal when transitioning to open', () => {
    const { rerender } = render(
      <Dialog open={false} title="Test" onClose={vi.fn()}>
        Body
      </Dialog>,
    );
    expect(HTMLDialogElement.prototype.showModal).not.toHaveBeenCalled();
    rerender(
      <Dialog open title="Test" onClose={vi.fn()}>
        Body
      </Dialog>,
    );
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
  });

  it('renders footer when provided', () => {
    render(
      <Dialog open title="Test" onClose={vi.fn()} footer={<button>OK</button>}>
        Body
      </Dialog>,
    );
    expect(screen.getByRole('button', { name: 'OK' })).toBeInTheDocument();
  });
});
