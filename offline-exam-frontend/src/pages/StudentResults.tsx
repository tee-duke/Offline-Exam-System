import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle,
  CircleMinus,
  History,
  XCircle,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  StatusBadge,
} from '../components/ui';

type StudentResult = {
  id: string;
  attemptId: string;
  correctAnswers: number;
  incorrectAnswers: number;
  unansweredQuestions: number;
  score: number;
  percentage: number;
  createdAt: string;
  attempt: {
    id: string;
    status: string;
    totalQuestions: number;
    submittedAt?: string | null;
    examination: { id: string; code: string; name: string };
    subject: { id: string; code: string; name: string };
  };
};

type Correction = {
  question: string;
  questionText: string;
  selectedOptionId: string | null;
  selectedAnswer: string | null;
  correctOptionId: string | null;
  correctAnswer: string | null;
  isCorrect: boolean;
  explanation?: string | null;
};

function resultErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.kind === 'SERVER_UNAVAILABLE') {
      return 'Cannot reach the local examination server. Check the school network and try again.';
    }
    if (error.code === 'RESULT_NOT_FOUND') return 'This result could not be found.';
    if (error.code === 'ATTEMPT_NOT_FOUND') return 'The examination attempt could not be found.';
    if (error.code === 'CORRECTIONS_DISABLED') {
      return 'Corrections are disabled by the administrator.';
    }
    if (error.code === 'CORRECTIONS_NOT_AVAILABLE') {
      return 'Corrections are not available until the examination has been submitted.';
    }
    if (error.kind === 'FORBIDDEN') {
      return 'You are not allowed to view this result.';
    }
  }
  return error instanceof Error ? error.message : 'The result could not be loaded.';
}

export function ResultSummary() {
  const { id } = useParams();
  const { data: result, isLoading, error } = useQuery({
    queryKey: ['result', id],
    queryFn: () => api.get<StudentResult>(`/results/${id}`),
    enabled: Boolean(id),
  });

  if (isLoading) return <LoadingSkeleton lines={7} />;
  if (error || !result) {
    return <ErrorState description={resultErrorMessage(error)} />;
  }

  const submittedAt = result.attempt.submittedAt ?? result.createdAt;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', href: '/student' },
          { label: 'Result history', href: '/student/results' },
          { label: 'Result' },
        ]}
        title="Examination result"
        description={`${result.attempt.examination.name} · ${result.attempt.subject.name}`}
        actions={
          <Link className="btn btn-secondary" to="/student">
            <ArrowLeft size={16} aria-hidden="true" />
            Dashboard
          </Link>
        }
      />

      <section className="card">
        <div className="flex flex-col gap-5 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm text-slate-500">Score</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-slate-950">
              {result.score} / {result.attempt.totalQuestions}
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-sm text-slate-500">Percentage</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-primary-800">
              {result.percentage.toFixed(1)}%
            </p>
          </div>
        </div>

        <dl className="grid gap-4 py-5 text-sm sm:grid-cols-3">
          <div>
            <dt className="flex items-center gap-2 text-slate-500">
              <CheckCircle size={17} className="text-success-600" aria-hidden="true" />
              Correct
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
              {result.correctAnswers}
            </dd>
          </div>
          <div>
            <dt className="flex items-center gap-2 text-slate-500">
              <XCircle size={17} className="text-danger-600" aria-hidden="true" />
              Incorrect
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
              {result.incorrectAnswers}
            </dd>
          </div>
          <div>
            <dt className="flex items-center gap-2 text-slate-500">
              <CircleMinus size={17} className="text-slate-500" aria-hidden="true" />
              Unanswered
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
              {result.unansweredQuestions}
            </dd>
          </div>
        </dl>

        <div className="border-t border-slate-200 pt-4 text-sm">
          <span className="text-slate-500">Submitted </span>
          <time className="font-medium text-slate-800" dateTime={submittedAt}>
            {new Date(submittedAt).toLocaleString()}
          </time>
        </div>
      </section>

      <div className="flex flex-wrap gap-3">
        <Link
          className="btn btn-primary"
          to={`/student/results/${result.id}/corrections`}
        >
          <CheckCircle size={16} aria-hidden="true" />
          View corrections
        </Link>
        <Link className="btn btn-secondary" to="/student/results">
          <History size={16} aria-hidden="true" />
          Result history
        </Link>
      </div>
    </div>
  );
}

export function Corrections() {
  const { id } = useParams();
  const {
    data: result,
    isLoading: resultLoading,
    error: resultError,
  } = useQuery({
    queryKey: ['result', id],
    queryFn: () => api.get<StudentResult>(`/results/${id}`),
    enabled: Boolean(id),
  });
  const {
    data: corrections = [],
    isLoading: correctionsLoading,
    error: correctionsError,
  } = useQuery({
    queryKey: ['corrections', result?.attempt.id],
    queryFn: () =>
      api.get<Correction[]>(`/attempts/${result?.attempt.id}/corrections`),
    enabled: Boolean(result?.attempt.id),
    retry: false,
  });

  if (resultLoading || correctionsLoading) return <LoadingSkeleton lines={9} />;
  if (resultError || !result) {
    return <ErrorState description={resultErrorMessage(resultError)} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', href: '/student' },
          { label: 'Result', href: `/student/results/${result.id}` },
          { label: 'Corrections' },
        ]}
        title="Corrections"
        description={`${result.attempt.examination.name} · ${result.attempt.subject.name}`}
        actions={
          <Link className="btn btn-secondary" to={`/student/results/${result.id}`}>
            <ArrowLeft size={16} aria-hidden="true" />
            Result summary
          </Link>
        }
      />

      {correctionsError ? (
        <ErrorState description={resultErrorMessage(correctionsError)} />
      ) : corrections.length === 0 ? (
        <EmptyState
          icon={CircleMinus}
          title="No corrections available"
          description="The server did not return correction details for this result."
        />
      ) : (
        <div className="space-y-4">
          {corrections.map((correction, index) => {
            const unanswered = correction.selectedAnswer == null;
            const Icon = unanswered
              ? CircleMinus
              : correction.isCorrect
                ? CheckCircle
                : XCircle;
            const status = unanswered
              ? 'Unanswered'
              : correction.isCorrect
                ? 'Correct'
                : 'Incorrect';
            const iconClass = unanswered
              ? 'text-slate-500'
              : correction.isCorrect
                ? 'text-success-600'
                : 'text-danger-600';

            return (
              <article key={index} className="card space-y-4">
                <div className="flex items-start gap-3">
                  <Icon
                    size={20}
                    className={`mt-0.5 flex-shrink-0 ${iconClass}`}
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Question {index + 1} · {status}
                    </p>
                    <h2 className="mt-1 font-semibold leading-6 text-slate-900">
                      {correction.questionText || correction.question}
                    </h2>
                  </div>
                </div>

                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-50 px-3 py-3">
                    <dt className="text-slate-500">Your answer</dt>
                    <dd className="mt-1 font-medium text-slate-900">
                      {correction.selectedAnswer ?? 'Unanswered'}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-3 py-3">
                    <dt className="text-slate-500">Correct answer</dt>
                    <dd className="mt-1 font-medium text-slate-900">
                      {correction.correctAnswer ?? 'Unavailable'}
                    </dd>
                  </div>
                </dl>

                {correction.explanation && (
                  <div className="border-t border-slate-200 pt-3 text-sm text-slate-700">
                    <span className="font-medium">Explanation: </span>
                    <span className="whitespace-pre-wrap">{correction.explanation}</span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

const HISTORY_PAGE_SIZE = 10;

export function ResultHistory() {
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = useQuery({
    queryKey: ['results', 'student', { page, pageSize: HISTORY_PAGE_SIZE }],
    queryFn: () =>
      api.getPage<StudentResult>(
        `/results?page=${page}&pageSize=${HISTORY_PAGE_SIZE}`,
      ),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', href: '/student' },
          { label: 'Result history' },
        ]}
        title="Result history"
        description="Your submitted examinations, newest first."
        actions={
          <Link className="btn btn-secondary" to="/student">
            <ArrowLeft size={16} aria-hidden="true" />
            Dashboard
          </Link>
        }
      />

      {isLoading ? (
        <LoadingSkeleton lines={7} />
      ) : error ? (
        <ErrorState description={resultErrorMessage(error)} />
      ) : !data?.items.length ? (
        <EmptyState
          icon={History}
          title="No result history"
          description="Submitted examination results will appear here."
        />
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <ul className="divide-y divide-slate-200">
              {data.items.map((result) => (
                <li key={result.id}>
                  <Link
                    className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 sm:flex-row sm:items-center sm:justify-between"
                    to={`/student/results/${result.id}`}
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {result.attempt.examination.name}
                      </p>
                      <p className="muted mt-1">{result.attempt.subject.name}</p>
                    </div>
                    <div className="flex items-center gap-3 sm:text-right">
                      <StatusBadge
                        status="success"
                        label={`${result.percentage.toFixed(1)}%`}
                      />
                      <time
                        className="text-xs text-slate-500"
                        dateTime={result.createdAt}
                      >
                        {new Date(result.createdAt).toLocaleDateString()}
                      </time>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <Pagination
            page={data.pagination.page}
            pageSize={data.pagination.pageSize}
            total={data.pagination.total}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
