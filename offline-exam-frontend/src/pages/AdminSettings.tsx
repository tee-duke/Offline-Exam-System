import { type FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Save, Settings } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { queryClient } from '../lib/queryClient';
import {
  Button,
  Checkbox,
  ErrorState,
  Input,
  LoadingSkeleton,
  PageHeader,
  useToast,
} from '../components/ui';

type SystemSettings = {
  schoolName: string;
  serverDisplayName: string;
  defaultQuizQuestionCount: number;
  showCorrectionsAfterSubmission: boolean;
  backupScheduleEnabled: boolean;
  backupTime: string;
  localServerDisplayName?: string;
};

function settingsErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      SETTINGS_EMPTY: 'Change at least one supported setting before saving.',
      SETTINGS_CONFLICT: 'Conflicting server display names were supplied.',
    };
    if (error.code && messages[error.code]) return messages[error.code];
    if (error.kind === 'SERVER_UNAVAILABLE') {
      return 'Cannot reach the local examination server.';
    }
  }
  return error instanceof Error
    ? error.message
    : 'System settings could not be saved.';
}

export function AdminSettings() {
  const toast = useToast();
  const [values, setValues] = useState<SystemSettings | null>(null);
  const [formError, setFormError] = useState('');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<SystemSettings>('/system/settings'),
  });

  useEffect(() => {
    if (data) setValues(data);
  }, [data]);

  const save = useMutation({
    mutationFn: (settings: SystemSettings) =>
      api.patch<SystemSettings>('/system/settings', {
        schoolName: settings.schoolName.trim(),
        serverDisplayName: settings.serverDisplayName.trim(),
        defaultQuizQuestionCount: settings.defaultQuizQuestionCount,
        showCorrectionsAfterSubmission:
          settings.showCorrectionsAfterSubmission,
        backupScheduleEnabled: settings.backupScheduleEnabled,
        backupTime: settings.backupTime,
      }),
    onSuccess: async (updated) => {
      setValues(updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings'] }),
        queryClient.invalidateQueries({ queryKey: ['public-settings'] }),
        queryClient.invalidateQueries({ queryKey: ['health-detail'] }),
      ]);
      toast.success('System settings saved.');
    },
    onError: (saveError) =>
      setFormError(settingsErrorMessage(saveError)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!values) return;
    if (
      values.schoolName.trim().length < 2 ||
      values.serverDisplayName.trim().length < 2
    ) {
      setFormError(
        'School name and server display name need at least two characters.',
      );
      return;
    }
    if (
      !Number.isInteger(values.defaultQuizQuestionCount) ||
      values.defaultQuizQuestionCount < 1 ||
      values.defaultQuizQuestionCount > 100
    ) {
      setFormError('Default question count must be from 1 to 100.');
      return;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(values.backupTime)) {
      setFormError('Backup time must be a valid 24-hour time.');
      return;
    }
    setFormError('');
    save.mutate(values);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="System settings"
        description="Configure supported school, examination and backup defaults."
      />

      {isLoading && !values ? (
        <LoadingSkeleton lines={7} className="max-w-3xl" />
      ) : error && !values ? (
        <ErrorState
          description={settingsErrorMessage(error)}
          action={
            <Button type="button" variant="secondary" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      ) : values ? (
        <form className="card max-w-3xl space-y-6" onSubmit={submit}>
          <div className="flex items-center gap-2">
            <Settings size={19} className="text-primary-700" aria-hidden="true" />
            <h2 className="section-title">Supported settings</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="School name"
              value={values.schoolName}
              minLength={2}
              maxLength={120}
              onChange={(event) =>
                setValues((current) =>
                  current
                    ? { ...current, schoolName: event.target.value }
                    : current,
                )
              }
            />
            <Input
              label="Server display name"
              value={values.serverDisplayName}
              minLength={2}
              maxLength={120}
              onChange={(event) =>
                setValues((current) =>
                  current
                    ? { ...current, serverDisplayName: event.target.value }
                    : current,
                )
              }
            />
            <Input
              label="Default quiz question count"
              type="number"
              min={1}
              max={100}
              step={1}
              value={values.defaultQuizQuestionCount}
              onChange={(event) =>
                setValues((current) =>
                  current
                    ? {
                        ...current,
                        defaultQuizQuestionCount: Number(event.target.value),
                      }
                    : current,
                )
              }
            />
            <Input
              label="Daily backup time"
              type="time"
              value={values.backupTime}
              disabled={!values.backupScheduleEnabled}
              hint="Uses the server’s local time zone."
              onChange={(event) =>
                setValues((current) =>
                  current
                    ? { ...current, backupTime: event.target.value }
                    : current,
                )
              }
            />
          </div>

          <div className="space-y-3 rounded-lg border border-slate-200 p-4">
            <Checkbox
              label="Show corrections after submission"
              checked={values.showCorrectionsAfterSubmission}
              onChange={(event) =>
                setValues((current) =>
                  current
                    ? {
                        ...current,
                        showCorrectionsAfterSubmission: event.target.checked,
                      }
                    : current,
                )
              }
            />
            <Checkbox
              label="Enable scheduled daily backups"
              checked={values.backupScheduleEnabled}
              onChange={(event) =>
                setValues((current) =>
                  current
                    ? {
                        ...current,
                        backupScheduleEnabled: event.target.checked,
                      }
                    : current,
                )
              }
            />
          </div>

          {formError && <ErrorState description={formError} />}

          <div className="flex justify-end">
            <Button type="submit" loading={save.isPending}>
              <Save size={16} aria-hidden="true" />
              Save settings
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

