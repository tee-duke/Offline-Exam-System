import { Check, LoaderCircle, RefreshCw, WifiOff } from 'lucide-react';

export type SaveState = 'saving' | 'saved' | 'waiting' | 'failed';

interface SaveStatusProps {
  state: SaveState;
  onRetry?: () => void;
}

export function SaveStatus({ state, onRetry }: SaveStatusProps) {
  if (state === 'saving') {
    return (
      <span
        role="status"
        aria-live="polite"
        className="flex items-center gap-1.5 text-xs text-slate-600"
      >
        <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
        Saving…
      </span>
    );
  }

  if (state === 'waiting') {
    return (
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-warning-700 hover:text-warning-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning-500 focus-visible:ring-offset-2"
        onClick={onRetry}
        aria-label="Connection lost. Retry saving answers."
        title="Retry saving answers"
      >
        <WifiOff size={14} aria-hidden="true" />
        Connection lost — waiting to save
      </button>
    );
  }

  if (state === 'failed') {
    return (
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-danger-700 hover:text-danger-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger-500 focus-visible:ring-offset-2"
        onClick={onRetry}
        aria-label="Save failed. Retry saving answers."
        title="Retry saving answers"
      >
        <RefreshCw size={14} aria-hidden="true" />
        Save failed — retry
      </button>
    );
  }

  return (
    <span
      role="status"
      aria-live="polite"
      className="flex items-center gap-1.5 text-xs text-success-700"
    >
      <Check size={14} aria-hidden="true" />
      Saved
    </span>
  );
}
