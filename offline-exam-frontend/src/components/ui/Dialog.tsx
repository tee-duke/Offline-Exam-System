import { X } from 'lucide-react';
import {
  type ReactNode,
  useEffect,
  useId,
  useRef,
} from 'react';
import { IconButton } from './IconButton';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
}

const sizeClass = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-lg' };

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open) {
      if (!el.open) el.showModal();
    } else {
      if (el.open) el.close();
    }
  }, [open]);

  // Close on backdrop click
  function handleClick(e: React.MouseEvent<HTMLDialogElement>) {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const { clientX: x, clientY: y } = e;
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      onClose();
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={handleClick}
      className={`
        w-[calc(100%-2rem)] ${sizeClass[size]} m-auto rounded-lg border border-slate-200
        bg-white p-0 shadow-dialog backdrop:bg-slate-950/50
        open:flex open:flex-col
      `}
    >
      {/* Prevent click propagation from content to backdrop */}
      <div onClick={(e) => e.stopPropagation()} className="flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 id={titleId} className="text-base font-semibold text-slate-900">{title}</h2>
          <IconButton
            icon={X}
            size="sm"
            onClick={onClose}
            aria-label="Close dialog"
            title="Close dialog"
            className="text-slate-500"
          />
        </div>

        {/* Body */}
        <div className="px-6 py-5 text-sm text-slate-700">{children}</div>

        {/* Footer */}
        {footer && (
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-end">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
