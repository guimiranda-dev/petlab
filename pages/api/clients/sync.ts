import type { NextApiRequest, NextApiResponse } from 'next';
import { createClient } from '@/utils/supabase/api';

const IMPORT_URL = 'https://almanaque-chat-ai-870579198997.us-central1.run.app/imports/clientes/simplesvet';

export default async function handler(request: NextApiRequest, response: NextApiResponse) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método não permitido.' });
  }

  try {
    const supabase = createClient(request, response);
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return response.status(401).json({ error: 'Sessão expirada. Entre novamente.' });

    const token = process.env.EXAM_UPLOAD_TOKEN?.trim();
    if (!token) return response.status(503).json({ error: 'Configure EXAM_UPLOAD_TOKEN no servidor.' });

    const upstream = await fetch(IMPORT_URL, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      cache: 'no-store',
    });
    if (!upstream.ok) {
      return response.status(502).json({ error: `Não foi possível atualizar os clientes (HTTP ${upstream.status}).` });
    }
    const result = await upstream.json();
    if (Array.isArray(result.falhas) && result.falhas.length > 0) {
      return response.status(502).json({ error: 'A atualização terminou com falhas em alguns registros. Confira a integração antes de tentar novamente.' });
    }
    return response.status(200).json({ success: true });
  } catch {
    return response.status(503).json({ error: 'Não foi possível conectar ao serviço de importação.' });
  }
}
