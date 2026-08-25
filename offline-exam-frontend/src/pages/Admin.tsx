import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  CircleHelp,
  ClipboardList,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  DataTable,
  ErrorState,
  PageHeader,
  StatCard,
  type Column,
} from '../components/ui';

type Health = {
  status: string;
};

type Result = {
  id: string;
  percentage: number;
  createdAt: string;
  attempt: {
    student: {
      firstName: string;
      lastName: string;
      registrationNumber: string;
    };
    examination: { name: string };
    subject: { name: string };
  };
};

export function Admin() {
  const { data: health, error: healthError } = useQuery({
    queryKey: ['dashboard', 'health'],
    queryFn: () => api.get<Health>('/system/health'),
  });
  const { data: students, error: studentsError } = useQuery({
    queryKey: ['dashboard', 'students'],
    queryFn: () => api.getPage<unknown>('/students?page=1&pageSize=1'),
  });
  const { data: examinations, error: examinationsError } = useQuery({
    queryKey: ['dashboard', 'examinations', 'active'],
    queryFn: () =>
      api.getPage<unknown>('/examinations?page=1&pageSize=1&isActive=true'),
  });
  const { data: questions, error: questionsError } = useQuery({
    queryKey: ['dashboard', 'questions', 'published'],
    queryFn: () =>
      api.getPage<unknown>('/questions?page=1&pageSize=1&status=PUBLISHED'),
  });
  const { data: results, error: resultsError } = useQuery({
    queryKey: ['dashboard', 'results'],
    queryFn: () => api.getPage<Result>('/results?page=1&pageSize=5'),
  });
  const dashboardError =
    healthError ??
    studentsError ??
    examinationsError ??
    questionsError ??
    resultsError;

  const columns: Column<Result>[] = [
    {
      header: 'Student',
      render: (result) => (
        <div>
          {result.attempt.student.firstName}{' '}
          {result.attempt.student.lastName}
          <span className="block text-xs text-slate-500">
            {result.attempt.student.registrationNumber}
          </span>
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
        <span className="font-semibold tabular-nums">
          {result.percentage.toFixed(1)}%
        </span>
      ),
    },
    {
      header: 'Date',
      render: (result) =>
        new Date(result.createdAt).toLocaleDateString(),
    },
  ];

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Current totals and recent activity from this examination server."
      />

      {dashboardError && (
        <div className="mb-5">
          <ErrorState description={(dashboardError as Error).message} />
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          icon={Users}
          label="Total students"
          value={students?.pagination.total ?? '—'}
        />
        <StatCard
          icon={ClipboardList}
          label="Active exams"
          value={examinations?.pagination.total ?? '—'}
        />
        <StatCard
          icon={CircleHelp}
          label="Published questions"
          value={questions?.pagination.total ?? '—'}
        />
        <StatCard
          icon={BarChart3}
          label="Completed results"
          value={results?.pagination.total ?? '—'}
        />
        <StatCard
          icon={Activity}
          label="System health"
          value={
            <span className="capitalize">
              {health?.status ?? 'Checking…'}
            </span>
          }
          iconClassName={
            health?.status === 'ok'
              ? 'text-success-700'
              : 'text-warning-700'
          }
        />
      </div>

      <section className="mt-8">
        <h2 className="section-title">Quick links</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { to: '/admin/students', label: 'Students', icon: Users },
            {
              to: '/admin/examinations',
              label: 'Examinations',
              icon: ClipboardList,
            },
            {
              to: '/admin/questions',
              label: 'Questions',
              icon: CircleHelp,
            },
            { to: '/admin/results', label: 'Results', icon: BarChart3 },
            {
              to: '/admin/health',
              label: 'System health',
              icon: Activity,
            },
          ].map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              className="card flex items-center gap-3 p-4 transition-colors hover:border-primary-400"
              to={to}
            >
              <Icon
                size={18}
                className="text-primary-700"
                aria-hidden="true"
              />
              <span className="font-medium text-slate-900">{label}</span>
            </Link>
          ))}
        </div>
      </section>

      <h2 className="mb-3 mt-8 section-title">Recent results</h2>
      <DataTable
        columns={columns}
        rows={results?.items ?? []}
        keyExtractor={(result) => result.id}
        emptyTitle="No results yet"
        emptyDescription="Results will appear here once students complete examinations."
      />
    </>
  );
}
