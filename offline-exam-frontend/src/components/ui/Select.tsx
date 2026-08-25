import type { SelectHTMLAttributes } from 'react';
import { useId } from 'react';
import { ChevronDown } from 'lucide-react';

interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label?: string;
  error?: string;
  hint?: string;
  options: SelectOption[];
  placeholder?: string;
}

export function Select({
  label,
  error,
  hint,
  options,
  placeholder,
  className = '',
  ...rest
}: SelectProps) {
  const id = useId();
  const fieldId = `select-${id}`;
  const errorId = error ? `error-${id}` : undefined;
  const hintId = hint && !error ? `hint-${id}` : undefined;

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={fieldId} className="label-text mb-1 block">
          {label}
        </label>
      )}
      <div className="relative">
        <select
          id={fieldId}
          aria-describedby={errorId ?? hintId}
          aria-invalid={error ? 'true' : undefined}
          className={`field appearance-none pr-9 ${error ? 'field-error' : ''} ${className}`}
          {...rest}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={16}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs text-danger-600">
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={hintId} className="mt-1 text-xs text-slate-500">{hint}</p>
      )}
    </div>
  );
}
