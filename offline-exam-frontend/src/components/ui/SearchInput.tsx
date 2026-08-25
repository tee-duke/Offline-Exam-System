import { Search, X } from 'lucide-react';
import type { InputHTMLAttributes } from 'react';
import { useId } from 'react';
import { IconButton } from './IconButton';

interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'id'> {
  label?: string;
  onClear?: () => void;
}

export function SearchInput({
  label,
  value,
  onClear,
  className = '',
  ...rest
}: SearchInputProps) {
  const id = useId();
  const fieldId = `search-${id}`;

  return (
    <div className="relative w-full">
      {label && (
        <label htmlFor={fieldId} className="label-text mb-1 block">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <Search
          size={16}
          className="pointer-events-none absolute left-3 text-slate-400"
          aria-hidden="true"
        />
        <input
          id={fieldId}
          type="search"
          value={value}
          className={`field pl-9 ${value ? 'pr-9' : ''} ${className}`}
          {...rest}
        />
        {value && onClear && (
          <IconButton
            icon={X}
            size="sm"
            type="button"
            onClick={onClear}
            aria-label="Clear search"
            title="Clear search"
            className="absolute right-0.5 !min-h-9 px-2 text-slate-400 hover:text-slate-700"
          />
        )}
      </div>
    </div>
  );
}
