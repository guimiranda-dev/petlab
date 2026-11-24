import { ExamType } from '@/types/exam_types';

export const simplesvetExamTypes: Record<ExamType, 'hemograma' | 'bioquimico' | 'outros'> = {
  [ExamType.hemograma]: 'hemograma',
  [ExamType.bioquimico]: 'bioquimico',
  [ExamType.reticulocitos]: 'outros',
  [ExamType.coproparasitologico]: 'outros',
  [ExamType.urinalise]: 'outros',
};
