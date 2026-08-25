import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ChevronRight,
  ClipboardList,
  History,
  Play,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../stores/auth';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
} from '../components/ui';

type Examination = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  isActive: boolean;
};

const supportedExaminationCodes = new Set(['WAEC', 'NECO', 'JAMB']);

type PublicSettings = {
  schoolName: string;
  serverDisplayName: string;
};

type RecentResult = {
  id: string;
  percentage: number;
  createdAt: string;
  attempt: {
    examination: { name: string };
    subject: { name: string };
    totalQuestions: number;
  };
};

function readErrorMessage(error: unknown) {
  if (error instanceof ApiError && error.kind === 'SERVER_UNAVAILABLE') {
    return 'Cannot reach the local exam server. Confirm that you are connected to the school network.';
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}

export function StudentDashboard() {
  const user = useAuth((state) => state.user);
  const student = user?.role === 'STUDENT' ? user : null;

  const { data: settings } = useQuery({
    queryKey: ['public-settings'],
    queryFn: () => api.get<PublicSettings>('/system/public-settings'),
  });

  const {
    data: examinationsPage,
    isLoading: examinationsLoading,
    error: examinationsError,
  } = useQuery({
    queryKey: ['examinations', 'student', { page: 1, pageSize: 100 }],
    queryFn: () =>
      api.getPage<Examination>('/examinations?page=1&pageSize=100'),
  });

  const {
    data: resultsPage,
    isLoading: resultsLoading,
    error: resultsError,
  } = useQuery({
    queryKey: ['results', 'student', { page: 1, pageSize: 5 }],
    queryFn: () => api.getPage<RecentResult>('/results?page=1&pageSize=5'),
  });

  const examinations = (examinationsPage?.items ?? []).filter(
    (examination) =>
      examination.isActive && supportedExaminationCodes.has(examination.code),
  );
  const recentResults = resultsPage?.items ?? [];

  return (
    <div className="space-y-8">
      <PageHeader
        title={`Welcome${student?.firstName ? `, ${student.firstName}` : ''}`}
        description={
          settings?.schoolName
            ? `${settings.schoolName} examination dashboard`
            : 'Student examination dashboard'
        }
        actions={
          <a className="btn btn-primary" href="#available-examinations">
            <Play size={16} aria-hidden="true" />
            Start quiz
          </a>
        }
      />

      <section className="card">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Student profile
            </p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">
              {student?.name ?? 'Student'}
            </h2>
            {settings?.serverDisplayName && (
              <p className="muted mt-1">{settings.serverDisplayName}</p>
            )}
          </div>
          <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">Registration number</dt>
              <dd className="mt-1 font-medium text-slate-900">
                {student?.registrationNumber ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Class level</dt>
              <dd className="mt-1 font-medium text-slate-900">
                {student?.classLevel ?? '—'}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2">
            <History size={19} className="text-primary-700" aria-hidden="true" />
            <div>
              <h2 className="section-title">Recent results</h2>
              <p className="muted mt-1">Your five most recently submitted examinations.</p>
            </div>
          </div>
          <Link
            className="text-sm font-semibold text-primary-700 hover:text-primary-900"
            to="/student/results"
          >
            View history
          </Link>
        </div>

        {resultsLoading ? (
          <LoadingSkeleton lines={4} />
        ) : resultsError ? (
          <ErrorState description={readErrorMessage(resultsError)} />
        ) : recentResults.length === 0 ? (
          <EmptyState
            icon={History}
            title="No recent results"
            description="Completed examinations will appear here."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <ul className="divide-y divide-slate-200">
              {recentResults.map((result) => (
                <li key={result.id}>
                  <Link
                    className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 sm:flex-row sm:items-center sm:justify-between"
                    to={`/student/results/${result.id}`}
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {result.attempt.examination.name}
                      </p>
                      <p className="muted mt-1">
                        {result.attempt.subject.name} · {result.attempt.totalQuestions} questions
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusBadge
                        status="success"
                        label={`${result.percentage.toFixed(1)}%`}
                      />
                      <time className="text-xs text-slate-500" dateTime={result.createdAt}>
                        {new Date(result.createdAt).toLocaleDateString()}
                      </time>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section id="available-examinations" className="scroll-mt-24 space-y-4">
        <div className="flex items-center gap-2">
          <ClipboardList size={19} className="text-primary-700" aria-hidden="true" />
          <div>
            <h2 className="section-title">Choose an examination</h2>
            <p className="muted mt-1">
              Only examinations currently available to students are shown.
            </p>
          </div>
        </div>

        {examinationsLoading ? (
          <LoadingSkeleton lines={4} />
        ) : examinationsError ? (
          <ErrorState description={readErrorMessage(examinationsError)} />
        ) : examinations.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No examinations available"
            description="There are no active examinations available right now."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {examinations.map((examination) => (
              <Link
                key={examination.id}
                className="card flex items-start justify-between gap-4 transition-colors hover:border-primary-400 focus-visible:border-primary-500"
                to={`/student/exams/${examination.id}`}
              >
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-primary-700">
                    {examination.code}
                  </p>
                  <h3 className="font-semibold text-slate-900">{examination.name}</h3>
                  {examination.description && (
                    <p className="muted mt-1">{examination.description}</p>
                  )}
                </div>
                <ChevronRight
                  size={18}
                  className="mt-0.5 flex-shrink-0 text-primary-700"
                  aria-hidden="true"
                />
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
