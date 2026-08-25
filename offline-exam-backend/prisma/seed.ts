import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const db = new PrismaClient();

const LEGACY_EXAM_CODES = ['COMMON_ENTRANCE', 'BECE'] as const;

const examinations = [
  ['West African Examinations Council', 'WAEC'],
  ['National Examinations Council', 'NECO'],
  ['Joint Admissions and Matriculation Board', 'JAMB'],
] as const;

const subjects = [
  ['English Language', 'ENGLISH'],
  ['Use of English', 'USE_OF_ENGLISH'],
  ['Mathematics', 'MATH'],
  ['Further Mathematics', 'FURTHER_MATH'],
  ['Biology', 'BIOLOGY'],
  ['Chemistry', 'CHEMISTRY'],
  ['Physics', 'PHYSICS'],
  ['Agricultural Science', 'AGRIC_SCIENCE'],
  ['Economics', 'ECONOMICS'],
  ['Government', 'GOVERNMENT'],
  ['Commerce', 'COMMERCE'],
  ['Financial Accounting', 'FINANCIAL_ACCOUNTING'],
  ['Geography', 'GEOGRAPHY'],
  ['Literature in English', 'LITERATURE_ENGLISH'],
  ['Civic Education', 'CIVIC_EDUCATION'],
  ['Christian Religious Studies', 'CRS'],
  ['Islamic Studies', 'ISLAMIC_STUDIES'],
  ['Computer Studies', 'COMPUTER_STUDIES'],
  ['Data Processing', 'DATA_PROCESSING'],
  ['Technical Drawing', 'TECHNICAL_DRAWING'],
  ['Hausa', 'HAUSA'],
  ['Yoruba', 'YORUBA'],
  ['Igbo', 'IGBO'],
] as const;

const schoolExamSubjectCodes = subjects
  .map(([, code]) => code)
  .filter((code) => code !== 'USE_OF_ENGLISH');

const jambSubjectCodes = [
  'USE_OF_ENGLISH',
  'MATH',
  'BIOLOGY',
  'CHEMISTRY',
  'PHYSICS',
  'AGRIC_SCIENCE',
  'ECONOMICS',
  'GOVERNMENT',
  'COMMERCE',
  'FINANCIAL_ACCOUNTING',
  'GEOGRAPHY',
  'LITERATURE_ENGLISH',
  'CRS',
  'ISLAMIC_STUDIES',
  'COMPUTER_STUDIES',
  'HAUSA',
  'YORUBA',
  'IGBO',
] as const;

async function applyPragmas() {
  await db.$queryRawUnsafe('PRAGMA foreign_keys = ON');
  await db.$queryRawUnsafe('PRAGMA journal_mode = WAL');
  await db.$queryRawUnsafe('PRAGMA busy_timeout = 5000');
}

async function retireLegacyExaminations() {
  await db.examinationSubject.updateMany({
    where: { examination: { code: { in: [...LEGACY_EXAM_CODES] } } },
    data: { isActive: false },
  });
  await db.examination.deleteMany({
    where: {
      code: { in: [...LEGACY_EXAM_CODES] },
      questions: { none: {} },
      attempts: { none: {} },
    },
  });
  await db.examination.updateMany({
    where: { code: { in: [...LEGACY_EXAM_CODES] } },
    data: { isActive: false },
  });
}

async function main() {
  const username = process.env.DEFAULT_ADMIN_USERNAME;
  const password = process.env.DEFAULT_ADMIN_PASSWORD;
  if (!username || !password) throw new Error('DEFAULT_ADMIN_USERNAME and DEFAULT_ADMIN_PASSWORD are required');
  if (password.length < 12) throw new Error('DEFAULT_ADMIN_PASSWORD must contain at least 12 characters');
  await applyPragmas();

  await db.admin.upsert({
    where: { username },
    update: {},
    create: { username, passwordHash: await argon2.hash(password) },
  });

  await retireLegacyExaminations();

  for (const [name, code] of examinations) {
    await db.examination.upsert({
      where: { code },
      update: { name, isActive: true },
      create: { name, code, description: `${code} practice examination`, isActive: true },
    });
  }

  for (const [name, code] of subjects) {
    await db.subject.upsert({
      where: { code },
      update: { name, isActive: true },
      create: { name, code, isActive: true },
    });
  }

  const allExaminations = await db.examination.findMany({
    where: { code: { in: examinations.map(([, code]) => code) } },
  });
  const allSubjects = await db.subject.findMany({
    where: { code: { in: subjects.map(([, code]) => code) } },
  });
  const examinationByCode = new Map(allExaminations.map((examination) => [examination.code, examination]));
  const subjectByCode = new Map(allSubjects.map((subject) => [subject.code, subject]));

  await db.examinationSubject.updateMany({
    where: { examinationId: { in: allExaminations.map((examination) => examination.id) } },
    data: { isActive: false },
  });

  const mappings = [
    { examinationCode: 'WAEC', subjectCodes: schoolExamSubjectCodes, defaultQuestionCount: 50, secondsPerQuestion: 60 },
    { examinationCode: 'NECO', subjectCodes: schoolExamSubjectCodes, defaultQuestionCount: 50, secondsPerQuestion: 60 },
    { examinationCode: 'JAMB', subjectCodes: jambSubjectCodes, defaultQuestionCount: 40, secondsPerQuestion: 45 },
  ] as const;

  for (const mappingGroup of mappings) {
    const examination = examinationByCode.get(mappingGroup.examinationCode);
    if (!examination) throw new Error(`Seed examination ${mappingGroup.examinationCode} could not be loaded`);
    for (const subjectCode of mappingGroup.subjectCodes) {
      const subject = subjectByCode.get(subjectCode);
      if (!subject) throw new Error(`Seed subject ${subjectCode} could not be loaded`);
      const defaultQuestionCount =
        mappingGroup.examinationCode === 'JAMB' && subjectCode === 'USE_OF_ENGLISH'
          ? 60
          : mappingGroup.defaultQuestionCount;
      const configuration = {
        isActive: true,
        minimumQuestionCount: 1,
        maximumQuestionCount: 100,
        defaultQuestionCount,
        secondsPerQuestion: mappingGroup.secondsPerQuestion,
        durationMinutes: Math.ceil((defaultQuestionCount * mappingGroup.secondsPerQuestion) / 60),
      };
      await db.examinationSubject.upsert({
        where: {
          examinationId_subjectId: {
            examinationId: examination.id,
            subjectId: subject.id,
          },
        },
        update: configuration,
        create: {
          examinationId: examination.id,
          subjectId: subject.id,
          ...configuration,
        },
      });
    }
  }

  const topicNames: Record<string, string[]> = {
    MATH: ['Algebra', 'Arithmetic'],
    ENGLISH: ['Grammar', 'Reading Comprehension'],
    USE_OF_ENGLISH: ['Grammar', 'Reading Comprehension'],
  };
  for (const subject of allSubjects) {
    for (const name of topicNames[subject.code] ?? []) {
      await db.topic.upsert({
        where: { subjectId_name: { subjectId: subject.id, name } },
        update: { isActive: true },
        create: { subjectId: subject.id, name },
      });
    }
  }

  const math = subjectByCode.get('MATH');
  const jamb = examinationByCode.get('JAMB');
  if (!math || !jamb) throw new Error('Seed reference data could not be loaded');
  const algebra = await db.topic.findUniqueOrThrow({
    where: { subjectId_name: { subjectId: math.id, name: 'Algebra' } },
  });
  const samples = [
    ['Solve 2x + 4 = 10', ['2', '3', '4', '5'], 1, 'Subtract 4 and divide by 2.'],
    ['What is 12 × 3?', ['24', '30', '36', '42'], 2, 'Twelve groups of three equal 36.'],
    ['What is 25% of 80?', ['15', '20', '25', '30'], 1, 'One quarter of 80 is 20.'],
    ['Simplify 3x + 2x.', ['5', '5x', '6x', 'x'], 1, 'Like terms add to 5x.'],
    ['If x = 4, what is x²?', ['8', '12', '16', '20'], 2, 'Four squared is 16.'],
  ] as const;
  for (const [questionText, options, correct, explanation] of samples) {
    const existing = await db.question.findFirst({
      where: { examinationId: jamb.id, subjectId: math.id, questionText },
    });
    if (!existing) {
      await db.question.create({
        data: {
          examinationId: jamb.id,
          subjectId: math.id,
          topicId: algebra.id,
          questionText,
          explanation,
          status: 'PUBLISHED',
          options: {
            create: options.map((optionText, index) => ({
              label: String.fromCharCode(65 + index),
              optionText,
              position: index + 1,
              isCorrect: index === correct,
            })),
          },
        },
      });
    }
  }

  const students = [
    { registrationNumber: 'STU001', firstName: 'Ada', lastName: 'Okafor', classLevel: 'SS2' },
    { registrationNumber: 'STU002', firstName: 'Musa', lastName: 'Bello', classLevel: 'SS3' },
  ];
  for (const student of students) {
    await db.student.upsert({
      where: { registrationNumber: student.registrationNumber },
      update: {},
      create: student,
    });
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Seed failed');
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
