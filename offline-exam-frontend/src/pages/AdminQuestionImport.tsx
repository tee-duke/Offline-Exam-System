import { type DragEvent, useRef, useState } from 'react';
import {
  CheckCircle,
  FileDown,
  FileUp,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { queryClient } from '../lib/queryClient';
import {
  Button,
  DataTable,
  ErrorState,
  PageHeader,
  StatusBadge,
  useToast,
  type Column,
} from '../components/ui';

type PreviewRow = {
  rowNumber: number;
  examinationCode?: string;
  subjectCode?: string;
  topicName?: string;
  year?: number;
  difficulty?: string;
  questionText?: string;
};

type InvalidRow = {
  rowNumber: number;
  data: Partial<PreviewRow>;
  errors: string[];
  errorCodes: string[];
};

type ImportPreview = {
  sessionId: string;
  token: string;
  expiresAt: string;
  validCount: number;
  invalidCount: number;
  validRows: PreviewRow[];
  invalidRows: InvalidRow[];
  warnings: string[];
};

type ImportSummary = {
  inserted: number;
  skipped: number;
  failed: number;
};

function importErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      IMPORT_FILE_REQUIRED: 'Choose a CSV file before previewing.',
      IMPORT_FILE_TYPE_INVALID: 'Only UTF-8 CSV files are accepted.',
      IMPORT_FILE_TOO_LARGE:
        'The CSV exceeds the server’s configured import size limit.',
      IMPORT_ENCODING_INVALID: 'The file must be a valid UTF-8 CSV.',
      IMPORT_CSV_INVALID:
        'The CSV could not be parsed. Check quoting and column counts.',
      IMPORT_CSV_EMPTY: 'The CSV contains no rows.',
      IMPORT_COLUMNS_INVALID:
        'The CSV columns do not match the question template.',
      IMPORT_ROW_LIMIT_EXCEEDED: 'The CSV contains more than 5,000 rows.',
      IMPORT_SESSION_INVALID:
        'This preview session is no longer available. Preview the file again.',
      IMPORT_SESSION_EXPIRED:
        'This preview expired after 15 minutes. Preview the file again.',
      IMPORT_SESSION_REPLAYED:
        'This preview has already been confirmed. Preview a new file to import again.',
      IMPORT_SESSION_FORBIDDEN:
        'This preview belongs to another administrator.',
    };
    if (error.code && messages[error.code]) return messages[error.code];
    if (error.kind === 'SERVER_UNAVAILABLE') {
      return 'Cannot reach the local examination server.';
    }
  }
  return error instanceof Error
    ? error.message
    : 'The import operation could not be completed.';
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

function downloadFilename(contentDisposition?: string) {
  if (!contentDisposition) return undefined;
  const encoded = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }
  return contentDisposition.match(/filename="?([^";]+)"?/i)?.[1];
}

function fileSize(size: number) {
  if (size < 1024) return `${size} bytes`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function AdminQuestionImport() {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [operationError, setOperationError] = useState('');
  const [sessionInvalid, setSessionInvalid] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  function chooseFile(selected: File | null) {
    setPreview(null);
    setSummary(null);
    setOperationError('');
    setSessionInvalid(false);
    if (!selected) {
      setFile(null);
      setFileError('');
      return;
    }
    const csvMimeTypes = new Set([
      '',
      'text/csv',
      'application/csv',
      'application/vnd.ms-excel',
    ]);
    if (
      !selected.name.toLocaleLowerCase().endsWith('.csv') ||
      !csvMimeTypes.has(selected.type.toLocaleLowerCase())
    ) {
      setFile(null);
      setFileError('Choose a file with a .csv extension.');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    setFile(selected);
    setFileError('');
  }

  function resetImport() {
    setFile(null);
    setFileError('');
    setPreview(null);
    setSummary(null);
    setOperationError('');
    setSessionInvalid(false);
    setDragging(false);
    if (inputRef.current) inputRef.current.value = '';
  }

  function dropFile(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    chooseFile(event.dataTransfer.files.item(0));
  }

  async function downloadTemplate() {
    if (downloading) return;
    setDownloading(true);
    setOperationError('');
    try {
      const response = await api.downloadResponse('/questions/import/template');
      saveBlob(
        response.blob,
        downloadFilename(response.contentDisposition) ??
          'waec-neco-jamb-question-import-template.csv',
      );
    } catch (error) {
      setOperationError(importErrorMessage(error));
    } finally {
      setDownloading(false);
    }
  }

  async function requestPreview() {
    if (!file || previewing) return;
    setPreviewing(true);
    setPreview(null);
    setSummary(null);
    setOperationError('');
    setSessionInvalid(false);
    try {
      const body = new FormData();
      body.append('file', file);
      setPreview(
        await api.post<ImportPreview, FormData>(
          '/questions/import/preview',
          body,
        ),
      );
    } catch (error) {
      setOperationError(importErrorMessage(error));
      if (
        error instanceof ApiError &&
        ['IMPORT_SESSION_INVALID', 'IMPORT_SESSION_EXPIRED', 'IMPORT_SESSION_REPLAYED'].includes(
          error.code ?? '',
        )
      ) {
        setSessionInvalid(true);
      }
    } finally {
      setPreviewing(false);
    }
  }

  async function confirmImport() {
    if (!preview || confirming || summary) return;
    setConfirming(true);
    setOperationError('');
    try {
      const result = await api.post<ImportSummary>(
        '/questions/import/confirm',
        { token: preview.token },
      );
      setSummary(result);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['questions'] }),
        queryClient.invalidateQueries({
          queryKey: ['dashboard', 'questions'],
        }),
      ]);
      toast.success('Question import completed.');
    } catch (error) {
      setOperationError(importErrorMessage(error));
    } finally {
      setConfirming(false);
    }
  }

  const validColumns: Column<PreviewRow>[] = [
    { header: 'Row', accessor: 'rowNumber' },
    {
      header: 'Question',
      render: (row) => (
        <p className="max-w-xl line-clamp-2">{row.questionText || '—'}</p>
      ),
    },
    {
      header: 'Catalogue',
      render: (row) =>
        [row.examinationCode, row.subjectCode, row.topicName]
          .filter(Boolean)
          .join(' · ') || '—',
    },
    {
      header: 'Result',
      render: () => <StatusBadge status="success" label="Valid" />,
    },
  ];
  const invalidColumns: Column<InvalidRow>[] = [
    { header: 'Row', accessor: 'rowNumber' },
    {
      header: 'Question',
      render: (row) => (
        <p className="max-w-sm line-clamp-2">
          {row.data.questionText || 'No question text'}
        </p>
      ),
    },
    {
      header: 'Errors',
      render: (row) => (
        <ul className="max-w-xl space-y-1 text-sm text-danger-700">
          {row.errors.map((error, index) => (
            <li key={`${row.errorCodes[index] ?? 'error'}-${index}`}>
              {error}
            </li>
          ))}
        </ul>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Import questions"
        description="Preview CSV validation before inserting any questions."
        actions={
          <Button
            type="button"
            variant="secondary"
            loading={downloading}
            onClick={downloadTemplate}
          >
            <FileDown size={16} aria-hidden="true" />
            Download template
          </Button>
        }
      />

      <section className="card max-w-3xl">
        <h2 className="section-title">Select CSV file</h2>
        <p className="mt-1 text-sm text-slate-600">
          Use the server template. Previewing validates rows but does not insert
          questions.
        </p>
        <label
          className={`mt-4 flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-colors focus-within:ring-2 focus-within:ring-primary-600 focus-within:ring-offset-2 ${
            dragging
              ? 'border-primary-600 bg-primary-50'
              : 'border-slate-300 hover:border-primary-400 hover:bg-primary-50'
          }`}
          onDragEnter={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) {
              setDragging(false);
            }
          }}
          onDrop={dropFile}
        >
          <FileUp size={28} className="text-primary-700" aria-hidden="true" />
          <span className="mt-2 text-sm font-medium text-slate-800">
            Choose or drop a CSV file
          </span>
          <span className="mt-1 text-xs text-slate-500">
            UTF-8 CSV, up to the server-configured size limit
          </span>
          <input
            ref={inputRef}
            className="sr-only"
            type="file"
            accept=".csv,text/csv,application/csv"
            onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
          />
        </label>

        {file && (
          <div className="mt-3 flex items-center gap-2 text-sm text-slate-700">
            <FileUp size={16} aria-hidden="true" />
            <span className="font-medium">{file.name}</span>
            <span className="text-slate-500">
              {fileSize(file.size)}
            </span>
          </div>
        )}
        {fileError && (
          <p role="alert" className="mt-3 text-sm text-danger-700">
            {fileError}
          </p>
        )}

        <Button
          type="button"
          className="mt-4"
          disabled={!file || confirming}
          loading={previewing}
          onClick={requestPreview}
        >
          Preview CSV
        </Button>
      </section>

      {operationError && <ErrorState description={operationError} />}

      {preview && (
        <section className="space-y-5">
          <div className="card">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="section-title">Preview summary</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Expires {new Date(preview.expiresAt).toLocaleString()}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <StatusBadge
                  status="success"
                  label={`${preview.validCount} valid`}
                />
                <StatusBadge
                  status={preview.invalidCount ? 'error' : 'inactive'}
                  label={`${preview.invalidCount} invalid`}
                />
              </div>
            </div>

            {preview.warnings.map((warning) => (
              <div
                key={warning}
                className="alert-warning mt-4 flex items-start gap-2"
              >
                <TriangleAlert
                  size={16}
                  className="mt-0.5 flex-shrink-0"
                  aria-hidden="true"
                />
                {warning}
              </div>
            ))}

            <div className="mt-5 flex flex-wrap gap-3">
              <Button
                type="button"
                disabled={
                  preview.validCount === 0 ||
                  Boolean(summary) ||
                  sessionInvalid
                }
                loading={confirming}
                onClick={confirmImport}
              >
                <CheckCircle size={16} aria-hidden="true" />
                Confirm {preview.validCount} valid row
                {preview.validCount === 1 ? '' : 's'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={confirming}
                onClick={resetImport}
              >
                Reset import
              </Button>
              {sessionInvalid && file && (
                <Button
                  type="button"
                  variant="secondary"
                  loading={previewing}
                  onClick={requestPreview}
                >
                  Preview CSV again
                </Button>
              )}
            </div>
          </div>

          {preview.invalidRows.length > 0 && (
            <div>
              <h2 className="mb-3 flex items-center gap-2 section-title">
                <XCircle
                  size={18}
                  className="text-danger-600"
                  aria-hidden="true"
                />
                Invalid rows
              </h2>
              <DataTable
                columns={invalidColumns}
                rows={preview.invalidRows}
                keyExtractor={(row) => row.rowNumber}
                label="Invalid import rows"
              />
            </div>
          )}

          {preview.validRows.length > 0 && (
            <div>
              <h2 className="mb-3 flex items-center gap-2 section-title">
                <CheckCircle
                  size={18}
                  className="text-success-700"
                  aria-hidden="true"
                />
                Valid rows
              </h2>
              <DataTable
                columns={validColumns}
                rows={preview.validRows}
                keyExtractor={(row) => row.rowNumber}
                label="Valid import rows"
              />
            </div>
          )}
        </section>
      )}

      {summary && (
        <section
          className="alert-success flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"
          aria-live="polite"
        >
          <div className="flex items-start gap-2">
            <CheckCircle
              size={18}
              className="mt-0.5 flex-shrink-0"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">Import complete</p>
              <p className="mt-1 text-sm">
                {summary.inserted} inserted · {summary.skipped} skipped ·{' '}
                {summary.failed} failed
              </p>
            </div>
          </div>
          <Button type="button" variant="secondary" onClick={resetImport}>
            Import another CSV
          </Button>
        </section>
      )}
    </div>
  );
}
