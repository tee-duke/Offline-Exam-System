export type AlocQuestion = {
  id?: unknown;
  text?: unknown;
  options?: unknown;
  correctAnswer?: unknown;
  examType?: unknown;
  subject?: unknown;
  year?: unknown;
  section?: unknown;
  imageUrl?: unknown;
  questionNumber?: unknown;
  hasPassage?: unknown;
  country?: unknown;
};

export type AlocResponse = {
  data?: unknown;
  pagination?: {
    nextCursor?: unknown;
    hasMore?: unknown;
  };
  meta?: unknown;
};
