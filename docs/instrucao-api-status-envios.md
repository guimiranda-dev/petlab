# Implementar consulta de status de envios ao SimplesVet

## Objetivo

Implemente no backend da integração uma rota autenticada para o Petlab consultar, em lote, o status dos envios de exames ao SimplesVet. A lista de exames do Petlab precisa identificar quais laudos já foram enviados e quais estão em processamento, falharam ou têm resultado incerto.

O backend da integração deve continuar responsável pelo acesso ao banco que contém `public.exames_envios`. Não adicionar credenciais desse banco ao Petlab nem expor o banco diretamente ao navegador.

## Fluxo existente no Petlab

O navegador chama `POST /api/exams/{id}/upload` no servidor do Petlab. Essa rota valida a sessão Supabase, busca os dados do exame, gera o PDF e chama:

```http
POST https://almanaque-chat-ai-870579198997.us-central1.run.app/integrations/simplesvet/exames
Authorization: Bearer <EXAM_UPLOAD_TOKEN>
Idempotency-Key: petlab-exame-{id}
```

O corpo é multipart com `file`, `codigoAnimal`, `tipoExame`, `laboratorio` e `dataExame`.

O código local atualmente trata a resposta HTTP do envio, mas não consulta `exames_envios`. A resposta de sucesso, sozinha, não deve substituir a consulta do status persistido na listagem.

## Fonte de referência

Tabela: `public.exames_envios`.

| Coluna | Tipo | Observação |
| --- | --- | --- |
| `chave` | text | Chave primária; tamanho entre 1 e 128 caracteres |
| `fingerprint` | text | Obrigatório; uso interno |
| `status` | text | Obrigatório; valores abaixo |
| `codigo_animal` | text | Obrigatório |
| `codigo_exame` | text | Obrigatório |
| `arquivo_codigo` | text nullable | Uso interno |
| `arquivo_chave` | text nullable | Uso interno |
| `insert_id` | text nullable | Uso interno |
| `criado_em` | timestamptz | Obrigatório; default `now()` |
| `atualizado_em` | timestamptz | Obrigatório; default `now()` |

Status permitidos: `processando`, `enviando`, `concluido`, `falha`, `incerto`.

As constraints exigem `arquivo_codigo` e `arquivo_chave` quando o status é `enviando` ou `concluido`, e `insert_id` quando é `concluido`.

Confirme no código da integração como o header `Idempotency-Key` é persistido em `chave`. O vínculo esperado é:

```text
exames_envios.chave = "petlab-exame-" + exam.id
```

Não utilizar `codigo_exame` como se fosse o ID local do Petlab sem verificar sua semântica.

## Contrato proposto

Adicione a rota abaixo, respeitando os padrões existentes do projeto. Se houver conflito com uma rota dinâmica, ajuste o roteamento e documente o caminho final.

```http
POST /integrations/simplesvet/exames/status
Authorization: Bearer <token da integração>
Content-Type: application/json
```

Reutilize a autenticação existente se o token atual puder autorizar essa leitura com o escopo adequado. Caso o projeto exija uma credencial específica, documente sua configuração. Tokens ficam exclusivamente nos servidores.

### Requisição

```json
{
  "chaves": [
    "petlab-exame-123",
    "petlab-exame-456"
  ]
}
```

Requisitos:

- Aceitar de 1 a 100 chaves por requisição.
- Validar que cada chave é uma string entre 1 e 128 caracteres, sem aceitar valores vazios ou compostos apenas por espaços.
- Não alterar silenciosamente as chaves recebidas.
- Deduplicar as chaves antes da consulta.
- Consultar em lote por `chave`, usando parâmetros ou o SDK do banco, sem concatenar SQL.
- Aplicar o escopo de acesso da integração autenticada. Se houver múltiplos clientes, impedir que um token consulte registros de outro cliente; o prefixo da chave não substitui autorização.

### Resposta de sucesso — HTTP 200

```json
{
  "envios": [
    {
      "chave": "petlab-exame-123",
      "status": "concluido",
      "atualizado_em": "2026-11-23T15:30:00Z"
    }
  ],
  "nao_encontradas": [
    "petlab-exame-456"
  ]
}
```

- Retornar apenas `chave`, `status` e `atualizado_em` para os registros encontrados.
- Retornar a data em ISO 8601 com fuso horário.
- Cada chave única solicitada deve aparecer em exatamente um dos dois conjuntos.
- Nenhum registro encontrado também é sucesso: `envios: []` e todas as chaves em `nao_encontradas`.
- Não retornar `fingerprint`, dados do animal, códigos/chaves de arquivos ou `insert_id`.
- Uma chave sem registro significa **sem registro de envio nesta integração**; não comprova que nunca houve envio manual por outro canal.
- A consulta não deve gerar PDFs, iniciar envios, reenviar exames nem alterar registros.
- Evitar cache de respostas autenticadas: utilizar `Cache-Control: no-store`.

### Erros

Use o formato de erro existente no backend, com mensagem pública clara e sem detalhes internos. Documente o formato final.

| HTTP | Situação |
| --- | --- |
| 400 | Corpo inválido, quantidade de chaves inválida ou chave inválida |
| 401/403 | Autenticação ausente/inválida ou acesso não autorizado, conforme o padrão existente |
| 500/503 | Erro interno ou indisponibilidade do banco, conforme o padrão existente |

Falha na consulta não pode retornar sucesso com `nao_encontradas`, pois isso faria o Petlab interpretar indisponibilidade como ausência de registro.

## Uso previsto pelo Petlab

Esta seção explica o consumidor; a tarefa deste documento é implementar o backend da integração.

O servidor do Petlab consultará essa rota com as chaves dos exames da página atual, após validar a sessão e o acesso aos exames. O navegador não acessará a integração diretamente nem receberá seu token.

| Resultado da consulta | Identificação na lista |
| --- | --- |
| `concluido` | Enviado |
| `processando` ou `enviando` | Em processamento |
| `falha` | Falha no envio |
| `incerto` | A verificar |
| Chave não encontrada | Sem registro de envio |
| Erro na consulta | Status indisponível |

O Petlab atualizará a consulta após uma tentativa de envio. Enquanto houver estados em andamento, poderá consultar novamente com intervalo limitado. Esta nova rota deve apenas refletir o estado persistido.

## Validação e entrega

Verifique com testes adequados ao backend:

- Autenticação e escopo de acesso.
- Consulta com chaves existentes, inexistentes e misturadas.
- Os cinco status permitidos, sem transformar `incerto` ou `enviando` em `concluido`.
- Rejeição de payloads inválidos e lotes acima do limite.
- Deduplicação e ausência de campos internos na resposta.
- Falha do banco retornando erro, sem simular ausência de registros.
- Ausência de efeitos colaterais sobre os envios.

Entregue a implementação, os testes e a documentação com o caminho final da rota, autenticação, exemplos de requisição/resposta e qualquer configuração necessária. Preserve o comportamento da rota de upload existente.
