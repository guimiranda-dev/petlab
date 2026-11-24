import { useQuery } from '@tanstack/react-query';
import { parseExamUploadStatuses } from '@/types/exam-upload-status';

export function useExamUploadStatuses(ids: string[]) {
  const keys = ids.map((id) => `petlab-exame-${id}`).sort();
  return useQuery({
    queryKey: ['exam-upload-statuses', keys],
    enabled: keys.length > 0,
    retry: 1,
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/exams/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chaves: keys }),
        signal,
        cache: 'no-store',
      });
      if (response.redirected || !response.ok) throw new Error('Status indisponível');
      return parseExamUploadStatuses(await response.json(), keys);
    },
    refetchInterval: (query) => query.state.data?.envios.some((item) =>
      item.status === 'processando' || item.status === 'enviando') ? 10000 : false,
  });
}
