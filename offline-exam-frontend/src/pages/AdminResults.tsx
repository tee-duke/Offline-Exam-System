import { type FormEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, FileDown, SlidersHorizontal } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  Button,
  DataTable,
  Dialog,
  ErrorState,
  IconButton,
  Input,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  Select,
  type Column,
} from '../components/ui';

type CatalogueItem = {
  id: string;
  code: string;
  name: string;
};

type Student = {
  id: string;
  registrationNumber: string;
  firstName: string;
  lastName: string;
  classLevel: string;
};

type Result = {
  id: string;
  attemptId: string;
  correctAnswers: number;
  incorrectAnswers: number;
  unansweredQuestions: number;
  score: number;
  percentage: number;
  createdAt: string;
  updatedAt: string;
  attempt: {
    id: string;
    status: string;
    totalQuestions: number;
    startedAt: string;
    submittedAt?: string | null;
    durationSeconds?: number | null;
    student: Student;
    examination: CatalogueItem;
    subject: CatalogueItem;
  };
};

type ResultFilters = {
  studentId: string;
  examinationId: string;
  subjectId: string;
  from: string;
  to: string;
};

const PAGE_SIZE = 10;
const EMPTY_FILTERS: ResultFilters = {
  studentId: '',
  examinationId: '',
  subjectId: '',
  from: '',
  to: '',
};

function resultErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'DATE_RANGE_INVALID') {
      return 'The start date must not be later than the end date.';
    }
    if (error.code === 'RESULT_EXPORT_LIMIT_EXCEEDED') {
      return error.message;
    }
    if (error.code === 'RESULT_NOT_FOUND') {
      return 'The result no longer exists.';
    }
    if (error.kind === 'SERVER_UNAVAILABLE') {
      return 'Cannot reach the local examination server.';
    }
  }
  return error instanceof Error
    ? error.message
    : 'The result operation could not be completed.';
}

function localDateBoundary(date: string, end: boolean) {
  if (!date) return '';
  return new Date(
    `${date}T${end ? '23:59:59.999' : '00:00:00.000'}`,
  ).toISOString();
}

function resultQuery(filters: ResultFilters, page?: number) {
  const query = new URLSearchParams();
  if (page != null) {
    query.set('page', String(page));
    query.set('pageSize', String(PAGE_SIZE));
  }
  if (filters.studentId) query.set('studentId', filters.studentId);
  if (filters.examinationId) {
    query.set('examinationId', filters.examinationId);
  }
  if (filters.subjectId) query.set('subjectId', filters.subjectId);
  if (filters.from) query.set('from', localDateBoundary(filters.from, false));
  if (filters.to) query.set('to', localDateBoundary(filters.to, true));
  return query.toString();
}

function exportFilename(contentDisposition?: string) {
  const encoded = contentDisposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = contentDisposition?.match(/filename="?([^";]+)"?/i)?.[1];
  let candidate = encoded ?? plain;
  if (encoded) {
    try {
      candidate = decodeURIComponent(encoded);
    } catch {
      candidate = encoded;
    }
  }
  const safe = candidate
    ?.split(/[\\/]/)
    .pop()
    ?.replace(/[^A-Za-z0-9._-]/g, '_');
  return safe || `offline-exam-results-${new Date().toISOString().slice(0, 10)}.csv`;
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

function ResultDetailDialog({
  resultId,
  onClose,
}: {
  resultId: string | null;
  onClose: () => void;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['result-detail', resultId],
    queryFn: () => api.get<Result>(`/results/${resultId}`),
    enabled: Boolean(resultId),
  });

  return (
    <Dialog
      open={resultId != null}
      onClose={onClose}
      title="Result details"
      size="lg"
      footer={
        <Button type="button" variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {isLoading ? (
        <LoadingSkeleton lines={7} />
      ) : error ? (
        <ErrorState description={resultErrorMessage(error)} />
      ) : data ? (
        <div className="space-y-5">
          <div>
            <p className="text-lg font-semibold text-slate-900">
              {data.attempt.student.firstName} {data.attempt.student.lastName}
            </p>
            <p className="text-sm text-slate-500">
              {data.attempt.student.registrationNumber} ·{' '}
              {data.attempt.student.classLevel}
            </p>
          </div>

          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 p-3">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Examination
              </dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">
                {data.attempt.examination.name}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Subject
              </dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">
                {data.attempt.subject.name}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Score
              </dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">
                {data.score} / {data.attempt.totalQuestions}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Percentage
              </dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">
                {data.percentage.toFixed(2)}%
              </dd>
            </div>
          </dl>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg bg-success-50 p-3">
              <p className="text-lg font-semibold text-success-800">
                {data.correctAnswers}
              </p>
              <p className="text-xs text-success-700">Correct</p>
            </div>
            <div className="rounded-lg bg-danger-50 p-3">
              <p className="text-lg font-semibold text-danger-800">
                {data.incorrectAnswers}
              </p>
              <p className="text-xs text-danger-700">Incorrect</p>
            </div>
            <div className="rounded-lg bg-slate-100 p-3">
              <p className="text-lg font-semibold text-slate-800">
                {data.unansweredQuestions}
              </p>
              <p className="text-xs text-slate-600">Unanswered</p>
            </div>
          </div>

          <dl className="space-y-2 text-sm text-slate-700">
            <div>
              <dt className="inline font-medium text-slate-500">Started: </dt>
              <dd className="inline">
                {new Date(data.attempt.startedAt).toLocaleString()}
              </dd>
            </div>
            <div>
              <dt className="inline font-medium text-slate-500">Submitted: </dt>
              <dd className="inline">
                {data.attempt.submittedAt
                  ? new Date(data.attempt.submittedAt).toLocaleString()
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="inline font-medium text-slate-500">Duration: </dt>
              <dd className="inline">
                {data.attempt.durationSeconds == null
                  ? '—'
                  : `${data.attempt.durationSeconds} seconds`}
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
    </Dialog>
  );
}

export function AdminResults() {
  const [page, setPage] = useState(1);
  const [draftFilters, setDraftFilters] =
    useState<ResultFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<ResultFilters>(EMPTY_FILTERS);
  const [dateError, setDateError] = useState('');
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const [downloadedFilename, setDownloadedFilename] = useState('');

  const { data: studentsPage } = useQuery({
    queryKey: ['result-filter-students'],
    queryFn: () => api.getPage<Student>('/students?page=1&pageSize=100'),
  });
  const { data: examinationsPage } = useQuery({
    queryKey: ['catalogue-options', 'examinations'],
    queryFn: () =>
      api.getPage<CatalogueItem>('/examinations?page=1&pageSize=100'),
  });
  const { data: subjectsPage } = useQuery({
    queryKey: ['catalogue-options', 'subjects'],
    queryFn: () => api.getPage<CatalogueItem>('/subjects?page=1&pageSize=100'),
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['results', { page, ...filters }],
    queryFn: () =>
      api.getPage<Result>(`/results?${resultQuery(filters, page)}`),
  });

  const columns: Column<Result>[] = [
    {
      header: 'Student',
      render: (result) => (
        <div className="min-w-44">
          <p className="font-medium text-slate-900">
            {result.attempt.student.firstName}{' '}
            {result.attempt.student.lastName}
          </p>
          <p className="text-xs text-slate-500">
            {result.attempt.student.registrationNumber}
          </p>
        </div>
      ),
    },
    {
      header: 'Examination',
      render: (result) => result.attempt.examination.name,
    },
    {
      header: 'Subject',
      render: (result) => result.attempt.subject.name,
    },
    {
      header: 'Score',
      render: (result) => (
        <div className="whitespace-nowrap">
          <p className="font-semibold tabular-nums">
            {result.percentage.toFixed(2)}%
          </p>
          <p className="text-xs text-slate-500">
            {result.score}/{result.attempt.totalQuestions}
          </p>
        </div>
      ),
    },
    {
      header: 'Submitted',
      render: (result) =>
        new Date(
          result.attempt.submittedAt ?? result.createdAt,
        ).toLocaleDateString(),
    },
    {
      header: 'Actions',
      render: (result) => (
        <IconButton
          icon={Eye}
          size="sm"
          aria-label={`View result for ${result.attempt.student.registrationNumber}`}
          title="View result details"
          onClick={() => setSelectedResultId(result.id)}
        />
      ),
    },
  ];

  function validDateRange(candidate: ResultFilters) {
    if (candidate.from && candidate.to && candidate.from > candidate.to) {
      setDateError('The start date must not be later than the end date.');
      return false;
    }
    setDateError('');
    return true;
  }

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    if (!validDateRange(draftFilters)) return;
    setFilters(draftFilters);
    setPage(1);
    setDownloadError('');
    setDownloadedFilename('');
  }

  async function exportCsv() {
    if (downloading || !validDateRange(filters)) return;
    setDownloading(true);
    setDownloadProgress(null);
    setDownloadError('');
    setDownloadedFilename('');
    try {
      const query = resultQuery(filters);
      const response = await api.downloadResponse(
        `/results/export${query ? `?${query}` : ''}`,
        (loaded, total) => {
          setDownloadProgress(
            total && total > 0
              ? Math.min(100, Math.round((loaded / total) * 100))
              : null,
          );
        },
      );
      const filename = exportFilename(response.contentDisposition);
      saveBlob(response.blob, filename);
      setDownloadedFilename(filename);
    } catch (exportError) {
      setDownloadError(resultErrorMessage(exportError));
    } finally {
      setDownloading(false);
      setDownloadProgress(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Results"
        description="Filter, inspect and export authoritative submitted results."
        actions={
          <Button
            type="button"
            variant="secondary"
            loading={downloading}
            onClick={exportCsv}
          >
            <FileDown size={16} aria-hidden="true" />
            {downloading
              ? downloadProgress != null
                ? `Downloading ${downloadProgress}%`
                : 'Downloading…'
              : 'Export CSV'}
          </Button>
        }
      />

      <form
        className="rounded-xl border border-slate-200 bg-white p-4"
        onSubmit={applyFilters}
      >
        <h2 className="mb-3 flex items-center gap-2 section-title">
          <SlidersHorizontal size={18} aria-hidden="true" />
          Filters
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Select
            label="Student"
            value={draftFilters.studentId}
            options={[
              { value: '', label: 'All students' },
              ...(studentsPage?.items ?? []).map((student) => ({
                value: student.id,
                label: `${student.registrationNumber} — ${student.firstName} ${student.lastName}`,
              })),
            ]}
            onChange={(event) =>
              setDraftFilters((current) => ({
                ...current,
                studentId: event.target.value,
              }))
            }
          />
          <Select
            label="Examination"
            value={draftFilters.examinationId}
            options={[
              { value: '', label: 'All examinations' },
              ...(examinationsPage?.items ?? []).map((examination) => ({
                value: examination.id,
                label: `${examination.code} — ${examination.name}`,
              })),
            ]}
            onChange={(event) =>
              setDraftFilters((current) => ({
                ...current,
                examinationId: event.target.value,
              }))
            }
          />
          <Select
            label="Subject"
            value={draftFilters.subjectId}
            options={[
              { value: '', label: 'All subjects' },
              ...(subjectsPage?.items ?? []).map((subject) => ({
                value: subject.id,
                label: `${subject.code} — ${subject.name}`,
              })),
            ]}
            onChange={(event) =>
              setDraftFilters((current) => ({
                ...current,
                subjectId: event.target.value,
              }))
            }
          />
          <Input
            label="From date"
            type="date"
            value={draftFilters.from}
            max={draftFilters.to || undefined}
            onChange={(event) => {
              setDraftFilters((current) => ({
                ...current,
                from: event.target.value,
              }));
              setDateError('');
            }}
          />
          <Input
            label="To date"
            type="date"
            value={draftFilters.to}
            min={draftFilters.from || undefined}
            onChange={(event) => {
              setDraftFilters((current) => ({
                ...current,
                to: event.target.value,
              }));
              setDateError('');
            }}
          />
          <div className="flex items-end gap-2">
            <Button type="submit">Apply filters</Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setDraftFilters(EMPTY_FILTERS);
                setFilters(EMPTY_FILTERS);
                setDateError('');
                setDownloadError('');
                setDownloadedFilename('');
                setPage(1);
              }}
            >
              Clear
            </Button>
          </div>
        </div>
        {dateError && (
          <p role="alert" className="mt-3 text-sm text-danger-700">
            {dateError}
          </p>
        )}
      </form>

      {downloadError && <ErrorState description={downloadError} />}
      {downloadedFilename && (
        <div className="alert-success" aria-live="polite">
          Downloaded {downloadedFilename}
        </div>
      )}

      {isLoading ? (
        <LoadingSkeleton lines={8} />
      ) : error ? (
        <ErrorState description={resultErrorMessage(error)} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            keyExtractor={(result) => result.id}
            label="Results"
            emptyTitle="No results found"
            emptyDescription="Change the filters or wait for students to submit examinations."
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

      <ResultDetailDialog
        resultId={selectedResultId}
        onClose={() => setSelectedResultId(null)}
      />
    </div>
  );
}
