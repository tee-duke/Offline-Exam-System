import type { LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes } from 'react';
import type { ButtonSize, ButtonVariant } from './Button';

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  'aria-label': string;
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const iconSize: Record<ButtonSize, number> = { sm: 16, md: 18, lg: 20 };

const variantClass: Record<ButtonVariant, string> = {
  primary:   'btn-primary',
  secondary: 'btn-secondary',
  outline:   'btn-secondary',
  danger:    'btn-danger',
  destructive: 'btn-danger',
  ghost:     'btn-ghost',
};

const sizeClass: Record<ButtonSize, string> = {
  sm: 'btn-sm !px-2',
  md: '!px-2.5',
  lg: 'btn-lg !px-3',
};

export function IconButton({
  icon: Icon,
  'aria-label': ariaLabel,
  variant = 'ghost',
  size = 'md',
  title,
  className = '',
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      aria-label={ariaLabel}
      title={title ?? ariaLabel}
      className={`btn ${variantClass[variant]} ${sizeClass[size]} ${className}`.trim()}
    >
      <Icon size={iconSize[size]} aria-hidden="true" />
    </button>
  );
}
