import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Copy,
  DatabaseBackup,
  Network,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
  useToast,
} from '../components/ui';

type BackupScheduler = {
  enabled: boolean;
  time: string | null;
  timeZone: string;
  lastSuccessfulBackupAt?: string | null;
  operationInProgress: boolean;
  status?: string;
};

type Health = {
  status: 'ok' | 'degraded';
  version: string;
  uptimeSeconds: number;
  database: 'ok' | 'unavailable';
  dataDirectoryWritable: boolean;
  maintenanceMode: boolean;
  currentTime: string;
  backupScheduler: BackupScheduler;
};

type NetworkAddress = {
  address: string;
  url: string;
};

function systemErrorMessage(error: unknown) {
  if (error instanceof ApiError && error.kind === 'SERVER_UNAVAILABLE') {
    return 'Cannot reach the local examination server.';
  }
  return error instanceof Error
    ? error.message
    : 'System information could not be loaded.';
}

function formatUptime(seconds: number) {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [
    days ? `${days}d` : '',
    hours ? `${hours}h` : '',
    `${minutes}m`,
  ]
    .filter(Boolean)
    .join(' ');
}

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const input = document.createElement('textarea');
  input.value = value;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.append(input);
  input.select();
  const copied = document.execCommand('copy');
  input.remove();
  if (!copied) throw new Error('Clipboard access is unavailable.');
}

export function AdminHealth() {
  const toast = useToast();
  const health = useQuery({
    queryKey: ['health-detail'],
    queryFn: () => api.get<Health>('/system/health'),
    refetchInterval: 30_000,
  });
  const network = useQuery({
    queryKey: ['network'],
    queryFn: () => api.get<NetworkAddress[]>('/system/network'),
  });

  async function copyUrl(url: string) {
    try {
      await copyText(url);
      toast.success('LAN access URL copied.');
    } catch {
      toast.error('Clipboard access is unavailable. Select and copy the URL.');
    }
  }

  async function refresh() {
    await Promise.all([health.refetch(), network.refetch()]);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Health and network"
        description="Real server, database, backup scheduler and LAN access information."
        actions={
          <Button
            type="button"
            variant="secondary"
            disabled={health.isFetching || network.isFetching}
            onClick={refresh}
          >
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      {health.isLoading ? (
        <LoadingSkeleton lines={7} />
      ) : health.error ? (
        <ErrorState description={systemErrorMessage(health.error)} />
      ) : health.data ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="card">
            <h2 className="flex items-center gap-2 section-title">
              <Activity size={18} className="text-primary-700" aria-hidden="true" />
              Application health
            </h2>
            <dl className="mt-4 divide-y divide-slate-100 text-sm">
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Application status</dt>
                <dd>
                  <StatusBadge
                    status={health.data.status === 'ok' ? 'success' : 'warning'}
                    label={health.data.status}
                  />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Version</dt>
                <dd className="font-medium">{health.data.version}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Uptime</dt>
                <dd className="font-medium">
                  {formatUptime(health.data.uptimeSeconds)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Database</dt>
                <dd>
                  <StatusBadge
                    status={
                      health.data.database === 'ok' ? 'success' : 'error'
                    }
                    label={health.data.database}
                  />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Data directory writable</dt>
                <dd>{health.data.dataDirectoryWritable ? 'Yes' : 'No'}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Maintenance mode</dt>
                <dd>{health.data.maintenanceMode ? 'Active' : 'Off'}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Server time</dt>
                <dd>{new Date(health.data.currentTime).toLocaleString()}</dd>
              </div>
            </dl>
          </section>

          <section className="card">
            <h2 className="flex items-center gap-2 section-title">
              <DatabaseBackup
                size={18}
                className="text-primary-700"
                aria-hidden="true"
              />
              Backup scheduler
            </h2>
            <dl className="mt-4 divide-y divide-slate-100 text-sm">
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Status</dt>
                <dd>
                  <StatusBadge
                    status={
                      health.data.backupScheduler.status === 'unavailable'
                        ? 'error'
                        : health.data.backupScheduler.enabled
                          ? 'success'
                          : 'inactive'
                    }
                    label={
                      health.data.backupScheduler.status === 'unavailable'
                        ? 'Unavailable'
                        : health.data.backupScheduler.enabled
                          ? 'Enabled'
                          : 'Disabled'
                    }
                  />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Daily time</dt>
                <dd>{health.data.backupScheduler.time ?? '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Time zone</dt>
                <dd>{health.data.backupScheduler.timeZone}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Operation in progress</dt>
                <dd>
                  {health.data.backupScheduler.operationInProgress
                    ? 'Yes'
                    : 'No'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-slate-500">Last successful daily backup</dt>
                <dd className="text-right">
                  {health.data.backupScheduler.lastSuccessfulBackupAt
                    ? new Date(
                        health.data.backupScheduler.lastSuccessfulBackupAt,
                      ).toLocaleString()
                    : 'None yet'}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      ) : null}

      <section className="card">
        <h2 className="flex items-center gap-2 section-title">
          <Network size={18} className="text-primary-700" aria-hidden="true" />
          LAN access
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Students on the same local network can open one of these URLs.
        </p>

        {network.isLoading ? (
          <LoadingSkeleton lines={3} className="mt-4" />
        ) : network.error ? (
          <div className="mt-4">
            <ErrorState description={systemErrorMessage(network.error)} />
          </div>
        ) : (network.data?.length ?? 0) === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={Network}
              title="No LAN address detected"
              description="Connect the server to the school router and refresh."
            />
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {network.data?.map((item) => (
              <div
                key={item.address}
                className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    LAN address {item.address}
                  </p>
                  <code className="mt-1 block break-all text-sm text-slate-900">
                    {item.url}
                  </code>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => copyUrl(item.url)}
                >
                  <Copy size={15} aria-hidden="true" />
                  Copy URL
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="alert-warning mt-5 flex items-start gap-2">
          <TriangleAlert
            size={17}
            className="mt-0.5 flex-shrink-0"
            aria-hidden="true"
          />
          <div className="text-sm">
            <p>
              The server and student devices must use the same router or access
              point.
            </p>
            <p className="mt-1">
              Disable client isolation, AP isolation, or guest-network isolation
              if devices cannot reach one another.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

