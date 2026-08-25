import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueries, useQuery } from '@tanstack/react-query';
import { useBlocker, useNavigate, useParams } from 'react-router-dom';
import { BookOpen, ChevronLeft, ChevronRight, Clock3, ClipboardList, Play } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { queryClient } from '../lib/queryClient';
import { useAuth } from '../stores/auth';
import {
  Button,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  PageHeader,
  SaveStatus,
  StatusBadge,
  type SaveState,
} from '../components/ui';

/* ── Types ──────────────────────────────────────────────────────────────── */

type QuestionOption = { id: string; label: string; optionText: string };
type Q = {
  id: string;
  questionId: string;
  position: number;
  section?: string | null;
  questionText: string;
  answer?: { selectedOptionId: string; answeredAt?: string } | null;
  options: QuestionOption[];
};
type Attempt = {
  id: string;
  attemptId: string;
  examinationId: string;
  subjectId: string;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | string;
  totalQuestions: number;
  startedAt: string;
  serverTime: string;
  expiresAt: string | null;
  submittedAt?: string | null;
  durationSeconds?: number | null;
  result?: {
    id: string;
    correctAnswers: number;
    incorrectAnswers: number;
    unansweredQuestions: number;
    score: number;
    percentage: number;
  } | null;
  questions: Q[];
};
type Examination = { id: string; code: string; name: string; description?: string; isActive: boolean };
type Mapping = {
  examinationId: string;
  subjectId: string;
  subject: { id: string; name: string; description?: string; isActive?: boolean };
  defaultQuestionCount: number;
  minimumQuestionCount: number;
  maximumQuestionCount: number;
  secondsPerQuestion: number;
  durationMinutes?: number | null;
  isActive?: boolean;
};
type Availability = {
  examination: Pick<Examination, 'id' | 'code' | 'name' | 'isActive'>;
  subject: { id: string; code: string; name: string; isActive: boolean };
  availableQuestionCount: number;
  localAvailable: number;
  externalEnabled: boolean;
  externalSupported: boolean;
  sourceMode: 'LOCAL_ONLY' | 'LOCAL_FIRST' | 'ONLINE_FIRST' | 'HYBRID';
  minimumQuestionCount: number;
  maximumQuestionCount: number;
  maximumSelectableQuestionCount: number;
  defaultQuestionCount: number;
  secondsPerQuestion: number;
  estimatedQuestionCount: number;
  estimatedDurationSeconds: number;
};
type CreateAttemptRequest = {
  examinationId: string;
  subjectId: string;
  questionCount: number;
};
type SubmittedResult = { id: string; attemptId: string };
type ConfirmedAnswer = { selectedOptionId: string; answeredAt: string };
type PendingSave = {
  attemptQuestionId: string;
  questionId: string;
  optionId: string;
  revision: number;
};

function serverUnavailableMessage() {
  return 'Cannot reach the local exam server. Confirm the LAN address, same network, and TCP port 5000.';
}

function errorMessage(error: unknown) {
  if (error instanceof ApiError && error.kind === 'SERVER_UNAVAILABLE') return serverUnavailableMessage();
  if (error instanceof ApiError && error.code === 'INSUFFICIENT_QUESTIONS') {
    const available =
      error.errors && !Array.isArray(error.errors)
        ? error.errors.localAvailable ?? error.errors.availableQuestionCount
        : undefined;
    return typeof available === 'number'
      ? `Only ${available} offline questions are available, and the configured sources could not supply the requested count. Choose a smaller number.`
      : 'The configured question sources could not supply enough unique questions. Choose a smaller number or contact an administrator.';
  }
  if (
    error instanceof ApiError &&
    ['EXAMINATION_NOT_FOUND', 'SUBJECT_NOT_FOUND', 'INVALID_SUBJECT_MAPPING'].includes(error.code ?? '')
  ) {
    return 'That examination or subject is no longer available. Return to the dashboard and choose again.';
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function startingQuestionCount(availability: Availability) {
  const maximum = availability.maximumSelectableQuestionCount;
  if (maximum < availability.minimumQuestionCount) return '';
  return String(
    Math.min(
      maximum,
      Math.max(availability.minimumQuestionCount, availability.defaultQuestionCount),
    ),
  );
}

function durationLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  if (minutes === 0) return `${remainder} seconds`;
  if (remainder === 0) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  return `${minutes} min ${remainder} sec`;
}

function countdownLabel(totalSeconds: number) {
  const seconds = Math.max(0, totalSeconds);
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const remainder = seconds % 60;
  const parts = hours > 0 ? [hours, minutes, remainder] : [minutes, remainder];
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
}

function expiredResultId(error: unknown) {
  if (!(error instanceof ApiError) || error.code !== 'ATTEMPT_EXPIRED') return null;
  if (!error.errors || Array.isArray(error.errors)) return null;
  return typeof error.errors.resultId === 'string' ? error.errors.resultId : null;
}

/* ── Exam Setup ─────────────────────────────────────────────────────────── */

export function ExamSetup() {
  const { id } = useParams();
  const nav = useNavigate();
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [questionCount, setQuestionCount] = useState('');
  const [setupError, setSetupError] = useState('');
  const startingRef = useRef(false);

  const { data: examination, isLoading: examLoading, error: examError } = useQuery({
    queryKey: ['examination', id],
    queryFn: () => api.get<Examination>(`/examinations/${id}`),
    enabled: Boolean(id),
  });
  const { data: mappingsPage, isLoading, error } = useQuery({
    queryKey: ['examination-subjects', id, { page: 1, pageSize: 100 }],
    queryFn: () => api.getPage<Mapping>(`/examinations/${id}/subjects?page=1&pageSize=100`),
    enabled: Boolean(id),
  });
  const availableMappings = useMemo(
    () =>
      (mappingsPage?.items ?? []).filter(
        (mapping) => mapping.isActive !== false && mapping.subject.isActive !== false,
      ),
    [mappingsPage],
  );
  const availabilityQueries = useQueries({
    queries: availableMappings.map((mapping) => ({
      queryKey: ['question-availability', id, mapping.subject.id],
      queryFn: () =>
        api.get<Availability>(
          `/examinations/${id}/subjects/${mapping.subject.id}/availability`,
        ),
      enabled: Boolean(id),
    })),
  });
  const subjectChoices = availableMappings.map((mapping, index) => ({
    mapping,
    availability: availabilityQueries[index]?.data,
    isLoading: availabilityQueries[index]?.isLoading ?? true,
    error: availabilityQueries[index]?.error,
  }));

  const selectedMapping = availableMappings.find((mapping) => mapping.subject.id === selectedSubjectId) ?? null;
  const selectedAvailability = subjectChoices.find(
    (choice) => choice.mapping.subject.id === selectedSubjectId,
  )?.availability;

  const startAttempt = useMutation({
    mutationFn: async (parsedCount: number) => {
      if (!id || !selectedMapping || !selectedAvailability) {
        throw new Error('Choose a subject first.');
      }
      const body: CreateAttemptRequest = {
        examinationId: id,
        subjectId: selectedMapping.subject.id,
        questionCount: parsedCount,
      };
      return api.post<Attempt, CreateAttemptRequest>('/attempts', body);
    },
    onSuccess: (attempt) => {
      void queryClient.invalidateQueries({ queryKey: ['attempt'] });
      nav(`/student/quiz/${attempt.attemptId}`);
    },
    onError: (err) => {
      setSetupError(errorMessage(err));
    },
    onSettled: () => {
      startingRef.current = false;
    },
  });

  const minQuestionCount = selectedAvailability?.minimumQuestionCount ?? 1;
  const maxQuestionCount = selectedAvailability?.maximumSelectableQuestionCount ?? 0;
  const parsedQuestionCount = Number(questionCount);
  const validQuestionCount =
    Number.isInteger(parsedQuestionCount) &&
    parsedQuestionCount >= minQuestionCount &&
    parsedQuestionCount <= maxQuestionCount;
  const estimatedDuration = selectedAvailability && validQuestionCount
    ? parsedQuestionCount * selectedAvailability.secondsPerQuestion
    : null;
  const presets = [10, 20, 40, 50, 100];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', href: '/student' }, { label: 'Choose examination' }]}
        title={examLoading ? 'Loading examination' : examination?.name ?? 'Choose an examination'}
        description={
          examination?.description ?? 'Choose an active subject, then pick a safe question count and start the quiz.'
        }
        actions={
          <Button variant="secondary" onClick={() => nav('/student')}>
            <ChevronLeft size={16} aria-hidden="true" />
            Back to dashboard
          </Button>
        }
      />

      {examLoading || isLoading ? (
        <LoadingSkeleton lines={6} />
      ) : examError ? (
        <ErrorState description={errorMessage(examError)} />
      ) : error ? (
        <ErrorState description={errorMessage(error)} />
      ) : availableMappings.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No active subjects"
          description="This examination does not currently have any active subject mappings."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {subjectChoices.map(({ mapping, availability, isLoading: availabilityLoading, error: availabilityError }) => {
                const selected = mapping.subject.id === selectedSubjectId;
                const unavailable =
                  Boolean(availabilityError) ||
                  (!availabilityLoading && (availability?.maximumSelectableQuestionCount ?? 0) === 0);
                return (
                  <button
                    key={mapping.subject.id}
                    type="button"
                    disabled={availabilityLoading || unavailable}
                    className={`card text-left transition-colors focus-visible:border-primary-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-70 ${selected ? 'border-primary-500 bg-primary-50' : 'hover:border-primary-400'}`}
                    onClick={() => {
                      if (!availability || unavailable) return;
                      setSelectedSubjectId(mapping.subject.id);
                      setQuestionCount(startingQuestionCount(availability));
                      setSetupError('');
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-2">
                        <BookOpen size={20} className="text-primary-700" aria-hidden="true" />
                        <p className="font-semibold text-slate-900">{mapping.subject.name}</p>
                        <p className="muted">
                          {availabilityLoading
                            ? 'Checking question availability'
                            : availabilityError
                              ? 'Availability unavailable'
                              : `${availability?.localAvailable ?? availability?.availableQuestionCount ?? 0} questions available offline`}
                        </p>
                        {availability?.externalEnabled && availability.externalSupported && availability.sourceMode !== 'LOCAL_ONLY' && (
                          <p className="text-xs text-slate-500">
                            Additional questions may be available online.{' '}
                            <a
                              href="https://aloc.com.ng"
                              target="_blank"
                              rel="noreferrer"
                              className="underline hover:text-slate-700"
                              onClick={(event) => event.stopPropagation()}
                            >
                              Powered by ALOC
                            </a>
                          </p>
                        )}
                      </div>
                      {selected && <StatusBadge status="active" label="Selected" />}
                    </div>
                    <div className="mt-3 text-sm text-slate-600">
                      {unavailable
                        ? 'This subject cannot be started yet.'
                        : mapping.subject.description || 'Choose this mapped subject to continue.'}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <aside className="card space-y-4 self-start">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Quiz setup</p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">Review before starting</h2>
            </div>

            <dl className="space-y-3 text-sm">
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Examination</dt>
                <dd className="mt-1 font-medium text-slate-900">{examination?.name ?? 'Selected examination'}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Subject</dt>
                <dd className="mt-1 font-medium text-slate-900">{selectedMapping?.subject.name ?? 'Choose a subject'}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Offline questions</dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {selectedAvailability?.localAvailable ?? selectedAvailability?.availableQuestionCount ?? '—'}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Question source</dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {selectedAvailability
                    ? selectedAvailability.externalEnabled && selectedAvailability.externalSupported && selectedAvailability.sourceMode !== 'LOCAL_ONLY'
                      ? 'Offline and online when needed'
                      : 'Offline questions only'
                    : '—'}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Question count</dt>
                <dd className="mt-2 space-y-3">
                  <div className="flex flex-wrap gap-2" aria-label="Question count presets">
                    {presets.map((preset) => {
                      const allowed = preset >= minQuestionCount && preset <= maxQuestionCount;
                      return (
                        <button
                          key={preset}
                          type="button"
                          disabled={!selectedAvailability || !allowed}
                          aria-pressed={parsedQuestionCount === preset}
                          className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${parsedQuestionCount === preset ? 'border-primary-700 bg-primary-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-primary-400'}`}
                          onClick={() => {
                            setQuestionCount(String(preset));
                            setSetupError('');
                          }}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={minQuestionCount}
                    max={maxQuestionCount}
                    step={1}
                    value={questionCount}
                    disabled={!selectedAvailability || maxQuestionCount < minQuestionCount}
                    error={setupError.startsWith('Question count') ? setupError : undefined}
                    hint={selectedAvailability
                      ? `Enter a whole number from ${minQuestionCount} to ${maxQuestionCount}.`
                      : 'Choose an available subject first.'}
                    onChange={(event) => {
                      setQuestionCount(event.target.value);
                      setSetupError('');
                    }}
                  />
                </dd>
              </div>
              {estimatedDuration != null && (
                <div className="rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Estimated duration</dt>
                  <dd className="mt-1 font-medium text-slate-900">
                    {durationLabel(estimatedDuration)}
                  </dd>
                  <p className="muted mt-1">
                    {selectedAvailability?.secondsPerQuestion} seconds per question
                  </p>
                </div>
              )}
            </dl>

            <div className="rounded-lg border border-primary-100 bg-primary-50 px-4 py-3 text-sm text-primary-900">
              Your quiz and saved answers remain on the school&apos;s examination server. Online questions are copied into the attempt before it starts.
            </div>

            {setupError && !setupError.startsWith('Question count') && (
              <ErrorState description={setupError} />
            )}

            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                loading={startAttempt.isPending}
                disabled={!selectedMapping || !selectedAvailability || !validQuestionCount || startAttempt.isPending}
                onClick={() => {
                  if (startingRef.current || startAttempt.isPending) return;
                  setSetupError('');
                  if (!selectedMapping || !selectedAvailability) {
                    setSetupError('Choose an active subject first.');
                    return;
                  }
                  if (!validQuestionCount) {
                    setSetupError(`Question count must be between ${minQuestionCount} and ${maxQuestionCount}.`);
                    return;
                  }
                  startingRef.current = true;
                  startAttempt.mutate(parsedQuestionCount);
                }}
              >
                <Play size={16} aria-hidden="true" />
                Start quiz
              </Button>
              <Button type="button" variant="secondary" onClick={() => nav('/student')}>
                <ChevronLeft size={16} aria-hidden="true" />
                Back
              </Button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

/* ── Quiz ───────────────────────────────────────────────────────────────── */

export function Quiz() {
  const { id } = useParams();
  const nav = useNavigate();
  const authUser = useAuth((state) => state.user);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [pendingSaves, setPendingSaves] = useState<Record<string, PendingSave>>({});
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [showSubmitDialog, setShowSubmitDialog] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [submissionError, setSubmissionError] = useState('');
  const latestRevision = useRef<Record<string, number>>({});
  const pendingSavesRef = useRef<Record<string, PendingSave>>({});
  const redirectedRef = useRef(false);
  const submissionStartedRef = useRef(false);

  const { data: a, isLoading, error } = useQuery({
    queryKey: ['attempt', id],
    queryFn: () => api.get<Attempt>(`/attempts/${id}`),
  });
  const { data: examination } = useQuery({
    queryKey: ['quiz-examination', a?.examinationId],
    queryFn: () => api.get<Examination>(`/examinations/${a?.examinationId}`),
    enabled: Boolean(a?.examinationId),
  });

  const { data: mappingsPage } = useQuery({
    queryKey: ['quiz-subjects', a?.examinationId, { page: 1, pageSize: 100 }],
    queryFn: () =>
      api.getPage<Mapping>(`/examinations/${a?.examinationId}/subjects?page=1&pageSize=100`),
    enabled: Boolean(a?.examinationId),
  });
  const mappings = mappingsPage?.items ?? [];

  const subject = mappings.find((mapping) => mapping.subject.id === a?.subjectId)?.subject ?? null;

  const answeredCount = Object.keys(answers).length;
  const unansweredCount = Math.max(0, (a?.totalQuestions ?? 0) - answeredCount);
  const hasUnresolvedSaves = Object.keys(pendingSaves).length > 0;
  const leaveBlocker = useBlocker(hasUnresolvedSaves);

  const replacePendingSaves = useCallback((next: Record<string, PendingSave>) => {
    pendingSavesRef.current = next;
    setPendingSaves(next);
  }, []);

  useEffect(() => {
    if (!a) return;
    setIndex(0);
    setAnswers(
      Object.fromEntries(
        a.questions
          .filter((question) => question.answer)
          .map((question) => [question.id, question.answer!.selectedOptionId]),
      ),
    );
    replacePendingSaves({});
    setSaveState('saved');
    setSubmissionError('');
    setRemainingSeconds(null);
    latestRevision.current = {};
    redirectedRef.current = false;
    submissionStartedRef.current = false;
  }, [a?.id, replacePendingSaves]);

  const navigateToResult = useCallback(
    async (resultId: string) => {
      if (redirectedRef.current) return;
      redirectedRef.current = true;
      replacePendingSaves({});
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['attempt', id] }),
        queryClient.invalidateQueries({ queryKey: ['results', 'student'] }),
        queryClient.invalidateQueries({ queryKey: ['result', resultId] }),
      ]);
      nav(`/student/results/${resultId}`, { replace: true });
    },
    [id, nav, replacePendingSaves],
  );

  const finalizeAttempt = useCallback(
    async (automatic: boolean) => {
      if (!id || submissionStartedRef.current || redirectedRef.current) return;
      submissionStartedRef.current = true;
      setSubmitting(true);
      setShowSubmitDialog(false);
      setSubmissionError('');
      if (automatic) replacePendingSaves({});

      try {
        const result = await api.post<SubmittedResult>(`/attempts/${id}/submit`);
        await navigateToResult(result.id);
      } catch (submitError) {
        const resultId = expiredResultId(submitError);
        if (resultId) {
          await navigateToResult(resultId);
          return;
        }
        try {
          const recovered = await api.get<Attempt>(`/attempts/${id}`);
          if (recovered.result?.id) {
            await navigateToResult(recovered.result.id);
            return;
          }
        } catch {
          setSubmissionError(
            'The server could not confirm submission. Reconnect and reopen this attempt to retrieve the saved result.',
          );
          return;
        }
        setSubmissionError(
          submitError instanceof Error
            ? submitError.message
            : 'The submission could not be completed.',
        );
      } finally {
        if (!redirectedRef.current) {
          setSubmitting(false);
        }
      }
    },
    [id, navigateToResult, replacePendingSaves],
  );

  useEffect(() => {
    if (!a || a.status === 'IN_PROGRESS') return;
    if (a.result?.id) {
      void navigateToResult(a.result.id);
      return;
    }
    void finalizeAttempt(a.status === 'AUTO_SUBMITTED');
  }, [a, finalizeAttempt, navigateToResult]);

  useEffect(() => {
    if (!a || a.status !== 'IN_PROGRESS') return;
    const expiresAt = a.expiresAt
      ? Date.parse(a.expiresAt)
      : Date.parse(a.startedAt) + (a.durationSeconds ?? 0) * 1_000;
    const serverOffset = Date.parse(a.serverTime) - Date.now();
    const update = () => {
      const serverNow = Date.now() + serverOffset;
      setRemainingSeconds(Math.max(0, Math.ceil((expiresAt - serverNow) / 1_000)));
    };
    update();
    const interval = window.setInterval(update, 250);
    return () => window.clearInterval(interval);
  }, [a?.durationSeconds, a?.expiresAt, a?.id, a?.serverTime, a?.startedAt, a?.status]);

  useEffect(() => {
    if (remainingSeconds !== 0 || a?.status !== 'IN_PROGRESS') return;
    void finalizeAttempt(true);
  }, [a?.status, finalizeAttempt, remainingSeconds]);

  const persistSave = useCallback(
    async (pendingSave: PendingSave) => {
      if (!id || remainingSeconds === 0 || submissionStartedRef.current) return;
      setSaveState('saving');

      try {
        const confirmed = await api.put<ConfirmedAnswer, { selectedOptionId: string }>(
          `/attempts/${id}/answers/${pendingSave.questionId}`,
          { selectedOptionId: pendingSave.optionId },
        );
        if (confirmed.selectedOptionId !== pendingSave.optionId) {
          throw new Error('The server confirmed a different answer selection.');
        }
        if (
          latestRevision.current[pendingSave.attemptQuestionId] ===
          pendingSave.revision
        ) {
          const next = { ...pendingSavesRef.current };
          delete next[pendingSave.attemptQuestionId];
          replacePendingSaves(next);
          if (Object.keys(next).length === 0) setSaveState('saved');
        }
      } catch (saveError) {
        if (saveError instanceof ApiError && saveError.code === 'ATTEMPT_EXPIRED') {
          setRemainingSeconds(0);
          replacePendingSaves({});
          const resultId = expiredResultId(saveError);
          if (resultId) void navigateToResult(resultId);
          else void finalizeAttempt(true);
          return;
        }
        if (
          latestRevision.current[pendingSave.attemptQuestionId] ===
          pendingSave.revision
        ) {
          setSaveState(
            saveError instanceof ApiError &&
              saveError.kind === 'SERVER_UNAVAILABLE'
              ? 'waiting'
              : 'failed',
          );
        }
      }
    },
    [finalizeAttempt, id, navigateToResult, remainingSeconds, replacePendingSaves],
  );

  const retryPendingSaves = useCallback(() => {
    if (remainingSeconds === 0 || submissionStartedRef.current) return;
    const current = Object.values(pendingSavesRef.current);
    if (current.length === 0) {
      setSaveState('saved');
      return;
    }
    if (!navigator.onLine) {
      setSaveState('waiting');
      return;
    }

    const retried = Object.fromEntries(
      current.map((pendingSave) => {
        const revision =
          (latestRevision.current[pendingSave.attemptQuestionId] ?? 0) + 1;
        latestRevision.current[pendingSave.attemptQuestionId] = revision;
        const next = { ...pendingSave, revision };
        return [pendingSave.attemptQuestionId, next];
      }),
    );
    replacePendingSaves(retried);
    setSaveState('saving');
    for (const pendingSave of Object.values(retried)) {
      void persistSave(pendingSave);
    }
  }, [persistSave, remainingSeconds, replacePendingSaves]);

  useEffect(() => {
    const online = () => retryPendingSaves();
    const offline = () => {
      if (Object.keys(pendingSavesRef.current).length > 0) {
        setSaveState('waiting');
      }
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }, [retryPendingSaves]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (Object.keys(pendingSavesRef.current).length > 0) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  function chooseAnswer(question: Q, optionId: string) {
    if (remainingSeconds === null || remainingSeconds === 0 || submissionStartedRef.current) return;
    setAnswers((current) => ({ ...current, [question.id]: optionId }));
    const revision = (latestRevision.current[question.id] ?? 0) + 1;
    latestRevision.current[question.id] = revision;
    const pendingSave: PendingSave = {
      attemptQuestionId: question.id,
      questionId: question.questionId,
      optionId,
      revision,
    };
    replacePendingSaves({
      ...pendingSavesRef.current,
      [question.id]: pendingSave,
    });
    setSubmissionError('');

    if (!navigator.onLine) {
      setSaveState('waiting');
      return;
    }
    void persistSave(pendingSave);
  }

  async function handleSubmit() {
    if (hasUnresolvedSaves || submitting || remainingSeconds === 0) return;
    await finalizeAttempt(false);
  }

  if (isLoading) return <LoadingSkeleton lines={8} />;
  if (error || !a) return <ErrorState description={(error as Error)?.message} />;

  if (a.status !== 'IN_PROGRESS') {
    return <LoadingSkeleton lines={6} />;
  }

  if (a.questions.length === 0) {
    return (
      <EmptyState
        icon={ClipboardList}
        title="No quiz questions available"
        description="This attempt does not contain any questions. Contact the administrator if this looks wrong."
      />
    );
  }

  const q = a.questions[index];
  const studentName = authUser?.role === 'STUDENT' ? authUser.name : 'Student';
  const examinationName = examination?.name ?? 'Selected examination';
  const subjectName = subject?.name ?? 'Selected subject';
  const timeUp = remainingSeconds === 0;
  const interactionLocked = remainingSeconds === null || timeUp || submitting;
  const timerTone = timeUp || (remainingSeconds !== null && remainingSeconds <= 60)
    ? 'border-danger-200 bg-danger-50 text-danger-700'
    : remainingSeconds !== null && remainingSeconds <= 300
      ? 'border-warning-200 bg-warning-50 text-warning-900'
      : 'border-primary-100 bg-primary-50 text-primary-800';

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', href: '/student' }, { label: examinationName }, { label: subjectName }]}
        title={studentName}
        description={`${examinationName} · ${subjectName}`}
        actions={
          <SaveStatus state={saveState} onRetry={retryPendingSaves} />
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <p className="text-sm text-slate-600">
          Question {index + 1} of {a.totalQuestions}
        </p>
        <div
          className={`flex items-center gap-2 rounded-lg border px-3 py-2 font-semibold tabular-nums ${timerTone}`}
          role="timer"
          aria-live={timeUp ? 'assertive' : 'off'}
          aria-label={`Time remaining ${remainingSeconds === null ? 'loading' : countdownLabel(remainingSeconds)}`}
        >
          <Clock3 size={17} aria-hidden="true" />
          <span>{remainingSeconds === null ? '--:--' : countdownLabel(remainingSeconds)}</span>
        </div>
        <p className="text-sm text-slate-600">
          Answered {answeredCount} · Unanswered {unansweredCount}
        </p>
      </div>

      {timeUp && (
        <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700" role="status">
          Time is up. Submitting your answers…
        </div>
      )}

      <section className="card space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary-700">Question {index + 1}</p>
          {q.section && <p className="text-sm font-medium text-slate-600">{q.section}</p>}
          <h1 className="text-lg font-semibold leading-7 text-slate-900 md:text-xl">{q.questionText}</h1>
        </div>

        <div className="space-y-3">
          {q.options.map((o) => (
            <label
              key={o.id}
              className={`flex min-h-14 items-start gap-3 rounded-lg border border-slate-200 p-3 transition-colors has-[:checked]:border-primary-600 has-[:checked]:bg-primary-50 ${interactionLocked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:border-primary-300 hover:bg-primary-50'}`}
            >
              <input
                type="radio"
                name={q.id}
                checked={answers[q.id] === o.id}
                onChange={() => {
                  chooseAnswer(q, o.id);
                }}
                disabled={interactionLocked}
                className="mt-0.5 h-5 w-5 flex-shrink-0 accent-primary-700"
              />
              <span className="min-w-7 font-semibold text-slate-600">{o.label}.</span>
              <span className="text-slate-800">{o.optionText}</span>
            </label>
          ))}
        </div>

        {hasUnresolvedSaves && (
          <div className="rounded-xl border border-warning-200 bg-warning-50 px-4 py-3 text-sm text-warning-900">
            {saveState === 'waiting'
              ? 'Your latest selection is waiting for the local server. Reconnect or use Retry before submitting.'
              : saveState === 'failed'
                ? 'Your latest selection has not been saved. Use Retry before submitting.'
                : 'Your latest selection is saving. Wait for confirmation before submitting.'}
          </div>
        )}
      </section>

      <div className="flex flex-wrap justify-between gap-3">
        <Button
          variant="secondary"
          disabled={!index || interactionLocked}
          onClick={() => setIndex((x) => x - 1)}
        >
          <ChevronLeft size={16} aria-hidden="true" />
          Previous
        </Button>

        <div className="flex flex-wrap justify-end gap-2">
          {index < a.questions.length - 1 && (
            <Button
              variant="secondary"
              disabled={interactionLocked}
              onClick={() => setIndex((x) => x + 1)}
            >
              Next
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          )}
          <Button
            disabled={hasUnresolvedSaves || interactionLocked}
            onClick={() => setShowSubmitDialog(true)}
          >
            Submit quiz
          </Button>
        </div>
      </div>

      {submissionError && <ErrorState description={submissionError} />}

      <div className="flex flex-wrap gap-2" aria-label="Question navigation" role="navigation">
        {a.questions.map((x, i) => (
          <button
            key={x.id}
            type="button"
            aria-label={`Question ${i + 1}${answers[x.id] ? ' (answered)' : ''}`}
            onClick={() => setIndex(i)}
            disabled={interactionLocked}
            className={`h-10 w-10 rounded-lg text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary-700 focus-visible:ring-offset-2
              ${i === index
                ? 'bg-white ring-2 ring-primary-700 ring-offset-2'
                : answers[x.id]
                ? 'bg-primary-700 text-white'
                : 'bg-slate-200 text-slate-700 hover:bg-slate-300'}`}
          >
            {i + 1}
          </button>
        ))}
      </div>

      {/* Submit confirmation dialog */}
      <ConfirmationDialog
        open={showSubmitDialog}
        onClose={() => setShowSubmitDialog(false)}
        onConfirm={handleSubmit}
        title="Submit quiz"
        message={
          hasUnresolvedSaves
            ? 'Wait for every answer to be saved before submitting.'
            : `${unansweredCount} unanswered ${
                unansweredCount === 1 ? 'question' : 'questions'
              }. Once submitted, you cannot change your answers.`
        }
        confirmLabel="Submit"
        cancelLabel="Continue reviewing"
        variant="warning"
        loading={submitting || hasUnresolvedSaves}
      />

      <ConfirmationDialog
        open={leaveBlocker.state === 'blocked'}
        onClose={() => leaveBlocker.reset?.()}
        onConfirm={() => leaveBlocker.proceed?.()}
        title="Answer not saved"
        message="Your latest answer has not been confirmed by the server. Leaving now will discard the temporary selection."
        confirmLabel="Leave page"
        cancelLabel="Stay and retry"
        variant="warning"
      />
    </div>
  );
}
