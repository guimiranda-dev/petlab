export const examUploadStatuses = ['processando', 'enviando', 'concluido', 'falha', 'incerto'] as const;
export type ExamUploadStatus = (typeof examUploadStatuses)[number];
export interface ExamUploadStatuses {
  envios: { chave: string; status: ExamUploadStatus; atualizado_em: string }[];
  nao_encontradas: string[];
}

export function parseExamUploadStatuses(value: unknown, keys: string[]): ExamUploadStatuses {
  const body = value as ExamUploadStatuses | null;
  if (!body || !Array.isArray(body.envios) || !Array.isArray(body.nao_encontradas)) {
    throw new Error('Resposta inválida do serviço de status.');
  }
  const remaining = new Set(keys);
  const envios = body.envios.map((item) => {
    if (!item || !remaining.delete(item.chave) || !examUploadStatuses.includes(item.status) ||
      typeof item.atualizado_em !== 'string' || !Number.isFinite(Date.parse(item.atualizado_em))) {
      throw new Error('Resposta inválida do serviço de status.');
    }
    return { chave: item.chave, status: item.status, atualizado_em: item.atualizado_em };
  });
  const nao_encontradas = body.nao_encontradas.map((key) => {
    if (typeof key !== 'string' || !remaining.delete(key)) {
      throw new Error('Resposta inválida do serviço de status.');
    }
    return key;
  });
  if (remaining.size) throw new Error('Resposta incompleta do serviço de status.');
  return { envios, nao_encontradas };
}
