import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Eye,
  KeyRound,
  Pencil,
  Plus,
  UserCheck,
  UserX,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { queryClient } from '../lib/queryClient';
import {
  Button,
  Checkbox,
  ConfirmationDialog,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  useToast,
  type Column,
} from '../components/ui';

type Student = {
  id: string;
  registrationNumber: string;
  firstName: string;
  lastName: string;
  classLevel: string;
  isActive: boolean;
  pinConfigured: boolean;
  createdAt: string;
  updatedAt: string;
};

type StudentFormValues = {
  registrationNumber: string;
  firstName: string;
  lastName: string;
  classLevel: string;
  pin: string;
  isActive: boolean;
};

type StudentResult = {
  id: string;
  percentage: number;
  createdAt: string;
  attempt: {
    totalQuestions: number;
    examination: { name: string };
    subject: { name: string };
  };
};

const PAGE_SIZE = 10;
const emptyForm: StudentFormValues = {
  registrationNumber: '',
  firstName: '',
  lastName: '',
  classLevel: '',
  pin: '',
  isActive: true,
};

function adminErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'REGISTRATION_NUMBER_EXISTS') {
      return 'A student with that registration number already exists.';
    }
    if (error.kind === 'SERVER_UNAVAILABLE') {
      return 'Cannot reach the local examination server.';
    }
  }
  return error instanceof Error ? error.message : 'The operation could not be completed.';
}

function validateStudentForm(values: StudentFormValues, creating: boolean) {
  const errors: Partial<Record<keyof StudentFormValues, string>> = {};
  if (!values.registrationNumber.trim()) {
    errors.registrationNumber = 'Registration number is required.';
  }
  if (!values.firstName.trim()) errors.firstName = 'First name is required.';
  if (!values.lastName.trim()) errors.lastName = 'Last name is required.';
  if (!values.classLevel.trim()) errors.classLevel = 'Class level is required.';
  if (creating && values.pin && !/^\d{4,12}$/.test(values.pin)) {
    errors.pin = 'PIN must contain 4 to 12 digits.';
  }
  return errors;
}

function StudentFormDialog({
  student,
  open,
  onClose,
}: {
  student: Student | null;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const creating = student == null;
  const [values, setValues] = useState<StudentFormValues>(emptyForm);
  const [errors, setErrors] = useState<
    Partial<Record<keyof StudentFormValues, string>>
  >({});
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    setValues(
      student
        ? {
            registrationNumber: student.registrationNumber,
            firstName: student.firstName,
            lastName: student.lastName,
            classLevel: student.classLevel,
            pin: '',
            isActive: student.isActive,
          }
        : emptyForm,
    );
    setErrors({});
    setFormError('');
  }, [open, student]);

  const save = useMutation({
    mutationFn: () => {
      const profile = {
        registrationNumber: values.registrationNumber.trim(),
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        classLevel: values.classLevel.trim(),
      };
      if (creating) {
        return api.post<Student>('/students', {
          ...profile,
          ...(values.pin ? { pin: values.pin } : {}),
          isActive: values.isActive,
        });
      }
      return api.patch<Student>(`/students/${student.id}`, profile);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['students'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard', 'students'] }),
      ]);
      toast.success(creating ? 'Student created.' : 'Student updated.');
      onClose();
    },
    onError: (error) => setFormError(adminErrorMessage(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const nextErrors = validateStudentForm(values, creating);
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0) return;
    save.mutate();
  }

  function update<K extends keyof StudentFormValues>(
    key: K,
    value: StudentFormValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setFormError('');
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={creating ? 'Create student' : 'Edit student'}
      size="lg"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="student-form" loading={save.isPending}>
            {creating ? 'Create student' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="student-form" className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
        <Input
          label="Registration number"
          value={values.registrationNumber}
          error={errors.registrationNumber}
          maxLength={50}
          autoComplete="off"
          onChange={(event) => update('registrationNumber', event.target.value)}
        />
        <Input
          label="Class level"
          value={values.classLevel}
          error={errors.classLevel}
          maxLength={50}
          onChange={(event) => update('classLevel', event.target.value)}
        />
        <Input
          label="First name"
          value={values.firstName}
          error={errors.firstName}
          maxLength={100}
          onChange={(event) => update('firstName', event.target.value)}
        />
        <Input
          label="Last name"
          value={values.lastName}
          error={errors.lastName}
          maxLength={100}
          onChange={(event) => update('lastName', event.target.value)}
        />
        {creating && (
          <>
            <Input
              label="PIN (optional)"
              type="password"
              inputMode="numeric"
              value={values.pin}
              error={errors.pin}
              hint="Use 4 to 12 digits. The PIN cannot be viewed later."
              autoComplete="new-password"
              onChange={(event) => update('pin', event.target.value)}
            />
            <div className="pt-6">
              <Checkbox
                label="Active account"
                checked={values.isActive}
                onChange={(event) => update('isActive', event.target.checked)}
              />
            </div>
          </>
        )}
        {formError && (
          <div className="sm:col-span-2">
            <ErrorState description={formError} />
          </div>
        )}
      </form>
    </Dialog>
  );
}

function PinDialog({
  student,
  onClose,
}: {
  student: Student | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');

  useEffect(() => {
    setPin('');
    setPinError('');
  }, [student]);

  const updatePin = useMutation({
    mutationFn: (operation: 'SET' | 'REMOVE') => {
      if (!student) throw new Error('Choose a student first.');
      return api.patch<Student>(`/students/${student.id}/pin`, {
        operation,
        ...(operation === 'SET' ? { pin } : {}),
      });
    },
    onSuccess: async (_, operation) => {
      await queryClient.invalidateQueries({ queryKey: ['students'] });
      toast.success(operation === 'SET' ? 'Student PIN updated.' : 'Student PIN removed.');
      onClose();
    },
    onError: (error) => setPinError(adminErrorMessage(error)),
  });

  function setStudentPin(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{4,12}$/.test(pin)) {
      setPinError('PIN must contain 4 to 12 digits.');
      return;
    }
    setPinError('');
    updatePin.mutate('SET');
  }

  return (
    <Dialog
      open={student != null}
      onClose={onClose}
      title={`Manage PIN${student ? ` — ${student.registrationNumber}` : ''}`}
      footer={
        <>
          {student?.pinConfigured && (
            <Button
              type="button"
              variant="danger"
              loading={updatePin.isPending && updatePin.variables === 'REMOVE'}
              disabled={updatePin.isPending}
              onClick={() => updatePin.mutate('REMOVE')}
            >
              Remove PIN
            </Button>
          )}
          <Button type="submit" form="pin-form" loading={updatePin.isPending && updatePin.variables === 'SET'}>
            Set PIN
          </Button>
        </>
      }
    >
      <form id="pin-form" onSubmit={setStudentPin}>
        <Input
          label="New PIN"
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          value={pin}
          error={pinError}
          hint="Enter 4 to 12 digits. Existing PINs are never displayed."
          onChange={(event) => {
            setPin(event.target.value);
            setPinError('');
          }}
        />
      </form>
    </Dialog>
  );
}

function StudentHistoryDialog({
  student,
  onClose,
}: {
  student: Student | null;
  onClose: () => void;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['student-results', student?.id, { page: 1, pageSize: 10 }],
    queryFn: () =>
      api.getPage<StudentResult>(
        `/students/${student?.id}/results?page=1&pageSize=10`,
      ),
    enabled: Boolean(student),
  });

  return (
    <Dialog
      open={student != null}
      onClose={onClose}
      title={`Result history${student ? ` — ${student.registrationNumber}` : ''}`}
      size="lg"
      footer={
        <Button type="button" variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {isLoading ? (
        <LoadingSkeleton lines={5} />
      ) : error ? (
        <ErrorState description={adminErrorMessage(error)} />
      ) : !data?.items.length ? (
        <EmptyState
          title="No results"
          description="This student has no submitted examination results."
        />
      ) : (
        <div className="max-h-96 space-y-2 overflow-y-auto">
          {data.items.map((result) => (
            <div
              key={result.id}
              className="flex flex-col gap-2 rounded-lg border border-slate-200 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-medium text-slate-900">
                  {result.attempt.examination.name}
                </p>
                <p className="text-xs text-slate-500">
                  {result.attempt.subject.name} · {result.attempt.totalQuestions} questions
                </p>
              </div>
              <div className="sm:text-right">
                <p className="font-semibold tabular-nums text-primary-800">
                  {result.percentage.toFixed(1)}%
                </p>
                <time className="text-xs text-slate-500" dateTime={result.createdAt}>
                  {new Date(result.createdAt).toLocaleDateString()}
                </time>
              </div>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}

export function AdminStudents() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [classLevel, setClassLevel] = useState('');
  const [status, setStatus] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [pinStudent, setPinStudent] = useState<Student | null>(null);
  const [historyStudent, setHistoryStudent] = useState<Student | null>(null);
  const [deactivationTarget, setDeactivationTarget] = useState<Student | null>(null);

  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  if (search) query.set('search', search);
  if (classLevel.trim()) query.set('classLevel', classLevel.trim());
  if (status) query.set('isActive', status);

  const { data, isLoading, error } = useQuery({
    queryKey: ['students', { page, pageSize: PAGE_SIZE, search, classLevel, status }],
    queryFn: () => api.getPage<Student>(`/students?${query.toString()}`),
  });

  const setActive = useMutation({
    mutationFn: ({ student, active }: { student: Student; active: boolean }) =>
      api.patch<Student>(
        `/students/${student.id}/${active ? 'activate' : 'deactivate'}`,
        {},
      ),
    onSuccess: async (_, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['students'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard', 'students'] }),
      ]);
      toast.success(variables.active ? 'Student activated.' : 'Student deactivated.');
      setDeactivationTarget(null);
    },
    onError: (mutationError) => toast.error(adminErrorMessage(mutationError)),
  });

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  const columns: Column<Student>[] = [
    {
      header: 'Student',
      render: (student) => (
        <div>
          <p className="font-medium text-slate-900">
            {student.firstName} {student.lastName}
          </p>
          <p className="text-xs text-slate-500">{student.registrationNumber}</p>
        </div>
      ),
    },
    { header: 'Class', accessor: 'classLevel' },
    {
      header: 'Status',
      render: (student) => (
        <StatusBadge
          status={student.isActive ? 'active' : 'inactive'}
          label={student.isActive ? 'Active' : 'Inactive'}
        />
      ),
    },
    {
      header: 'PIN',
      render: (student) => (student.pinConfigured ? 'Configured' : 'Not set'),
    },
    {
      header: 'Actions',
      className: 'whitespace-nowrap',
      render: (student) => (
        <div className="flex items-center gap-1">
          <IconButton
            icon={Pencil}
            size="sm"
            aria-label={`Edit ${student.registrationNumber}`}
            title="Edit student"
            onClick={() => {
              setEditing(student);
              setFormOpen(true);
            }}
          />
          <IconButton
            icon={KeyRound}
            size="sm"
            aria-label={`Manage PIN for ${student.registrationNumber}`}
            title="Manage PIN"
            onClick={() => setPinStudent(student)}
          />
          <IconButton
            icon={Eye}
            size="sm"
            aria-label={`View results for ${student.registrationNumber}`}
            title="View result history"
            onClick={() => setHistoryStudent(student)}
          />
          {student.isActive ? (
            <IconButton
              icon={UserX}
              size="sm"
              aria-label={`Deactivate ${student.registrationNumber}`}
              title="Deactivate student"
              className="text-danger-600"
              onClick={() => setDeactivationTarget(student)}
            />
          ) : (
            <IconButton
              icon={UserCheck}
              size="sm"
              aria-label={`Activate ${student.registrationNumber}`}
              title="Activate student"
              className="text-success-700"
              disabled={setActive.isPending}
              onClick={() => setActive.mutate({ student, active: true })}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Students"
        description="Create, update, and manage student access."
        actions={
          <Button
            type="button"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Add student
          </Button>
        }
      />

      <form
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-[minmax(0,1fr)_12rem_10rem_auto] md:items-end"
        onSubmit={applyFilters}
      >
        <SearchInput
          label="Search"
          placeholder="Name or registration number"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          onClear={() => {
            setSearchInput('');
            setSearch('');
            setPage(1);
          }}
        />
        <Input
          label="Class level"
          placeholder="All classes"
          value={classLevel}
          maxLength={50}
          onChange={(event) => {
            setClassLevel(event.target.value);
            setPage(1);
          }}
        />
        <Select
          label="Status"
          value={status}
          options={[
            { value: '', label: 'All statuses' },
            { value: 'true', label: 'Active' },
            { value: 'false', label: 'Inactive' },
          ]}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        />
        <Button type="submit">Apply</Button>
      </form>

      {isLoading ? (
        <LoadingSkeleton lines={7} />
      ) : error ? (
        <ErrorState description={adminErrorMessage(error)} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            keyExtractor={(student) => student.id}
            label="Students"
            emptyTitle="No students found"
            emptyDescription="Try changing the search or filters."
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

      <StudentFormDialog
        student={editing}
        open={formOpen}
        onClose={() => setFormOpen(false)}
      />
      <PinDialog student={pinStudent} onClose={() => setPinStudent(null)} />
      <StudentHistoryDialog
        student={historyStudent}
        onClose={() => setHistoryStudent(null)}
      />
      <ConfirmationDialog
        open={deactivationTarget != null}
        onClose={() => setDeactivationTarget(null)}
        onConfirm={() => {
          if (deactivationTarget) {
            setActive.mutate({ student: deactivationTarget, active: false });
          }
        }}
        title="Deactivate student"
        message={`Deactivate ${deactivationTarget?.registrationNumber ?? 'this student'}? Existing attempts and results will be preserved.`}
        confirmLabel="Deactivate"
        variant="danger"
        loading={setActive.isPending}
      />
    </div>
  );
}
