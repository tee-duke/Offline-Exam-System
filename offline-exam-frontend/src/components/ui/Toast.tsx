import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { CircleCheck, CircleX, TriangleAlert, X } from 'lucide-react';
import { LoaderCircle } from 'lucide-react';
import { IconButton } from './IconButton';

type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  variant: ToastVariant;
  message: string;
  duration: number;
}

interface ToastContextValue {
  success: (message: string, duration?: number) => void;
  error: (message: string, duration?: number) => void;
  warning: (message: string, duration?: number) => void;
  info: (message: string, duration?: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const icons: Record<ToastVariant, typeof CircleCheck> = {
  success: CircleCheck,
  error:   CircleX,
  warning: TriangleAlert,
  info:    LoaderCircle,
};

const variantClasses: Record<ToastVariant, string> = {
  success: 'border-success-100 bg-success-50 text-success-800',
  error:   'border-danger-100 bg-danger-50 text-danger-700',
  warning: 'border-warning-100 bg-warning-50 text-warning-800',
  info:    'border-primary-100 bg-primary-50 text-primary-800',
};

const iconClasses: Record<ToastVariant, string> = {
  success: 'text-success-600',
  error:   'text-danger-600',
  warning: 'text-warning-600',
  info:    'text-primary-600',
};

function ToastMessage({
  item,
  onRemove,
}: {
  item: ToastItem;
  onRemove: (id: string) => void;
}) {
  const Icon = icons[item.variant];

  useEffect(() => {
    const timer = setTimeout(() => onRemove(item.id), item.duration);
    return () => clearTimeout(timer);
  }, [item.id, item.duration, onRemove]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 shadow-dropdown text-sm
        ${variantClasses[item.variant]}`}
    >
      <Icon size={18} className={`flex-shrink-0 mt-0.5 ${iconClasses[item.variant]}`} aria-hidden="true" />
      <p className="flex-1">{item.message}</p>
      <IconButton
        icon={X}
        size="sm"
        onClick={() => onRemove(item.id)}
        aria-label="Dismiss notification"
        title="Dismiss notification"
        className="-mr-2 -mt-2 flex-shrink-0 opacity-60 hover:opacity-100"
      />
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const remove = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const add = useCallback(
    (variant: ToastVariant, message: string, duration = 4000) => {
      const id = `toast-${++counter.current}`;
      setToasts((prev) => [...prev.slice(-4), { id, variant, message, duration }]);
    },
    [],
  );

  const ctx: ToastContextValue = {
    success: (m, d) => add('success', m, d),
    error:   (m, d) => add('error', m, d),
    warning: (m, d) => add('warning', m, d),
    info:    (m, d) => add('info', m, d),
  };

  return (
    <ToastContext.Provider value={ctx}>
      {children}
      {createPortal(
        <div
          aria-label="Notifications"
          className="pointer-events-none fixed bottom-4 left-4 right-4 z-[70] flex flex-col gap-2 sm:bottom-5 sm:left-auto sm:right-5 sm:w-80"
        >
          {toasts.map((t) => (
            <div key={t.id} className="pointer-events-auto">
              <ToastMessage item={t} onRemove={remove} />
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within a ToastProvider');
  return ctx;
}
