import type { InputHTMLAttributes } from 'react';
import { useId } from 'react';

interface RadioOption {
  value: string;
  label: string;
  hint?: string;
}

interface RadioGroupProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  legend: string;
  options: RadioOption[];
  error?: string;
  name: string;
}

export function RadioGroup({ legend, options, error, name, ...rest }: RadioGroupProps) {
  const id = useId();
  const errorId = error ? `error-${id}` : undefined;

  return (
    <fieldset aria-describedby={errorId} aria-invalid={error ? 'true' : undefined}>
      <legend className="label-text mb-2">{legend}</legend>
      <div className="space-y-2">
        {options.map((opt) => {
          const optId = `radio-${id}-${opt.value}`;
          return (
            <label
              key={opt.value}
              htmlFor={optId}
              className="flex cursor-pointer items-start gap-3"
            >
              <input
                id={optId}
                type="radio"
                name={name}
                value={opt.value}
                className="mt-0.5 h-4 w-4 flex-shrink-0 accent-primary-700
                  focus-visible:outline-none focus-visible:ring-2
                  focus-visible:ring-primary-600 focus-visible:ring-offset-2"
                {...rest}
              />
              <div>
                <span className="label-text">{opt.label}</span>
                {opt.hint && <p className="text-xs text-slate-500">{opt.hint}</p>}
              </div>
            </label>
          );
        })}
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs text-danger-600">
          {error}
        </p>
      )}
    </fieldset>
  );
}
