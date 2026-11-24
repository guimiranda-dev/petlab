import type { NextApiRequest, NextApiResponse } from 'next';
import { createClient } from '@/utils/supabase/api';
import { parseExamUploadStatuses } from '@/types/exam-upload-status';

const STATUS_URL = 'https://almanaque-chat-ai-870579198997.us-central1.run.app/integrations/simplesvet/exames/status';

export default async function handler(request: NextApiRequest, response: NextApiResponse) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método não permitido.' });
  }
  try {
    const supabase = createClient(request, response);
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return response.status(401).json({ error: 'Sessão expirada. Entre novamente.' });

    const keys: unknown = request.body?.chaves;
    if (!Array.isArray(keys) || keys.length < 1 || keys.length > 100 || keys.some((key) =>
      typeof key !== 'string' || key.length > 128 || !/^petlab-exame-[A-Za-z0-9-]+$/.test(key))) {
      return response.status(400).json({ error: 'Informe de 1 a 100 chaves de exames válidas.' });
    }
    const uniqueKeys = Array.from(new Set(keys as string[]));
    const ids = uniqueKeys.map((key) => key.slice('petlab-exame-'.length));
    // Respeita as mesmas políticas RLS da listagem antes de consultar a integração.
    const { data, error } = await supabase.from('exam').select('id').in('id', ids).is('deleted_at', null);
    if (error) return response.status(500).json({ error: 'Não foi possível verificar os exames.' });
    const visible = new Set((data ?? []).map((exam) => String(exam.id)));
    if (ids.some((id) => !visible.has(id))) {
      return response.status(403).json({ error: 'Exame indisponível ou sem permissão de acesso.' });
    }
    const token = process.env.EXAM_UPLOAD_TOKEN?.trim();
    if (!token) return response.status(503).json({ error: 'Configure EXAM_UPLOAD_TOKEN no servidor.' });
    const upstream = await fetch(STATUS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ chaves: uniqueKeys }),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
      cache: 'no-store',
    });
    if (!upstream.ok) return response.status(502).json({ error: 'Não foi possível consultar o serviço de status.' });
    let result;
    try {
      result = parseExamUploadStatuses(await upstream.json(), uniqueKeys);
    } catch {
      return response.status(502).json({ error: 'Resposta inválida do serviço de status.' });
    }
    return response.status(200).json(result);
  } catch {
    return response.status(503).json({ error: 'Status de envio indisponível. Tente novamente.' });
  }
}
