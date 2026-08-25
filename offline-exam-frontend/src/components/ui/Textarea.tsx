import type { TextareaHTMLAttributes } from 'react';
import { useId } from 'react';

interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  label?: string;
  error?: string;
  hint?: string;
}

export function Textarea({ label, error, hint, className = '', ...rest }: TextareaProps) {
  const id = useId();
  const fieldId = `textarea-${id}`;
  const errorId = error ? `error-${id}` : undefined;
  const hintId = hint && !error ? `hint-${id}` : undefined;

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={fieldId} className="label-text mb-1 block">
          {label}
        </label>
      )}
      <textarea
        id={fieldId}
        aria-describedby={errorId ?? hintId}
        aria-invalid={error ? 'true' : undefined}
        rows={4}
        className={`field resize-y ${error ? 'field-error' : ''} ${className}`}
        {...rest}
      />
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
