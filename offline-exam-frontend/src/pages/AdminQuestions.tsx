import { type FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Archive,
  CheckCircle,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { queryClient } from '../lib/queryClient';
import {
  Button,
  ConfirmationDialog,
  DataTable,
  Dialog,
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
  isActive: boolean;
};

type Mapping = {
  examinationId: string;
  subjectId: string;
  isActive: boolean;
  subject: CatalogueItem;
};

type Topic = {
  id: string;
  subjectId: string;
  name: string;
  isActive: boolean;
};

type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';
type QuestionStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

type QuestionOption = {
  id: string;
  label: string;
  optionText: string;
  position: number;
  isCorrect: boolean;
};

type Question = {
  id: string;
  examinationId: string;
  subjectId: string;
  topicId?: string | null;
  questionText: string;
  explanation?: string | null;
  year?: number | null;
  difficulty: Difficulty;
  status: QuestionStatus;
  source?: string | null;
  createdAt: string;
  updatedAt: string;
  options: QuestionOption[];
  examination: Pick<CatalogueItem, 'id' | 'code' | 'name'>;
  subject: Pick<CatalogueItem, 'id' | 'code' | 'name'>;
  topic?: Pick<Topic, 'id' | 'name'> | null;
};

type QuestionFormState = {
  examinationId: string;
  subjectId: string;
  topicId: string;
  questionText: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  year: string;
  difficulty: Difficulty;
  status: Exclude<QuestionStatus, 'ARCHIVED'>;
  source: string;
};

const PAGE_SIZE = 10;
const CURRENT_MAX_YEAR = new Date().getFullYear() + 1;
const EMPTY_FORM: QuestionFormState = {
  examinationId: '',
  subjectId: '',
  topicId: '',
  questionText: '',
  options: ['', ''],
  correctIndex: 0,
  explanation: '',
  year: '',
  difficulty: 'MEDIUM',
  status: 'DRAFT',
  source: '',
};

function questionErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      QUESTION_DUPLICATE:
        'An exact duplicate question already exists for this examination and subject.',
      QUESTION_OPTION_DUPLICATE: 'Every option must have unique text.',
      QUESTION_OPTIONS_TOO_FEW: 'At least two options are required.',
      QUESTION_OPTION_EMPTY: 'Question options cannot be empty.',
      QUESTION_CORRECT_OPTION_INVALID:
        'Exactly one option must be marked as correct.',
      QUESTION_TEXT_INVALID:
        'Question text must contain at least five characters.',
      EXAMINATION_SUBJECT_MAPPING_NOT_FOUND:
        'The selected subject is not mapped to this examination.',
      TOPIC_NOT_FOUND: 'The selected topic no longer exists.',
      TOPIC_SUBJECT_MISMATCH:
        'The selected topic does not belong to this subject.',
      QUESTION_STATUS_TRANSITION_INVALID:
        'An archived question cannot be published directly.',
    };
    if (error.code && messages[error.code]) return messages[error.code];
    if (error.kind === 'SERVER_UNAVAILABLE') {
      return 'Cannot reach the local examination server.';
    }
  }
  return error instanceof Error
    ? error.message
    : 'The operation could not be completed.';
}

function questionStatusBadge(status: QuestionStatus) {
  if (status === 'PUBLISHED') {
    return <StatusBadge status="active" label="Published" />;
  }
  if (status === 'DRAFT') {
    return <StatusBadge status="pending" label="Draft" />;
  }
  return <StatusBadge status="inactive" label="Archived" />;
}

function QuestionFormDialog({
  open,
  question,
  examinations,
  onClose,
}: {
  open: boolean;
  question: Question | null;
  examinations: CatalogueItem[];
  onClose: () => void;
}) {
  const toast = useToast();
  const creating = question == null;
  const [values, setValues] = useState<QuestionFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    setValues(
      question
        ? {
            examinationId: question.examinationId,
            subjectId: question.subjectId,
            topicId: question.topicId ?? '',
            questionText: question.questionText,
            options: question.options.map((option) => option.optionText),
            correctIndex: Math.max(
              0,
              question.options.findIndex((option) => option.isCorrect),
            ),
            explanation: question.explanation ?? '',
            year: question.year == null ? '' : String(question.year),
            difficulty: question.difficulty,
            status:
              question.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
            source: question.source ?? '',
          }
        : EMPTY_FORM,
    );
    setFormError('');
  }, [open, question]);

  const { data: mappingsPage, isLoading: mappingsLoading } = useQuery({
    queryKey: [
      'question-form-mappings',
      values.examinationId,
      { page: 1, pageSize: 100 },
    ],
    queryFn: () =>
      api.getPage<Mapping>(
        `/examinations/${values.examinationId}/subjects?page=1&pageSize=100`,
      ),
    enabled: open && Boolean(values.examinationId),
  });
  const { data: topicsPage, isLoading: topicsLoading } = useQuery({
    queryKey: [
      'question-form-topics',
      values.subjectId,
      { page: 1, pageSize: 100 },
    ],
    queryFn: () =>
      api.getPage<Topic>(
        `/subjects/${values.subjectId}/topics?page=1&pageSize=100`,
      ),
    enabled: open && Boolean(values.subjectId),
  });

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        examinationId: values.examinationId,
        subjectId: values.subjectId,
        topicId: values.topicId || null,
        questionText: values.questionText,
        options: values.options.map((optionText, index) => ({
          optionText,
          isCorrect: index === values.correctIndex,
        })),
        explanation: values.explanation || null,
        year: values.year === '' ? null : Number(values.year),
        difficulty: values.difficulty,
        source: values.source || null,
        ...(creating ? { status: values.status } : {}),
      };
      return creating
        ? api.post<Question>('/questions', payload)
        : api.patch<Question>(`/questions/${question.id}`, payload);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['questions'] }),
        queryClient.invalidateQueries({
          queryKey: ['dashboard', 'questions'],
        }),
      ]);
      toast.success(creating ? 'Question created.' : 'Question updated.');
      onClose();
    },
    onError: (error) => setFormError(questionErrorMessage(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!values.examinationId || !values.subjectId) {
      setFormError('Choose an examination and a mapped subject.');
      return;
    }
    if (values.options.length < 2 || values.options.length > 10) {
      setFormError('Questions must have between two and ten options.');
      return;
    }
    if (
      values.year !== '' &&
      (!Number.isInteger(Number(values.year)) ||
        Number(values.year) < 1900 ||
        Number(values.year) > CURRENT_MAX_YEAR)
    ) {
      setFormError(`Year must be between 1900 and ${CURRENT_MAX_YEAR}.`);
      return;
    }
    setFormError('');
    save.mutate();
  }

  function removeOption(index: number) {
    if (values.options.length <= 2) return;
    setValues((current) => {
      const options = current.options.filter((_, optionIndex) => optionIndex !== index);
      let correctIndex = current.correctIndex;
      if (index === correctIndex) correctIndex = 0;
      else if (index < correctIndex) correctIndex -= 1;
      return { ...current, options, correctIndex };
    });
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={creating ? 'Create question' : 'Edit question'}
      size="lg"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="question-form"
            loading={save.isPending}
          >
            {creating ? 'Create question' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="question-form" className="space-y-5" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Examination"
            value={values.examinationId}
            placeholder="Choose an examination"
            options={examinations.map((item) => ({
              value: item.id,
              label: `${item.code} — ${item.name}`,
            }))}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                examinationId: event.target.value,
                subjectId: '',
                topicId: '',
              }))
            }
          />
          <Select
            label="Subject"
            value={values.subjectId}
            disabled={!values.examinationId || mappingsLoading}
            placeholder={
              mappingsLoading ? 'Loading subjects' : 'Choose a mapped subject'
            }
            options={(mappingsPage?.items ?? []).map((mapping) => ({
              value: mapping.subjectId,
              label: `${mapping.subject.code} — ${mapping.subject.name}`,
            }))}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                subjectId: event.target.value,
                topicId: '',
              }))
            }
          />
        </div>

        <Select
          label="Topic (optional)"
          value={values.topicId}
          disabled={!values.subjectId || topicsLoading}
          options={[
            { value: '', label: 'No topic' },
            ...(topicsPage?.items ?? []).map((topic) => ({
              value: topic.id,
              label: topic.name,
            })),
          ]}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              topicId: event.target.value,
            }))
          }
        />

        <Textarea
          label="Question text"
          value={values.questionText}
          rows={4}
          maxLength={2000}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              questionText: event.target.value,
            }))
          }
        />

        <fieldset>
          <div className="mb-2 flex items-center justify-between gap-3">
            <legend className="label-text">Answer options</legend>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={values.options.length >= 10}
              onClick={() =>
                setValues((current) => ({
                  ...current,
                  options: [...current.options, ''],
                }))
              }
            >
              <Plus size={14} aria-hidden="true" />
              Add option
            </Button>
          </div>
          <p className="mb-3 text-xs text-slate-500">
            Select the single correct answer. Labels are assigned by the server.
          </p>
          <div className="space-y-3">
            {values.options.map((option, index) => (
              <div
                key={index}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2"
              >
                <input
                  type="radio"
                  name="correct-option"
                  checked={values.correctIndex === index}
                  aria-label={`Mark option ${String.fromCharCode(65 + index)} as correct`}
                  onChange={() =>
                    setValues((current) => ({
                      ...current,
                      correctIndex: index,
                    }))
                  }
                  className="h-4 w-4 accent-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
                />
                <Input
                  aria-label={`Option ${String.fromCharCode(65 + index)}`}
                  value={option}
                  maxLength={1000}
                  placeholder={`Option ${String.fromCharCode(65 + index)}`}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      options: current.options.map((value, optionIndex) =>
                        optionIndex === index ? event.target.value : value,
                      ),
                    }))
                  }
                />
                <IconButton
                  type="button"
                  icon={Trash2}
                  size="sm"
                  disabled={values.options.length <= 2}
                  aria-label={`Remove option ${String.fromCharCode(65 + index)}`}
                  title="Remove option"
                  onClick={() => removeOption(index)}
                />
              </div>
            ))}
          </div>
        </fieldset>

        <Textarea
          label="Explanation (optional)"
          value={values.explanation}
          rows={3}
          maxLength={4000}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              explanation: event.target.value,
            }))
          }
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Year (optional)"
            type="number"
            min={1900}
            max={CURRENT_MAX_YEAR}
            step={1}
            value={values.year}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                year: event.target.value,
              }))
            }
          />
          <Select
            label="Difficulty"
            value={values.difficulty}
            options={[
              { value: 'EASY', label: 'Easy' },
              { value: 'MEDIUM', label: 'Medium' },
              { value: 'HARD', label: 'Hard' },
            ]}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                difficulty: event.target.value as Difficulty,
              }))
            }
          />
        </div>

        <Input
          label="Source (optional)"
          value={values.source}
          maxLength={250}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              source: event.target.value,
            }))
          }
        />

        {creating ? (
          <Select
            label="Initial status"
            value={values.status}
            options={[
              { value: 'DRAFT', label: 'Draft' },
              { value: 'PUBLISHED', label: 'Published' },
            ]}
            hint="Status changes after creation use Publish or Archive."
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                status: event.target.value as 'DRAFT' | 'PUBLISHED',
              }))
            }
          />
        ) : (
          <div>
            <p className="label-text mb-1">Status</p>
            {questionStatusBadge(question.status)}
            <p className="mt-1 text-xs text-slate-500">
              Status changes use the actions in the question list.
            </p>
          </div>
        )}

        {formError && <ErrorState description={formError} />}
      </form>
    </Dialog>
  );
}

export function AdminQuestions() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState({
    search: '',
    examinationId: '',
    subjectId: '',
    topicId: '',
    year: '',
    difficulty: '',
    status: '',
  });
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Question | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Question | null>(null);

  const { data: examinationsPage } = useQuery({
    queryKey: ['catalogue-options', 'examinations'],
    queryFn: () =>
      api.getPage<CatalogueItem>('/examinations?page=1&pageSize=100'),
  });
  const { data: allSubjectsPage } = useQuery({
    queryKey: ['catalogue-options', 'subjects'],
    queryFn: () => api.getPage<CatalogueItem>('/subjects?page=1&pageSize=100'),
  });
  const { data: filterMappingsPage } = useQuery({
    queryKey: [
      'question-filter-mappings',
      filters.examinationId,
      { page: 1, pageSize: 100 },
    ],
    queryFn: () =>
      api.getPage<Mapping>(
        `/examinations/${filters.examinationId}/subjects?page=1&pageSize=100`,
      ),
    enabled: Boolean(filters.examinationId),
  });
  const { data: filterTopicsPage } = useQuery({
    queryKey: [
      'question-filter-topics',
      filters.subjectId,
      { page: 1, pageSize: 100 },
    ],
    queryFn: () =>
      api.getPage<Topic>(
        `/subjects/${filters.subjectId}/topics?page=1&pageSize=100`,
      ),
    enabled: Boolean(filters.subjectId),
  });

  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  Object.entries(filters).forEach(([key, value]) => {
    if (
      key === 'year' &&
      value &&
      (!Number.isInteger(Number(value)) ||
        Number(value) < 1900 ||
        Number(value) > CURRENT_MAX_YEAR)
    ) {
      return;
    }
    if (value) query.set(key, value);
  });
  const { data, isLoading, error } = useQuery({
    queryKey: ['questions', { page, ...filters }],
    queryFn: () => api.getPage<Question>(`/questions?${query.toString()}`),
  });

  const publish = useMutation({
    mutationFn: (question: Question) =>
      api.patch<Question>(`/questions/${question.id}/publish`, {}),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['questions'] }),
        queryClient.invalidateQueries({
          queryKey: ['dashboard', 'questions'],
        }),
      ]);
      toast.success('Question published.');
    },
    onError: (mutationError) =>
      toast.error(questionErrorMessage(mutationError)),
  });

  const archive = useMutation({
    mutationFn: (question: Question) =>
      api.patch<Question>(`/questions/${question.id}/archive`, {}),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['questions'] }),
        queryClient.invalidateQueries({
          queryKey: ['dashboard', 'questions'],
        }),
      ]);
      toast.success('Question archived.');
      setArchiveTarget(null);
    },
    onError: (mutationError) =>
      toast.error(questionErrorMessage(mutationError)),
  });

  const columns: Column<Question>[] = [
    {
      header: 'Question',
      render: (question) => (
        <div className="min-w-64">
          <p className="line-clamp-2 font-medium text-slate-900">
            {question.questionText}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {question.examination.code} · {question.subject.code}
            {question.topic ? ` · ${question.topic.name}` : ''}
          </p>
        </div>
      ),
    },
    {
      header: 'Details',
      render: (question) => (
        <div className="whitespace-nowrap text-xs text-slate-600">
          <p className="capitalize">{question.difficulty.toLowerCase()}</p>
          <p>{question.year ?? 'No year'}</p>
        </div>
      ),
    },
    {
      header: 'Status',
      render: (question) => questionStatusBadge(question.status),
    },
    {
      header: 'Actions',
      className: 'whitespace-nowrap',
      render: (question) => (
        <div className="flex items-center gap-1">
          <IconButton
            icon={Pencil}
            size="sm"
            aria-label={`Edit question: ${question.questionText}`}
            title="Edit question"
            onClick={() => {
              setEditing(question);
              setFormOpen(true);
            }}
          />
          {question.status === 'DRAFT' && (
            <IconButton
              icon={CheckCircle}
              size="sm"
              aria-label={`Publish question: ${question.questionText}`}
              title="Publish question"
              disabled={publish.isPending}
              onClick={() => publish.mutate(question)}
            />
          )}
          {question.status !== 'ARCHIVED' && (
            <IconButton
              icon={Archive}
              size="sm"
              aria-label={`Archive question: ${question.questionText}`}
              title="Archive question"
              onClick={() => setArchiveTarget(question)}
            />
          )}
        </div>
      ),
    },
  ];

  const subjectOptions = filters.examinationId
    ? (filterMappingsPage?.items ?? []).map((mapping) => mapping.subject)
    : allSubjectsPage?.items ?? [];

  function applySearch(event: FormEvent) {
    event.preventDefault();
    setFilters((current) => ({ ...current, search: searchInput.trim() }));
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Questions"
        description="Create, filter, publish and archive questions stored on this server."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Add question
          </Button>
        }
      />

      <form
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-4"
        onSubmit={applySearch}
      >
        <SearchInput
          label="Search"
          value={searchInput}
          placeholder="Question, explanation, or source"
          onChange={(event) => setSearchInput(event.target.value)}
          onClear={() => {
            setSearchInput('');
            setFilters((current) => ({ ...current, search: '' }));
            setPage(1);
          }}
        />
        <Select
          label="Examination"
          value={filters.examinationId}
          options={[
            { value: '', label: 'All examinations' },
            ...(examinationsPage?.items ?? []).map((item) => ({
              value: item.id,
              label: `${item.code} — ${item.name}`,
            })),
          ]}
          onChange={(event) => {
            setFilters((current) => ({
              ...current,
              examinationId: event.target.value,
              subjectId: '',
              topicId: '',
            }));
            setPage(1);
          }}
        />
        <Select
          label="Subject"
          value={filters.subjectId}
          options={[
            { value: '', label: 'All subjects' },
            ...subjectOptions.map((item) => ({
              value: item.id,
              label: `${item.code} — ${item.name}`,
            })),
          ]}
          onChange={(event) => {
            setFilters((current) => ({
              ...current,
              subjectId: event.target.value,
              topicId: '',
            }));
            setPage(1);
          }}
        />
        <Select
          label="Topic"
          value={filters.topicId}
          disabled={!filters.subjectId}
          options={[
            { value: '', label: 'All topics' },
            ...(filterTopicsPage?.items ?? []).map((topic) => ({
              value: topic.id,
              label: topic.name,
            })),
          ]}
          onChange={(event) => {
            setFilters((current) => ({
              ...current,
              topicId: event.target.value,
            }));
            setPage(1);
          }}
        />
        <Input
          label="Year"
          type="number"
          min={1900}
          max={CURRENT_MAX_YEAR}
          value={filters.year}
          placeholder="All years"
          onChange={(event) => {
            setFilters((current) => ({
              ...current,
              year: event.target.value,
            }));
            setPage(1);
          }}
        />
        <Select
          label="Difficulty"
          value={filters.difficulty}
          options={[
            { value: '', label: 'All difficulties' },
            { value: 'EASY', label: 'Easy' },
            { value: 'MEDIUM', label: 'Medium' },
            { value: 'HARD', label: 'Hard' },
          ]}
          onChange={(event) => {
            setFilters((current) => ({
              ...current,
              difficulty: event.target.value,
            }));
            setPage(1);
          }}
        />
        <Select
          label="Status"
          value={filters.status}
          options={[
            { value: '', label: 'All statuses' },
            { value: 'DRAFT', label: 'Draft' },
            { value: 'PUBLISHED', label: 'Published' },
            { value: 'ARCHIVED', label: 'Archived' },
          ]}
          onChange={(event) => {
            setFilters((current) => ({
              ...current,
              status: event.target.value,
            }));
            setPage(1);
          }}
        />
        <div className="flex items-end gap-2">
          <Button type="submit">Search</Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setSearchInput('');
              setFilters({
                search: '',
                examinationId: '',
                subjectId: '',
                topicId: '',
                year: '',
                difficulty: '',
                status: '',
              });
              setPage(1);
            }}
          >
            Clear
          </Button>
        </div>
      </form>

      {isLoading ? (
        <LoadingSkeleton lines={8} />
      ) : error ? (
        <ErrorState description={questionErrorMessage(error)} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            keyExtractor={(question) => question.id}
            label="Questions"
            emptyTitle="No questions found"
            emptyDescription="Create a question or change the filters."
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

      <QuestionFormDialog
        open={formOpen}
        question={editing}
        examinations={examinationsPage?.items ?? []}
        onClose={() => setFormOpen(false)}
      />

      <ConfirmationDialog
        open={archiveTarget != null}
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => {
          if (archiveTarget) archive.mutate(archiveTarget);
        }}
        title="Archive question"
        message="Archive this question? It will no longer be selected for new attempts."
        confirmLabel="Archive"
        variant="danger"
        loading={archive.isPending}
      />
    </div>
  );
}
