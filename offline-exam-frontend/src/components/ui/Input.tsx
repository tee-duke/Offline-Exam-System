import type { LucideIcon } from 'lucide-react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { useId } from 'react';

interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label?: string;
  error?: string;
  hint?: string;
  startIcon?: LucideIcon;
  endIcon?: LucideIcon;
  endSlot?: ReactNode;
}

export function Input({
  label,
  error,
  hint,
  startIcon: StartIcon,
  endIcon: EndIcon,
  endSlot,
  className = '',
  ...rest
}: InputProps) {
  const id = useId();
  const fieldId = `input-${id}`;
  const errorId = error ? `error-${id}` : undefined;
  const hintId = hint ? `hint-${id}` : undefined;

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={fieldId} className="label-text mb-1 block">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {StartIcon && (
          <StartIcon
            size={16}
            className="pointer-events-none absolute left-3 text-slate-400"
            aria-hidden="true"
          />
        )}
        <input
          id={fieldId}
          aria-describedby={[errorId, hintId].filter(Boolean).join(' ') || undefined}
          aria-invalid={error ? 'true' : undefined}
          className={`field ${StartIcon ? 'pl-9' : ''} ${EndIcon || endSlot ? 'pr-12' : ''} ${error ? 'field-error' : ''} ${className}`}
          {...rest}
        />
        {endSlot
          ? <div className="absolute right-1 flex items-center">{endSlot}</div>
          : EndIcon && (
            <EndIcon
              size={16}
              className="pointer-events-none absolute right-3 text-slate-400"
              aria-hidden="true"
            />
          )}
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs text-danger-600">
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={hintId} className="mt-1 text-xs text-slate-500">
          {hint}
        </p>
      )}
    </div>
  );
}
