import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Archive,
  BookOpen,
  ListTree,
  Pencil,
  Plus,
  Trash2,
  UserCheck,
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
  Textarea,
  useToast,
  type Column,
} from '../components/ui';

type CatalogueItem = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

type Mapping = {
  examinationId: string;
  subjectId: string;
  defaultQuestionCount: number;
  durationMinutes?: number | null;
  isActive: boolean;
  subject: CatalogueItem;
};

type Topic = {
  id: string;
  subjectId: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

type CatalogueKind = 'examinations' | 'subjects';
type CatalogueForm = {
  code: string;
  name: string;
  description: string;
  isActive: boolean;
};

const PAGE_SIZE = 10;

function catalogueErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      EXAMINATION_CODE_EXISTS: 'An examination with that code already exists.',
      SUBJECT_CODE_EXISTS: 'A subject with that code already exists.',
      EXAMINATION_SUBJECT_EXISTS: 'That subject is already mapped to the examination.',
      TOPIC_NAME_EXISTS: 'That topic already exists for the selected subject.',
      EXAMINATION_HAS_ACTIVE_ATTEMPTS:
        'This examination has an attempt in progress and cannot be deactivated.',
      SUBJECT_HAS_ACTIVE_ATTEMPTS:
        'This subject has an attempt in progress and cannot be deactivated.',
      MAPPING_HAS_ACTIVE_ATTEMPTS:
        'This mapping is required by an attempt in progress and cannot be changed.',
      EXAMINATION_SUBJECT_NOT_FOUND: 'The examination-subject mapping no longer exists.',
    };
    if (error.code && messages[error.code]) return messages[error.code];
    if (error.kind === 'SERVER_UNAVAILABLE') {
      return 'Cannot reach the local examination server.';
    }
  }
  return error instanceof Error ? error.message : 'The operation could not be completed.';
}

function CatalogueFormDialog({
  kind,
  item,
  open,
  onClose,
}: {
  kind: CatalogueKind;
  item: CatalogueItem | null;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const creating = item == null;
  const singular = kind === 'examinations' ? 'examination' : 'subject';
  const [values, setValues] = useState<CatalogueForm>({
    code: '',
    name: '',
    description: '',
    isActive: true,
  });
  const [fieldError, setFieldError] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    setValues(
      item
        ? {
            code: item.code,
            name: item.name,
            description: item.description ?? '',
            isActive: item.isActive,
          }
        : { code: '', name: '', description: '', isActive: true },
    );
    setFieldError('');
    setFormError('');
  }, [item, open]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        code: values.code.trim(),
        name: values.name.trim(),
        ...(values.description.trim()
          ? { description: values.description.trim() }
          : {}),
        ...(creating ? { isActive: values.isActive } : {}),
      };
      return creating
        ? api.post<CatalogueItem>(`/${kind}`, body)
        : api.patch<CatalogueItem>(`/${kind}/${item.id}`, body);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['catalogue', kind] }),
        queryClient.invalidateQueries({ queryKey: ['catalogue-options', kind] }),
        ...(kind === 'examinations'
          ? [
              queryClient.invalidateQueries({
                queryKey: ['dashboard', 'examinations'],
              }),
            ]
          : []),
      ]);
      toast.success(`${singular[0].toUpperCase()}${singular.slice(1)} ${creating ? 'created' : 'updated'}.`);
      onClose();
    },
    onError: (error) => setFormError(catalogueErrorMessage(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (
      values.code.trim().length < 2 ||
      values.name.trim().length < 2
    ) {
      setFieldError('Code and name must each contain at least two characters.');
      return;
    }
    setFieldError('');
    setFormError('');
    save.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${creating ? 'Create' : 'Edit'} ${singular}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button form="catalogue-form" type="submit" loading={save.isPending}>
            {creating ? `Create ${singular}` : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="catalogue-form" className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Code"
            value={values.code}
            maxLength={50}
            onChange={(event) =>
              setValues((current) => ({ ...current, code: event.target.value }))
            }
          />
          <Input
            label="Name"
            value={values.name}
            maxLength={150}
            onChange={(event) =>
              setValues((current) => ({ ...current, name: event.target.value }))
            }
          />
        </div>
        <Textarea
          label="Description (optional)"
          value={values.description}
          maxLength={1000}
          rows={4}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              description: event.target.value,
            }))
          }
        />
        {creating && (
          <Checkbox
            label="Active"
            checked={values.isActive}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                isActive: event.target.checked,
              }))
            }
          />
        )}
        {fieldError && <p className="text-sm text-danger-600">{fieldError}</p>}
        {formError && <ErrorState description={formError} />}
      </form>
    </Dialog>
  );
}

function MappingFormDialog({
  examination,
  mapping,
  open,
  subjects,
  onClose,
}: {
  examination: CatalogueItem;
  mapping: Mapping | null;
  open: boolean;
  subjects: CatalogueItem[];
  onClose: () => void;
}) {
  const toast = useToast();
  const creating = mapping == null;
  const [subjectId, setSubjectId] = useState('');
  const [questionCount, setQuestionCount] = useState('10');
  const [duration, setDuration] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    setSubjectId(mapping?.subjectId ?? '');
    setQuestionCount(String(mapping?.defaultQuestionCount ?? 10));
    setDuration(
      mapping?.durationMinutes == null ? '' : String(mapping.durationMinutes),
    );
    setIsActive(mapping?.isActive ?? true);
    setFormError('');
  }, [mapping, open]);

  const save = useMutation({
    mutationFn: () => {
      const parsedCount = Number(questionCount);
      const parsedDuration = duration === '' ? null : Number(duration);
      const body = {
        defaultQuestionCount: parsedCount,
        durationMinutes: parsedDuration,
        ...(creating ? { subjectId, isActive } : {}),
      };
      return creating
        ? api.post<Mapping>(`/examinations/${examination.id}/subjects`, body)
        : api.patch<Mapping>(
            `/examinations/${examination.id}/subjects/${mapping.subjectId}`,
            body,
          );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['examination-mappings', examination.id],
      });
      toast.success(creating ? 'Subject mapped.' : 'Mapping updated.');
      onClose();
    },
    onError: (error) => setFormError(catalogueErrorMessage(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const count = Number(questionCount);
    const minutes = duration === '' ? null : Number(duration);
    if (!subjectId || !Number.isInteger(count) || count < 1 || count > 200) {
      setFormError('Choose a subject and enter a question count from 1 to 200.');
      return;
    }
    if (
      minutes != null &&
      (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
    ) {
      setFormError('Duration must be blank or a whole number from 1 to 1440.');
      return;
    }
    setFormError('');
    save.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${creating ? 'Add' : 'Edit'} subject mapping`}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="mapping-form" loading={save.isPending}>
            {creating ? 'Add subject' : 'Save mapping'}
          </Button>
        </>
      }
    >
      <form id="mapping-form" className="space-y-4" onSubmit={submit}>
        <Select
          label="Subject"
          value={subjectId}
          disabled={!creating}
          placeholder="Choose a subject"
          options={subjects.map((subject) => ({
            value: subject.id,
            label: `${subject.code} — ${subject.name}`,
          }))}
          onChange={(event) => setSubjectId(event.target.value)}
        />
        <Input
          label="Default question count"
          type="number"
          min={1}
          max={200}
          step={1}
          value={questionCount}
          onChange={(event) => setQuestionCount(event.target.value)}
        />
        <Input
          label="Duration in minutes (optional)"
          type="number"
          min={1}
          max={1440}
          step={1}
          value={duration}
          onChange={(event) => setDuration(event.target.value)}
        />
        {creating && (
          <Checkbox
            label="Active mapping"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
          />
        )}
        {formError && <ErrorState description={formError} />}
      </form>
    </Dialog>
  );
}

function MappingManager({
  examination,
  onClose,
}: {
  examination: CatalogueItem | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Mapping | null>(null);
  const [confirmation, setConfirmation] = useState<{
    mapping: Mapping;
    operation: 'deactivate' | 'remove';
  } | null>(null);
  const { data: mappingsPage, isLoading, error } = useQuery({
    queryKey: ['examination-mappings', examination?.id, { page: 1, pageSize: 100 }],
    queryFn: () =>
      api.getPage<Mapping>(
        `/examinations/${examination?.id}/subjects?page=1&pageSize=100`,
      ),
    enabled: Boolean(examination),
  });
  const { data: subjectsPage } = useQuery({
    queryKey: ['catalogue-options', 'subjects'],
    queryFn: () => api.getPage<CatalogueItem>('/subjects?page=1&pageSize=100'),
    enabled: Boolean(examination),
  });

  const setMappingActive = useMutation({
    mutationFn: ({ mapping, active }: { mapping: Mapping; active: boolean }) =>
      api.patch<Mapping>(
        `/examinations/${mapping.examinationId}/subjects/${mapping.subjectId}`,
        { isActive: active },
      ),
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ['examination-mappings', variables.mapping.examinationId],
      });
      toast.success(variables.active ? 'Mapping activated.' : 'Mapping deactivated.');
      setConfirmation(null);
    },
    onError: (mutationError) => toast.error(catalogueErrorMessage(mutationError)),
  });

  const removeMapping = useMutation({
    mutationFn: (mapping: Mapping) =>
      api.remove<Mapping>(
        `/examinations/${mapping.examinationId}/subjects/${mapping.subjectId}`,
      ),
    onSuccess: async (_, mapping) => {
      await queryClient.invalidateQueries({
        queryKey: ['examination-mappings', mapping.examinationId],
      });
      toast.success(
        'Mapping removal completed. Historical dependencies, when present, remain inactive.',
      );
      setConfirmation(null);
    },
    onError: (mutationError) => toast.error(catalogueErrorMessage(mutationError)),
  });

  const mappings = mappingsPage?.items ?? [];

  return (
    <>
      <Dialog
        open={examination != null}
        onClose={onClose}
        title={`Subject mappings${examination ? ` — ${examination.code}` : ''}`}
        size="lg"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Button
              type="button"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus size={16} aria-hidden="true" />
              Add subject
            </Button>
          </>
        }
      >
        {isLoading ? (
          <LoadingSkeleton lines={5} />
        ) : error ? (
          <ErrorState description={catalogueErrorMessage(error)} />
        ) : mappings.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="No mapped subjects"
            description="Add an existing subject to this examination."
          />
        ) : (
          <div className="max-h-[28rem] space-y-2 overflow-y-auto">
            {mappings.map((mapping) => (
              <div
                key={mapping.subjectId}
                className="flex flex-col gap-3 rounded-lg border border-slate-200 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-medium text-slate-900">
                      {mapping.subject.name}
                    </p>
                    <StatusBadge
                      status={mapping.isActive ? 'active' : 'inactive'}
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {mapping.defaultQuestionCount} questions
                    {mapping.durationMinutes != null
                      ? ` · ${mapping.durationMinutes} minutes`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <IconButton
                    icon={Pencil}
                    size="sm"
                    aria-label={`Edit mapping for ${mapping.subject.name}`}
                    title="Edit mapping"
                    onClick={() => {
                      setEditing(mapping);
                      setFormOpen(true);
                    }}
                  />
                  {mapping.isActive ? (
                    <IconButton
                      icon={Archive}
                      size="sm"
                      aria-label={`Deactivate mapping for ${mapping.subject.name}`}
                      title="Deactivate mapping"
                      onClick={() =>
                        setConfirmation({ mapping, operation: 'deactivate' })
                      }
                    />
                  ) : (
                    <IconButton
                      icon={UserCheck}
                      size="sm"
                      aria-label={`Activate mapping for ${mapping.subject.name}`}
                      title="Activate mapping"
                      onClick={() =>
                        setMappingActive.mutate({ mapping, active: true })
                      }
                    />
                  )}
                  <IconButton
                    icon={Trash2}
                    size="sm"
                    aria-label={`Remove mapping for ${mapping.subject.name}`}
                    title="Remove mapping"
                    className="text-danger-600"
                    onClick={() =>
                      setConfirmation({ mapping, operation: 'remove' })
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      {examination && (
        <MappingFormDialog
          examination={examination}
          mapping={editing}
          open={formOpen}
          subjects={subjectsPage?.items ?? []}
          onClose={() => setFormOpen(false)}
        />
      )}

      <ConfirmationDialog
        open={confirmation != null}
        onClose={() => setConfirmation(null)}
        onConfirm={() => {
          if (!confirmation) return;
          if (confirmation.operation === 'remove') {
            removeMapping.mutate(confirmation.mapping);
          } else {
            setMappingActive.mutate({
              mapping: confirmation.mapping,
              active: false,
            });
          }
        }}
        title={
          confirmation?.operation === 'remove'
            ? 'Remove subject mapping'
            : 'Deactivate subject mapping'
        }
        message={
          confirmation?.operation === 'remove'
            ? 'Remove this subject mapping? The backend will retain it as inactive when historical attempts depend on it.'
            : 'Deactivate this subject mapping? Students will no longer see it.'
        }
        confirmLabel={
          confirmation?.operation === 'remove' ? 'Remove mapping' : 'Deactivate'
        }
        variant="danger"
        loading={removeMapping.isPending || setMappingActive.isPending}
      />
    </>
  );
}

function CataloguePage({ kind }: { kind: CatalogueKind }) {
  const toast = useToast();
  const navigate = useNavigate();
  const examinationPage = kind === 'examinations';
  const title = examinationPage ? 'Examinations' : 'Subjects';
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogueItem | null>(null);
  const [statusTarget, setStatusTarget] = useState<CatalogueItem | null>(null);
  const [mappingExamination, setMappingExamination] =
    useState<CatalogueItem | null>(null);

  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  if (search) query.set('search', search);
  if (status) query.set('isActive', status);

  const { data, isLoading, error } = useQuery({
    queryKey: ['catalogue', kind, { page, search, status }],
    queryFn: () => api.getPage<CatalogueItem>(`/${kind}?${query.toString()}`),
  });

  const setActive = useMutation({
    mutationFn: ({ item, active }: { item: CatalogueItem; active: boolean }) =>
      api.patch<CatalogueItem>(
        `/${kind}/${item.id}/${active ? 'activate' : 'deactivate'}`,
        {},
      ),
    onSuccess: async (_, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['catalogue', kind] }),
        queryClient.invalidateQueries({ queryKey: ['catalogue-options', kind] }),
        ...(examinationPage
          ? [
              queryClient.invalidateQueries({
                queryKey: ['dashboard', 'examinations'],
              }),
            ]
          : []),
      ]);
      toast.success(variables.active ? 'Record activated.' : 'Record deactivated.');
      setStatusTarget(null);
    },
    onError: (mutationError) => toast.error(catalogueErrorMessage(mutationError)),
  });

  const columns: Column<CatalogueItem>[] = [
    { header: 'Code', accessor: 'code' },
    {
      header: 'Name',
      render: (item) => (
        <div>
          <p className="font-medium text-slate-900">{item.name}</p>
          {item.description && (
            <p className="max-w-md truncate text-xs text-slate-500">
              {item.description}
            </p>
          )}
        </div>
      ),
    },
    {
      header: 'Status',
      render: (item) => (
        <StatusBadge status={item.isActive ? 'active' : 'inactive'} />
      ),
    },
    {
      header: 'Actions',
      className: 'whitespace-nowrap',
      render: (item) => (
        <div className="flex items-center gap-1">
          <IconButton
            icon={Pencil}
            size="sm"
            aria-label={`Edit ${item.name}`}
            title="Edit"
            onClick={() => {
              setEditing(item);
              setFormOpen(true);
            }}
          />
          {examinationPage ? (
            <IconButton
              icon={BookOpen}
              size="sm"
              aria-label={`Manage subject mappings for ${item.name}`}
              title="Manage subject mappings"
              onClick={() => setMappingExamination(item)}
            />
          ) : (
            <IconButton
              icon={ListTree}
              size="sm"
              aria-label={`Manage topics for ${item.name}`}
              title="Manage topics"
              onClick={() => navigate(`/admin/topics?subjectId=${item.id}`)}
            />
          )}
          <IconButton
            icon={item.isActive ? Archive : UserCheck}
            size="sm"
            aria-label={`${item.isActive ? 'Deactivate' : 'Activate'} ${item.name}`}
            title={item.isActive ? 'Deactivate' : 'Activate'}
            onClick={() =>
              item.isActive
                ? setStatusTarget(item)
                : setActive.mutate({ item, active: true })
            }
          />
        </div>
      ),
    },
  ];

  function applySearch(event: FormEvent) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description={`Manage ${title.toLowerCase()} stored on the local server.`}
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Add {examinationPage ? 'examination' : 'subject'}
          </Button>
        }
      />

      <form
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end"
        onSubmit={applySearch}
      >
        <SearchInput
          label="Search"
          placeholder="Code, name, or description"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          onClear={() => {
            setSearchInput('');
            setSearch('');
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
        <Button type="submit">Search</Button>
      </form>

      {isLoading ? (
        <LoadingSkeleton lines={7} />
      ) : error ? (
        <ErrorState description={catalogueErrorMessage(error)} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            keyExtractor={(item) => item.id}
            label={title}
            emptyTitle={`No ${title.toLowerCase()} found`}
            emptyDescription="Try changing the search or status filter."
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

      <CatalogueFormDialog
        kind={kind}
        item={editing}
        open={formOpen}
        onClose={() => setFormOpen(false)}
      />
      <ConfirmationDialog
        open={statusTarget != null}
        onClose={() => setStatusTarget(null)}
        onConfirm={() => {
          if (statusTarget) setActive.mutate({ item: statusTarget, active: false });
        }}
        title={`Deactivate ${examinationPage ? 'examination' : 'subject'}`}
        message={`Deactivate ${statusTarget?.name ?? 'this record'}? It will no longer be available to students.`}
        confirmLabel="Deactivate"
        variant="danger"
        loading={setActive.isPending}
      />
      <MappingManager
        examination={mappingExamination}
        onClose={() => setMappingExamination(null)}
      />
    </div>
  );
}

export function AdminExaminations() {
  return <CataloguePage kind="examinations" />;
}

export function AdminSubjects() {
  return <CataloguePage kind="subjects" />;
}

function TopicFormDialog({
  subjectId,
  topic,
  open,
  onClose,
}: {
  subjectId: string;
  topic: Topic | null;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const creating = topic == null;
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(topic?.name ?? '');
    setDescription(topic?.description ?? '');
    setIsActive(topic?.isActive ?? true);
    setFormError('');
  }, [open, topic]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(creating ? { isActive } : {}),
      };
      return creating
        ? api.post<Topic>(`/subjects/${subjectId}/topics`, body)
        : api.patch<Topic>(`/topics/${topic.id}`, body);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['topics', subjectId],
      });
      toast.success(creating ? 'Topic created.' : 'Topic updated.');
      onClose();
    },
    onError: (error) => setFormError(catalogueErrorMessage(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2) {
      setFormError('Topic name must contain at least two characters.');
      return;
    }
    setFormError('');
    save.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${creating ? 'Create' : 'Edit'} topic`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button form="topic-form" type="submit" loading={save.isPending}>
            {creating ? 'Create topic' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="topic-form" className="space-y-4" onSubmit={submit}>
        <Input
          label="Name"
          value={name}
          maxLength={150}
          onChange={(event) => setName(event.target.value)}
        />
        <Textarea
          label="Description (optional)"
          value={description}
          maxLength={1000}
          rows={4}
          onChange={(event) => setDescription(event.target.value)}
        />
        {creating && (
          <Checkbox
            label="Active"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
          />
        )}
        {formError && <ErrorState description={formError} />}
      </form>
    </Dialog>
  );
}

export function AdminTopics() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const subjectId = searchParams.get('subjectId') ?? '';
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Topic | null>(null);
  const [statusTarget, setStatusTarget] = useState<Topic | null>(null);

  const { data: subjectsPage, isLoading: subjectsLoading } = useQuery({
    queryKey: ['catalogue-options', 'subjects'],
    queryFn: () => api.getPage<CatalogueItem>('/subjects?page=1&pageSize=100'),
  });
  const topicQuery = new URLSearchParams({
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  if (search) topicQuery.set('search', search);
  if (status) topicQuery.set('isActive', status);
  const { data, isLoading, error } = useQuery({
    queryKey: ['topics', subjectId, { page, search, status }],
    queryFn: () =>
      api.getPage<Topic>(
        `/subjects/${subjectId}/topics?${topicQuery.toString()}`,
      ),
    enabled: Boolean(subjectId),
  });

  const setActive = useMutation({
    mutationFn: ({ topic, active }: { topic: Topic; active: boolean }) =>
      api.patch<Topic>(
        `/topics/${topic.id}/${active ? 'activate' : 'deactivate'}`,
        {},
      ),
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ['topics', variables.topic.subjectId],
      });
      toast.success(variables.active ? 'Topic activated.' : 'Topic deactivated.');
      setStatusTarget(null);
    },
    onError: (mutationError) => toast.error(catalogueErrorMessage(mutationError)),
  });

  const columns: Column<Topic>[] = [
    {
      header: 'Topic',
      render: (topic) => (
        <div>
          <p className="font-medium text-slate-900">{topic.name}</p>
          {topic.description && (
            <p className="max-w-md truncate text-xs text-slate-500">
              {topic.description}
            </p>
          )}
        </div>
      ),
    },
    {
      header: 'Status',
      render: (topic) => (
        <StatusBadge status={topic.isActive ? 'active' : 'inactive'} />
      ),
    },
    {
      header: 'Actions',
      render: (topic) => (
        <div className="flex items-center gap-1">
          <IconButton
            icon={Pencil}
            size="sm"
            aria-label={`Edit ${topic.name}`}
            title="Edit topic"
            onClick={() => {
              setEditing(topic);
              setFormOpen(true);
            }}
          />
          <IconButton
            icon={topic.isActive ? Archive : UserCheck}
            size="sm"
            aria-label={`${topic.isActive ? 'Deactivate' : 'Activate'} ${topic.name}`}
            title={topic.isActive ? 'Deactivate topic' : 'Activate topic'}
            onClick={() =>
              topic.isActive
                ? setStatusTarget(topic)
                : setActive.mutate({ topic, active: true })
            }
          />
        </div>
      ),
    },
  ];

  function applySearch(event: FormEvent) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Topics"
        description="Choose a subject, then manage its topics."
        actions={
          <Button
            disabled={!subjectId}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Add topic
          </Button>
        }
      />

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-[minmax(14rem,0.5fr)_minmax(0,1fr)_11rem_auto] sm:items-end">
        <Select
          label="Subject"
          value={subjectId}
          placeholder={subjectsLoading ? 'Loading subjects' : 'Choose a subject'}
          options={(subjectsPage?.items ?? []).map((subject) => ({
            value: subject.id,
            label: `${subject.code} — ${subject.name}`,
          }))}
          onChange={(event) => {
            setSearchParams(
              event.target.value ? { subjectId: event.target.value } : {},
            );
            setPage(1);
          }}
        />
        <form className="contents" onSubmit={applySearch}>
          <SearchInput
            label="Search topics"
            value={searchInput}
            placeholder="Name or description"
            onChange={(event) => setSearchInput(event.target.value)}
            onClear={() => {
              setSearchInput('');
              setSearch('');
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
          <Button type="submit" disabled={!subjectId}>
            Search
          </Button>
        </form>
      </div>

      {!subjectId ? (
        <EmptyState
          icon={ListTree}
          title="Choose a subject"
          description="Topics are always managed within a subject."
        />
      ) : isLoading ? (
        <LoadingSkeleton lines={7} />
      ) : error ? (
        <ErrorState description={catalogueErrorMessage(error)} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            keyExtractor={(topic) => topic.id}
            label="Topics"
            emptyTitle="No topics found"
            emptyDescription="Create a topic or change the filters."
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

      {subjectId && (
        <TopicFormDialog
          subjectId={subjectId}
          topic={editing}
          open={formOpen}
          onClose={() => setFormOpen(false)}
        />
      )}
      <ConfirmationDialog
        open={statusTarget != null}
        onClose={() => setStatusTarget(null)}
        onConfirm={() => {
          if (statusTarget) {
            setActive.mutate({ topic: statusTarget, active: false });
          }
        }}
        title="Deactivate topic"
        message={`Deactivate ${statusTarget?.name ?? 'this topic'}? Students will no longer see it.`}
        confirmLabel="Deactivate"
        variant="danger"
        loading={setActive.isPending}
      />
    </div>
  );
}
