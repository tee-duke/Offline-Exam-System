export type NormalizedQuestion = {
  source: 'LOCAL' | 'ALOC';
  sourceQuestionId: string;
  localQuestionId?: string;
  examinationCode: 'WAEC' | 'NECO' | 'JAMB';
  subjectCode: string;
  year?: number;
  section?: string;
  questionText: string;
  options: Array<{
    sourceOptionId?: string;
    label: string;
    text: string;
  }>;
  correctOption: string;
  explanation?: string;
  fingerprint: string;
};

export type LocalQuestionCandidate = {
  id: string;
  questionText: string;
  explanation: string | null;
  year: number | null;
  options: Array<{
    id: string;
    label: string;
    optionText: string;
    position: number;
    isCorrect: boolean;
  }>;
};
