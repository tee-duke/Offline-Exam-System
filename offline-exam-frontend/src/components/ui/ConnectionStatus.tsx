import { Cloud, CloudOff } from 'lucide-react';
import { useEffect, useState } from 'react';

export function ConnectionStatus() {
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const on  = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  if (online) return null; // Don't render anything when connected

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-1.5 rounded-md border border-danger-200
        bg-danger-50 px-2.5 py-1 text-xs font-medium text-danger-700"
    >
      <CloudOff size={14} aria-hidden="true" />
      Offline
    </div>
  );
}

/** Persistent visible indicator (for use in the quiz TopBar) */
export function ConnectionStatusFull() {
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const on  = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium
        ${online
          ? 'border-success-100 bg-success-50 text-success-700'
          : 'border-danger-200 bg-danger-50 text-danger-700'}`}
    >
      {online
        ? <Cloud size={14} aria-hidden="true" />
        : <CloudOff size={14} aria-hidden="true" />}
      {online ? 'Connected' : 'Offline'}
    </div>
  );
}
