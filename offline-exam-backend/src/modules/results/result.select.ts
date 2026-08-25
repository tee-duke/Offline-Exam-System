import { Prisma } from '@prisma/client';

export const RESULT_SELECT = {
  id: true,
  attemptId: true,
  correctAnswers: true,
  incorrectAnswers: true,
  unansweredQuestions: true,
  score: true,
  percentage: true,
  createdAt: true,
  updatedAt: true,
  attempt: {
    select: {
      id: true,
      status: true,
      totalQuestions: true,
      startedAt: true,
      expiresAt: true,
      submittedAt: true,
      durationSeconds: true,
      student: {
        select: {
          id: true,
          registrationNumber: true,
          firstName: true,
          lastName: true,
          classLevel: true,
        },
      },
      examination: { select: { id: true, code: true, name: true } },
      subject: { select: { id: true, code: true, name: true } },
    },
  },
} satisfies Prisma.ResultSelect;
