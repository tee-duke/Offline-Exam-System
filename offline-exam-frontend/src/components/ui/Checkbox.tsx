import type { InputHTMLAttributes } from 'react';
import { useId } from 'react';

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'id'> {
  label: string;
  hint?: string;
  error?: string;
}

export function Checkbox({ label, hint, error, className = '', ...rest }: CheckboxProps) {
  const id = useId();
  const fieldId = `checkbox-${id}`;
  const errorId = error ? `error-${id}` : undefined;
  const hintId = hint && !error ? `hint-${id}` : undefined;

  return (
    <div className="flex items-start gap-3">
      <input
        id={fieldId}
        type="checkbox"
        aria-describedby={errorId ?? hintId}
        aria-invalid={error ? 'true' : undefined}
        className={`mt-0.5 h-4 w-4 flex-shrink-0 rounded border-slate-300
          accent-primary-700 focus-visible:outline-none focus-visible:ring-2
          focus-visible:ring-primary-600 focus-visible:ring-offset-2 ${className}`}
        {...rest}
      />
      <div>
        <label htmlFor={fieldId} className="label-text cursor-pointer">
          {label}
        </label>
        {hint && !error && <p id={hintId} className="mt-0.5 text-xs text-slate-500">{hint}</p>}
        {error && (
          <p id={errorId} role="alert" className="mt-0.5 text-xs text-danger-600">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
