import { type FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  DatabaseBackup,
  Download,
  History,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { queryClient } from '../lib/queryClient';
import {
  Button,
  DataTable,
  Dialog,
  ErrorState,
  Input,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  StatusBadge,
  Textarea,
  useToast,
  type Column,
} from '../components/ui';

type BackupType = 'MANUAL' | 'STARTUP' | 'DAILY' | 'PRE_IMPORT' | 'PRE_RESTORE';
type IntegrityStatus = 'UNKNOWN' | 'VALID' | 'INVALID';

type Backup = {
  id: string;
  type: BackupType;
  kind: BackupType;
  filename: string;
  size: number;
  checksum: string;
  createdAt: string;
  createdBy?: string | null;
  creator?: { id: string; username: string } | null;
  reason?: string | null;
  integrityStatus: IntegrityStatus;
};

type RestoreResponse = {
  restored: boolean;
  backup: Backup;
  preRestoreBackupId: string;
};

type Health = {
  status: string;
  database: string;
  maintenanceMode: boolean;
};

const PAGE_SIZE = 10;

function backupErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      BACKUP_OPERATION_IN_PROGRESS:
        'Another backup or restore operation is already running.',
      BACKUP_INSUFFICIENT_SPACE:
        'There is not enough free disk space for this operation.',
      BACKUP_CHECKPOINT_BUSY:
        'The database is busy. Wait for active work to finish and try again.',
      BACKUP_NOT_FOUND: 'The selected backup no longer exists.',
      BACKUP_FILE_NOT_FOUND: 'The selected backup file is unavailable.',
      BACKUP_INTEGRITY_FAILED:
        'The selected backup failed checksum or SQLite integrity verification.',
      BACKUP_RESTORE_CONFIRMATION_REQUIRED:
        'Type RESTORE exactly to confirm.',
      BACKUP_RESTORE_FAILED:
        error.message ||
        'Restore failed. Review the backend recovery status before retrying.',
      MAINTENANCE_MODE:
        'The server is temporarily in maintenance mode.',
    };
    if (error.code && messages[error.code]) return messages[error.code];
    if (error.kind === 'SERVER_UNAVAILABLE') {
      return 'Cannot reach the local examination server.';
    }
  }
  return error instanceof Error
    ? error.message
    : 'The backup operation could not be completed.';
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function safeFilename(contentDisposition: string | undefined, fallback: string) {
  const encoded = contentDisposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = contentDisposition?.match(/filename="?([^";]+)"?/i)?.[1];
  let candidate = encoded ?? plain ?? fallback;
  if (encoded) {
    try {
      candidate = decodeURIComponent(encoded);
    } catch {
      candidate = encoded;
    }
  }
  return (
    candidate
      .split(/[\\/]/)
      .pop()
      ?.replace(/[^A-Za-z0-9._-]/g, '_') || 'offline-exam-backup.db'
  );
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function CreateBackupDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    setReason('');
    setFormError('');
  }, [open]);

  const create = useMutation({
    mutationFn: () =>
      api.post<Backup>('/system/backups', {
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['backups'] }),
        queryClient.invalidateQueries({ queryKey: ['health-detail'] }),
      ]);
      toast.success('Manual backup created and verified.');
      onClose();
    },
    onError: (error) => setFormError(backupErrorMessage(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError('');
    create.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create manual backup"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={create.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="create-backup-form"
            loading={create.isPending}
          >
            Create backup
          </Button>
        </>
      }
    >
      <form id="create-backup-form" className="space-y-4" onSubmit={submit}>
        <Textarea
          label="Reason (optional)"
          value={reason}
          rows={3}
          maxLength={500}
          placeholder="For example: Before updating examination questions"
          onChange={(event) => setReason(event.target.value)}
        />
        <p className="text-xs text-slate-500">
          The server verifies the SQLite snapshot before returning success.
        </p>
        {formError && <ErrorState description={formError} />}
      </form>
    </Dialog>
  );
}

type RestorePhase =
  | 'idle'
  | 'restoring'
  | 'reconnecting'
  | 'success'
  | 'error';

function RestoreBackupDialog({
  backup,
  onClose,
}: {
  backup: Backup | null;
  onClose: () => void;
}) {
  const [confirmation, setConfirmation] = useState('');
  const [phase, setPhase] = useState<RestorePhase>('idle');
  const [error, setError] = useState('');
  const [backendConfirmed, setBackendConfirmed] = useState(false);
  const busy = phase === 'restoring' || phase === 'reconnecting';

  useEffect(() => {
    if (!backup) return;
    setConfirmation('');
    setPhase('idle');
    setError('');
    setBackendConfirmed(false);
  }, [backup]);

  async function waitForHealth() {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        const health = await api.get<Health>('/system/health');
        if (
          health.database === 'ok' &&
          !health.maintenanceMode &&
          health.status === 'ok'
        ) {
          return;
        }
      } catch {
        // A brief disconnect is expected if the deployment restarts on restore.
      }
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
    throw new Error(
      'Restore was confirmed, but the server did not become healthy within 20 seconds.',
    );
  }

  async function restore() {
    if (!backup || confirmation !== 'RESTORE' || busy) return;
    setPhase('restoring');
    setError('');
    try {
      const response = await api.post<RestoreResponse>(
        `/system/backups/${backup.id}/restore`,
        { confirmation },
      );
      if (!response.restored || !response.preRestoreBackupId) {
        throw new Error('The server did not confirm a completed restore.');
      }
      setBackendConfirmed(true);
      setPhase('reconnecting');
      await waitForHealth();
      await queryClient.invalidateQueries();
      setPhase('success');
    } catch (restoreError) {
      setError(backupErrorMessage(restoreError));
      setPhase('error');
    }
  }

  return (
    <Dialog
      open={backup != null}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Restore database backup"
      size="lg"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            {phase === 'success' ? 'Close' : 'Cancel'}
          </Button>
          {phase !== 'success' && !backendConfirmed && (
            <Button
              type="button"
              variant="danger"
              disabled={confirmation !== 'RESTORE' || busy}
              loading={busy}
              onClick={restore}
            >
              {phase === 'reconnecting'
                ? 'Checking server…'
                : 'Restore database'}
            </Button>
          )}
        </>
      }
    >
      {backup && (
        <div className="space-y-4">
          <div className="alert-warning flex items-start gap-2">
            <TriangleAlert
              size={18}
              className="mt-0.5 flex-shrink-0"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">Current data will be replaced</p>
              <p className="mt-1 text-sm">
                The server creates a pre-restore rollback backup, enters
                maintenance mode, replaces the active database, and verifies
                integrity before reporting success.
              </p>
            </div>
          </div>

          <dl className="rounded-lg border border-slate-200 p-3 text-sm">
            <div>
              <dt className="inline font-medium text-slate-500">Backup: </dt>
              <dd className="inline break-all">{backup.filename}</dd>
            </div>
            <div className="mt-1">
              <dt className="inline font-medium text-slate-500">Created: </dt>
              <dd className="inline">
                {new Date(backup.createdAt).toLocaleString()}
              </dd>
            </div>
          </dl>

          {phase === 'idle' || phase === 'error' ? (
            <Input
              label='Type "RESTORE" to continue'
              value={confirmation}
              autoComplete="off"
              onChange={(event) => setConfirmation(event.target.value)}
            />
          ) : null}

          {phase === 'restoring' && (
            <div className="alert-warning" role="status" aria-live="polite">
              Restoring the database. The server is in maintenance mode; do not
              close this page.
            </div>
          )}
          {phase === 'reconnecting' && (
            <div className="alert-warning" role="status" aria-live="polite">
              Restore confirmed. Waiting for database health and server
              availability.
            </div>
          )}
          {phase === 'success' && (
            <div className="alert-success" role="status" aria-live="polite">
              The backend confirmed the restore and the health endpoint is
              ready.
            </div>
          )}
          {error && <ErrorState description={error} />}
          {phase === 'error' && backendConfirmed && (
            <p className="text-sm text-slate-600">
              The restore response was confirmed. Do not submit another
              restore; check server health before taking further action.
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}

export function AdminBackups() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<Backup | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState('');

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['backups', { page }],
    queryFn: () =>
      api.getPage<Backup>(
        `/system/backups?page=${page}&pageSize=${PAGE_SIZE}`,
      ),
  });

  async function download(backup: Backup) {
    if (downloadingId) return;
    setDownloadingId(backup.id);
    setDownloadProgress(null);
    setDownloadError('');
    try {
      const response = await api.downloadResponse(
        `/system/backups/${backup.id}/download`,
        (loaded, total) =>
          setDownloadProgress(
            total && total > 0
              ? Math.min(100, Math.round((loaded / total) * 100))
              : null,
          ),
      );
      saveBlob(
        response.blob,
        safeFilename(response.contentDisposition, backup.filename),
      );
      toast.success('Verified backup downloaded.');
    } catch (downloadFailure) {
      setDownloadError(backupErrorMessage(downloadFailure));
    } finally {
      setDownloadingId(null);
      setDownloadProgress(null);
    }
  }

  const columns: Column<Backup>[] = [
    {
      header: 'Backup',
      render: (backup) => (
        <div className="min-w-56">
          <p className="break-all font-medium text-slate-900">
            {backup.filename}
          </p>
          {backup.reason && (
            <p className="mt-1 max-w-md truncate text-xs text-slate-500">
              {backup.reason}
            </p>
          )}
        </div>
      ),
    },
    {
      header: 'Type',
      render: (backup) => (
        <div className="flex items-center gap-2">
          {backup.type === 'PRE_RESTORE' && (
            <History size={15} aria-hidden="true" />
          )}
          <span>{backup.type.replaceAll('_', ' ')}</span>
        </div>
      ),
    },
    {
      header: 'Integrity',
      render: (backup) => (
        <StatusBadge
          status={
            backup.integrityStatus === 'VALID'
              ? 'success'
              : backup.integrityStatus === 'INVALID'
                ? 'error'
                : 'warning'
          }
          label={backup.integrityStatus}
        />
      ),
    },
    { header: 'Size', render: (backup) => formatBytes(backup.size) },
    {
      header: 'Created',
      render: (backup) => new Date(backup.createdAt).toLocaleString(),
    },
    {
      header: 'Actions',
      className: 'whitespace-nowrap',
      render: (backup) => (
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={Boolean(downloadingId)}
            loading={downloadingId === backup.id}
            onClick={() => download(backup)}
          >
            <Download size={14} aria-hidden="true" />
            {downloadingId === backup.id && downloadProgress != null
              ? `${downloadProgress}%`
              : 'Download'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="danger"
            disabled={Boolean(downloadingId)}
            onClick={() => setRestoreTarget(backup)}
          >
            Restore
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Backups and restore"
        description="Create, verify, download and safely restore local SQLite snapshots."
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={isFetching}
              onClick={() => refetch()}
            >
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </Button>
            <Button type="button" onClick={() => setCreateOpen(true)}>
              <DatabaseBackup size={16} aria-hidden="true" />
              Create backup
            </Button>
          </>
        }
      />

      <div className="alert-warning flex items-start gap-2">
        <TriangleAlert
          size={17}
          className="mt-0.5 flex-shrink-0"
          aria-hidden="true"
        />
        Restoring replaces the active database. Download a verified backup to
        separate storage before restoring.
      </div>

      {downloadError && <ErrorState description={downloadError} />}

      {isLoading ? (
        <LoadingSkeleton lines={8} />
      ) : error ? (
        <ErrorState
          description={backupErrorMessage(error)}
          action={
            <Button type="button" variant="secondary" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            keyExtractor={(backup) => backup.id}
            label="Backups"
            emptyTitle="No backups found"
            emptyDescription="Create a verified manual backup."
          />
          {data && (
            <Pagination
              page={data.pagination.page}
              pageSize={data.pagination.pageSize}
              total={data.pagination.total}
              onPageChange={setPage}
            />
          )}
        </>
      )}

      <CreateBackupDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
      />
      <RestoreBackupDialog
        backup={restoreTarget}
        onClose={() => setRestoreTarget(null)}
      />
    </div>
  );
}
