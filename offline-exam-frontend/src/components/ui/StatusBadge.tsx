type Status = 'active' | 'inactive' | 'pending' | 'success' | 'warning' | 'error';

const labelMap: Record<Status, string> = {
  active:   'Active',
  inactive: 'Inactive',
  pending:  'Pending',
  success:  'Success',
  warning:  'Warning',
  error:    'Error',
};

const classMap: Record<Status, string> = {
  active:   'badge-active',
  inactive: 'badge-inactive',
  pending:  'badge-pending',
  success:  'badge-active',
  warning:  'badge-warning',
  error:    'badge-danger',
};

interface StatusBadgeProps {
  status: Status;
  label?: string;
}

export function StatusBadge({ status, label }: StatusBadgeProps) {
  return (
    <span className={classMap[status]}>
      <span className="sr-only">Status: </span>
      {label ?? labelMap[status]}
    </span>
  );
}
