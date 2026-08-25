import { Moon, Sun } from 'lucide-react';
import { IconButton } from '../components/ui';
import { useTheme } from './ThemeProvider';

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <IconButton
      type="button"
      icon={dark ? Sun : Moon}
      aria-label={label}
      title={label}
      onClick={toggleTheme}
      className={className}
    />
  );
}
