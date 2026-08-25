import { TriangleAlert, CircleX } from 'lucide-react';
import { Dialog } from './Dialog';
import { Button } from './Button';

interface ConfirmationDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning';
  loading?: boolean;
}

export function ConfirmationDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  loading = false,
}: ConfirmationDialogProps) {
  const Icon = variant === 'danger' ? CircleX : TriangleAlert;
  const iconClass = variant === 'danger' ? 'text-danger-600' : 'text-warning-600';
  const btnVariant = variant === 'danger' ? 'danger' : 'primary';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={btnVariant} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-4">
        <Icon size={40} className={`${iconClass} flex-shrink-0`} aria-hidden="true" />
        <p className="text-slate-700">{message}</p>
      </div>
    </Dialog>
  );
}
