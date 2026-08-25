import { ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { ExaminationController, SubjectController, TopicController } from '../src/modules/catalogue/catalogue.controller';
import { CatalogueListQueryDto, CreateMappingDto } from '../src/modules/catalogue/catalogue.dto';
import { CatalogueService } from '../src/modules/catalogue/catalogue.service';

const EXAM_ID = 'cexamination00000000000001';
const SUBJECT_ID = 'csubject00000000000000001';
const TOPIC_ID = 'ctopic000000000000000001';
const ADMIN_ID = 'admin-1';

function databaseMock() {
  const auditLog = { create: jest.fn(async ({ data }) => data) };
  return {
    auditLog,
    examination: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(async (): Promise<Array<Record<string, unknown>>> => []),
      count: jest.fn(async () => 0),
      create: jest.fn(),
      update: jest.fn(),
    },
    subject: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(async (): Promise<Array<Record<string, unknown>>> => []),
      count: jest.fn(async () => 0),
      create: jest.fn(),
      update: jest.fn(),
    },
    examinationSubject: {
      findUnique: jest.fn(),
      findMany: jest.fn(async (): Promise<Array<Record<string, unknown>>> => []),
      count: jest.fn(async () => 0),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    topic: {
      findUnique: jest.fn(),
      findMany: jest.fn(async (): Promise<Array<Record<string, unknown>>> => []),
      count: jest.fn(async () => 0),
      create: jest.fn(),
      update: jest.fn(),
    },
    attempt: { findFirst: jest.fn() },
    $transaction: jest.fn(async (operations: Array<Promise<unknown>>) => Promise.all(operations)),
  };
}

describe('academic catalogue', () => {
  let db: ReturnType<typeof databaseMock>;
  let service: CatalogueService;

  beforeEach(() => {
    db = databaseMock();
    service = new CatalogueService(db as never, { record: (adminId: string, action: string, entityType?: string, entityId?: string, metadata?: object) => db.auditLog.create({ data: { adminId, action, entityType, entityId, metadata } }) } as never);
  });

  it('normalizes unique codes and audits examination CRUD and activation lifecycle', async () => {
    const exam = { id: EXAM_ID, code: 'COMMON_ENTRANCE', name: 'Common Entrance', description: undefined, isActive: true };
    db.examination.findUnique.mockResolvedValue(null);
    db.examination.create.mockImplementation(async ({ data }) => ({ ...exam, ...data }));
    await expect(service.createExamination({ code: ' common-entrance ', name: 'Common Entrance' }, ADMIN_ID)).resolves.toMatchObject({ code: 'COMMON_ENTRANCE' });
    expect(db.examination.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ code: 'COMMON_ENTRANCE' }) }));

    db.examination.findUnique.mockResolvedValue({ id: 'another-id' });
    await expect(service.createExamination({ code: 'common entrance', name: 'Duplicate' }, ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'EXAMINATION_CODE_EXISTS' }) });

    db.examination.findFirst.mockResolvedValue(exam);
    db.examination.findUnique.mockResolvedValue(null);
    db.examination.update.mockImplementation(async ({ data }) => ({ ...exam, ...data }));
    await service.updateExamination(EXAM_ID, { name: 'Updated Examination' }, ADMIN_ID);
    db.attempt.findFirst.mockResolvedValue(null);
    await service.setExaminationActive(EXAM_ID, false, ADMIN_ID);
    await service.setExaminationActive(EXAM_ID, true, ADMIN_ID);
    expect(db.auditLog.create.mock.calls.map(([call]) => call.data.action)).toEqual([
      'EXAMINATION_CREATE',
      'EXAMINATION_UPDATE',
      'EXAMINATION_DEACTIVATE',
      'EXAMINATION_ACTIVATE',
    ]);
  });

  it('supports search/pagination while forcing active-only student visibility', async () => {
    const query = Object.assign(new CatalogueListQueryDto(), { search: 'waec', page: 2, pageSize: 5 });
    db.examination.findMany.mockResolvedValue([{ id: EXAM_ID, code: 'WAEC', isActive: true }]);
    db.examination.count.mockResolvedValue(6);
    const result = await service.listExaminations(query, { sub: 'student-1', role: 'STUDENT' });
    expect(result.pagination).toEqual({ page: 2, pageSize: 5, total: 6, totalPages: 2 });
    expect(db.examination.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ isActive: true }), skip: 5, take: 5 }));

    await service.listSubjects(Object.assign(new CatalogueListQueryDto(), { isActive: false }), { sub: 'student-1', role: 'STUDENT' });
    expect(db.subject.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ isActive: true }) }));
  });

  it('rejects duplicate mappings and invalid positive-count/duration input', async () => {
    db.examination.findFirst.mockResolvedValue({ id: EXAM_ID, isActive: true });
    db.subject.findFirst.mockResolvedValue({ id: SUBJECT_ID, isActive: true });
    db.examinationSubject.findUnique.mockResolvedValue({ examinationId: EXAM_ID, subjectId: SUBJECT_ID });
    await expect(service.createMapping(EXAM_ID, { subjectId: SUBJECT_ID, defaultQuestionCount: 10 }, ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'EXAMINATION_SUBJECT_EXISTS' }) });

    const invalid = plainToInstance(CreateMappingDto, { subjectId: SUBJECT_ID, defaultQuestionCount: 0, durationMinutes: -1 });
    const errors = await validate(invalid);
    expect(errors.map((error) => error.property)).toEqual(expect.arrayContaining(['defaultQuestionCount', 'durationMinutes']));
  });

  it('protects active attempts and deactivates mappings with historical dependencies', async () => {
    const mapping = { examinationId: EXAM_ID, subjectId: SUBJECT_ID, isActive: true, defaultQuestionCount: 10, durationMinutes: null };
    db.examinationSubject.findUnique.mockResolvedValue(mapping);
    db.attempt.findFirst.mockResolvedValueOnce({ id: 'active-attempt' });
    await expect(service.removeMapping(EXAM_ID, SUBJECT_ID, ADMIN_ID)).rejects.toBeInstanceOf(ConflictException);
    expect(db.examinationSubject.delete).not.toHaveBeenCalled();

    db.attempt.findFirst.mockReset().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'historical-attempt' });
    db.examinationSubject.update.mockResolvedValue({ ...mapping, isActive: false });
    await expect(service.removeMapping(EXAM_ID, SUBJECT_ID, ADMIN_ID)).resolves.toMatchObject({ isActive: false });
    expect(db.examinationSubject.delete).not.toHaveBeenCalled();
    expect(db.auditLog.create).toHaveBeenLastCalledWith({ data: expect.objectContaining({ action: 'EXAMINATION_SUBJECT_DEACTIVATE', metadata: { reason: 'HISTORICAL_DEPENDENCY' } }) });
  });

  it('creates, updates, and physically removes a mapping only when no attempt depends on it', async () => {
    const mapping = { examinationId: EXAM_ID, subjectId: SUBJECT_ID, isActive: true, defaultQuestionCount: 20, durationMinutes: 30 };
    db.examination.findFirst.mockResolvedValue({ id: EXAM_ID, isActive: true });
    db.subject.findFirst.mockResolvedValue({ id: SUBJECT_ID, isActive: true });
    db.examinationSubject.findUnique.mockResolvedValueOnce(null);
    db.examinationSubject.create.mockResolvedValue(mapping);
    await service.createMapping(EXAM_ID, { subjectId: SUBJECT_ID, defaultQuestionCount: 20, durationMinutes: 30 }, ADMIN_ID);

    db.examinationSubject.findUnique.mockResolvedValueOnce(mapping);
    db.examinationSubject.update.mockResolvedValue({ ...mapping, defaultQuestionCount: 25 });
    await service.updateMapping(EXAM_ID, SUBJECT_ID, { defaultQuestionCount: 25 }, ADMIN_ID);

    db.examinationSubject.findUnique.mockResolvedValueOnce(mapping);
    db.attempt.findFirst.mockResolvedValue(null);
    db.examinationSubject.delete.mockResolvedValue(mapping);
    await service.removeMapping(EXAM_ID, SUBJECT_ID, ADMIN_ID);
    expect(db.examinationSubject.delete).toHaveBeenCalled();
    expect(db.auditLog.create.mock.calls.map(([call]) => call.data.action)).toEqual([
      'EXAMINATION_SUBJECT_CREATE',
      'EXAMINATION_SUBJECT_UPDATE',
      'EXAMINATION_SUBJECT_DELETE',
    ]);
  });

  it('filters inactive mappings and topics from student catalogue reads', async () => {
    db.examination.findFirst.mockResolvedValue({ id: EXAM_ID, isActive: true });
    await service.listMappings(EXAM_ID, new CatalogueListQueryDto(), { sub: 'student-1', role: 'STUDENT' });
    expect(db.examinationSubject.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ examinationId: EXAM_ID, isActive: true, subject: { isActive: true } }) }),
    );

    db.subject.findFirst.mockResolvedValue({ id: SUBJECT_ID, isActive: true });
    await service.listTopics(SUBJECT_ID, new CatalogueListQueryDto(), { sub: 'student-1', role: 'STUDENT' });
    expect(db.topic.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ subjectId: SUBJECT_ID, isActive: true }) }),
    );
  });

  it('prevents subject deactivation during a quiz and audits subject/topic lifecycles', async () => {
    const subject = { id: SUBJECT_ID, code: 'MATH', name: 'Mathematics', isActive: true };
    db.subject.findFirst.mockResolvedValue(subject);
    db.attempt.findFirst.mockResolvedValueOnce({ id: 'active-attempt' });
    await expect(service.setSubjectActive(SUBJECT_ID, false, ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'SUBJECT_HAS_ACTIVE_ATTEMPTS' }) });

    db.subject.findUnique.mockResolvedValue(null);
    db.subject.create.mockImplementation(async ({ data }) => ({ id: SUBJECT_ID, ...data }));
    await service.createSubject({ code: 'basic science', name: 'Basic Science' }, ADMIN_ID);
    db.subject.findUnique.mockResolvedValue({ id: 'different-subject' });
    await expect(service.createSubject({ code: 'basic-science', name: 'Duplicate Science' }, ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'SUBJECT_CODE_EXISTS' }) });

    db.topic.findUnique.mockResolvedValue(null);
    db.topic.create.mockResolvedValue({ id: TOPIC_ID, subjectId: SUBJECT_ID, name: 'Algebra', isActive: true });
    await service.createTopic(SUBJECT_ID, { name: 'Algebra' }, ADMIN_ID);
    db.topic.findUnique.mockResolvedValue({ id: TOPIC_ID, subjectId: SUBJECT_ID, name: 'Algebra', isActive: true });
    db.topic.update.mockImplementation(async ({ data }) => ({ id: TOPIC_ID, subjectId: SUBJECT_ID, name: 'Algebra', ...data }));
    await service.updateTopic(TOPIC_ID, { description: 'Equations' }, ADMIN_ID);
    await service.setTopicActive(TOPIC_ID, false, ADMIN_ID);
    await service.setTopicActive(TOPIC_ID, true, ADMIN_ID);
    expect(db.auditLog.create.mock.calls.map(([call]) => call.data.action)).toEqual([
      'SUBJECT_CREATE',
      'TOPIC_CREATE',
      'TOPIC_UPDATE',
      'TOPIC_DEACTIVATE',
      'TOPIC_ACTIVATE',
    ]);
  });

  it('marks every mutation endpoint as administrator-only', () => {
    const mutationMethods: Array<[object, object]> = [
      [ExaminationController, ExaminationController.prototype.create],
      [ExaminationController, ExaminationController.prototype.update],
      [ExaminationController, ExaminationController.prototype.deactivate],
      [ExaminationController, ExaminationController.prototype.activate],
      [ExaminationController, ExaminationController.prototype.map],
      [ExaminationController, ExaminationController.prototype.updateMapping],
      [ExaminationController, ExaminationController.prototype.removeMapping],
      [SubjectController, SubjectController.prototype.create],
      [SubjectController, SubjectController.prototype.update],
      [SubjectController, SubjectController.prototype.deactivate],
      [SubjectController, SubjectController.prototype.activate],
      [SubjectController, SubjectController.prototype.createTopic],
      [TopicController, TopicController.prototype.update],
      [TopicController, TopicController.prototype.deactivate],
      [TopicController, TopicController.prototype.activate],
    ];
    for (const [controller, method] of mutationMethods) {
      expect(Reflect.getMetadata(ROLES_KEY, method) ?? Reflect.getMetadata(ROLES_KEY, controller)).toEqual(['ADMIN']);
    }
  });
});
