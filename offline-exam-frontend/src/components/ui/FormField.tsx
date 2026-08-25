import type { ReactNode } from 'react';
import { useId } from 'react';

interface FormFieldProps {
  label?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

export function FormField({
  label,
  hint,
  error,
  required,
  children,
  className = '',
}: FormFieldProps) {
  const id = useId();
  const errorId = error ? `ff-error-${id}` : undefined;
  const hintId = hint ? `ff-hint-${id}` : undefined;

  return (
    <div className={`w-full ${className}`}>
      {label && (
        <p className="label-text mb-1.5">
          {label}
          {required && (
            <span aria-hidden="true" className="ml-0.5 text-danger-600">
              *
            </span>
          )}
        </p>
      )}
      {children}
      {hint && !error && (
        <p id={hintId} className="mt-1 text-xs text-slate-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs text-danger-600">
          {error}
        </p>
      )}
    </div>
  );
}
