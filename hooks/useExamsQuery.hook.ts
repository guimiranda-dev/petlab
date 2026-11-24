import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/utils/supabase/client';
import { ExamListItem } from '@/types/exam';
import { ExamType } from '@/types/exam_types';

export interface ExamsRequest {
  limit: number;
  currentPage: number;
  type: ExamType | null;
  startDate: string | null;
  endDate: string | null;
  owner?: string;
  pet?: string;
}

async function getExams(props: ExamsRequest): Promise<{ data: ExamListItem[]; count: number }> {
  const supabase = createClient();
  const { limit, currentPage, type, startDate, endDate, owner, pet } = props;

  const offset = (currentPage - 1) * limit;

  let query = supabase
    .from('exam')
    .select(
      `
      id, date, exam_type,
      vet:vet(name),
      pet:pet(
        name, specie, breed, external_id,
        owner:owner(name)
      )
    `,
      { count: 'estimated' },
    )
    .is('deleted_at', null);

  // Filtro por tipo de exame
  if (type) {
    query = query.eq('exam_type', type);
  }

  // Filtro por data inicial
  if (startDate) {
    query = query.gte('date', startDate);
  }

  // Filtro por data final
  if (endDate) {
    query = query.lte('date', endDate);
  }

  // Filtro por owner ou pet
  if (pet) {
    query = query.eq('pet_id', pet);
  } else if (owner) {
    const { data: pets } = await supabase.from('pet').select('id').eq('owner_id', owner);

    if (pets && pets.length > 0) {
      query = query.in(
        'pet_id',
        pets.map((pet) => pet.id),
      );
    }
  }

  // Ordenação, paginação e execução
  const { data, error, count } = await query
    .order('date', { ascending: false })
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)
    .overrideTypes<ExamListItem[]>();

  if (error) {
    throw error;
  }

  return { data, count: count || 1 };
}

export function useExamsQueryHook(props: ExamsRequest) {
  return useQuery({
    queryKey: ['exams', props],
    queryFn: () => getExams(props),
  });
}
