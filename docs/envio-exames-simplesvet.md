# Enviar PDFs de exames ao SimplesVet

## Ativação

1. Aplique `supabase/migrations/20261110000000_create_exam_uploads.sql` no Supabase.
2. Publique a aplicação pelo workflow existente.
3. Na plataforma que gera o PDF, configure a URL e o token deste endpoint.

Por padrão, o endpoint usa o `CLIENT_IMPORT_TOKEN` existente. Esse token também permite acesso às importações: compartilhe-o apenas com uma plataforma confiável no backend. Para ter uma credencial exclusiva, crie um secret no GCP, conceda `roles/secretmanager.secretAccessor` à conta de runtime e configure a variável **EXAM_UPLOAD_SECRET** no environment GitHub `production` com o nome desse secret. O workflow passa o valor como `EXAM_UPLOAD_TOKEN`; quando configurado, ele substitui o token de importação neste endpoint. Não coloque tokens no navegador ou no PDF.

A autenticação do SimplesVet usa `SIMPLESVET_EMAIL` e `SIMPLESVET_PASSWORD` por HTTP direto (`fetch`), sem abrir Chromium. Cookies do cURL e tokens colados na conversa não são utilizados. A integração mantém seu próprio cookie jar em memória. A autenticação é compartilhada com os importadores. Os fluxos que ainda precisam de páginas usam Playwright com cookies fornecidos pelo serviço central, sem login próprio. Veja [a autenticação central](autenticacao-simplesvet.md). O runtime Node mínimo é 20.18.1, compatível com as novas bibliotecas de cookies e HTML.

## Cadastro

`POST /integrations/simplesvet/exames`

Headers:

- `Authorization: Bearer <token>`
- `Idempotency-Key: <identificador estável desse exame na plataforma de origem>`

Body `multipart/form-data`:

| Campo | Obrigatório | Descrição |
|---|---|---|
| `file` | Sim | PDF com até 10 MB; extensão `.pdf` e assinatura `%PDF-`. |
| `codigoAnimal` | Sim | Código visual da ficha, por exemplo `725`. O animal e o tutor precisam estar sincronizados, com os códigos internos preenchidos. |
| `tipoExame` | Sim | `bioquimico`, `hemograma` ou `outros`. Código e nome do modelo são resolvidos automaticamente pelo enum. |
| `laboratorio` | Sim | Nome do laboratório; respeita o limite do campo definido pelo modelo. |
| `dataExame` | Sim | Data do exame em `YYYY-MM-DD`. Também define a data do evento no SimplesVet; o horário é preenchido automaticamente com a hora atual do envio, em `America/Sao_Paulo`. |
| `observacao` | Não | Texto de até 10.000 caracteres. |
| `atributos` | Não | Objeto JSON em texto com IDs dos campos dinâmicos e respectivos valores textuais. Necessário para outros campos obrigatórios do modelo; nenhum resultado é extraído/inferido do PDF. |

Mapeamento definido em `src/integrations/exam-type.ts`:

| `tipoExame` | Código no SimplesVet | Nome |
|---|---|---|
| `bioquimico` | `746839` | Bioquímico |
| `hemograma` | `746847` | Hemograma |
| `outros` | `746848` | Outros |

Não é necessário enviar `codigoExame` nem `nomeExame`. Valores fora do enum são recusados com HTTP 400 antes de gravar a tentativa ou enviar o PDF. O retorno continua informando o `codigoExame` numérico resolvido.

Os campos com rótulo `Laboratório` e `Data` são preenchidos automaticamente. IDs de atributos são consultados via `acao=descricao` para cada tipo/animal, e não são fixados no código. Outros campos obrigatórios, inclusive em modelos diferentes do exemplo, precisam ser fornecidos por `atributos`; a validação ocorre antes do upload. Valores desse protocolo não podem conter `|`.

Exemplo para a plataforma/Insomnia, após o deploy:

```bash
curl --request POST \
  'https://almanaque-chat-ai-870579198997.us-central1.run.app/integrations/simplesvet/exames' \
  --header "Authorization: Bearer ${EXAM_UPLOAD_TOKEN}" \
  --header 'Idempotency-Key: petlab-exame-123' \
  --form 'file=@/caminho/exame.pdf;type=application/pdf' \
  --form-string 'codigoAnimal=725' \
  --form-string 'tipoExame=hemograma' \
  --form-string 'laboratorio=Petlab' \
  --form-string 'dataExame=2026-11-10'
```

Use no shell o valor do token exclusivo ou do `CLIENT_IMPORT_TOKEN`, conforme a configuração. Não copie o `Content-Type` multipart nem o boundary do navegador: o cliente HTTP gera esses valores. A outra plataforma envia os bytes do arquivo, não uma URL do PDF.

Resposta HTTP 201:

```json
{
  "status": "concluido",
  "idIntegracao": "petlab-exame-123",
  "codigoAnimal": "725",
  "codigoExame": "746847",
  "insertId": "IDENTIFICADOR_RETORNADO_PELO_SIMPLESVET",
  "codigoArquivo": "IDENTIFICADOR_DO_UPLOAD",
  "reutilizado": false
}
```

O `insertId` é preservado como retornado pelo `exame_crud.php`, sem assumir que é o ID interno `aex_int_codigo`. Os PDFs são enviados diretamente ao SimplesVet e não são persistidos no Supabase nem no disco da aplicação. Só há metadados, fingerprint e identificadores para controlar repetição. O nome do arquivo enviado ao SimplesVet é `exame.pdf`.

A plataforma continua enviando somente `dataExame`. A integração combina essa data com a hora atual imediatamente antes de cadastrar o exame. A hora do servidor é convertida para `America/Sao_Paulo`, independentemente do fuso do Cloud Run, e não entra como valor variável no fingerprint de idempotência.

## Fluxo e repetição

A rotina valida a requisição, assume atomicamente a chave no Supabase, obtém a sessão HTTP, confere a ficha do animal, consulta `modelo`/`descricao`, faz `insArq` e finalmente `ins`. Não há repetição automática das operações HTTP com efeitos de gravação.

- Mesmo identificador e conteúdo já concluídos: devolve o resultado salvo, com `reutilizado=true`, sem cadastrar novamente.
- Mesmo identificador com PDF/campos diferentes: HTTP 409, exceto quando o registro anterior estiver em `falha` e a nova tentativa for adquirida.
- Chamada concorrente ou registro em `processando`, `enviando` ou `incerto`: HTTP 409; não crie outra chave para contornar.
- Falha confirmada antes de salvar, ou `status=false` no cadastro: marca `falha`. Após aplicar `20261112000000_allow_retry_failed_exam_uploads.sql`, a mesma chave pode ser repetida inclusive com campos corrigidos ou PDF regenerado. A RPC atualiza o fingerprint e os códigos de animal/exame ao adquirir a nova tentativa. Se o conteúdo mudou, limpa os identificadores do arquivo anterior e faz novo upload; se for idêntico, pode reutilizar um upload confirmado. A aquisição é atômica e não reabre `processando`, `enviando`, `incerto` ou `concluido`.
- Timeout/erro de comunicação após começar `ins`, resposta inconclusiva ou falha ao persistir sua confirmação: marca `incerto` quando possível. É necessário conferir o prontuário no SimplesVet antes de qualquer novo envio. O registro pode ter sido criado mesmo com resposta HTTP 502 da integração.
- Se o processo for interrompido abruptamente, o estado pode permanecer em processamento/enviando e exige conferência manual. Não há desbloqueio por tempo: expirar uma trava sem verificar a origem poderia duplicar o exame.

Consulte os metadados com o mesmo token:

`GET /integrations/simplesvet/exames/petlab-exame-123`

A tabela `exames_envios` não deve ser apagada como se fosse um log descartável: seus registros impedem a duplicação dos exames. Não existe endpoint de exclusão/desbloqueio automático. Uploads que perderem a confirmação antes do cadastro podem deixar um anexo órfão no SimplesVet; o fluxo fornecido não documenta uma exclusão segura desses anexos.

Este endpoint grava o exame **no SimplesVet**. Sua cópia no histórico do Supabase continua seguindo a rotina de importação de históricos existente. O endpoint não utiliza IA para analisar o PDF nem gera resultados estruturados automaticamente.

## Verificações realizadas na implementação

Build TypeScript concluído. Nenhum exame real foi cadastrado, nenhum PDF foi enviado e a migration não foi aplicada durante a implementação. O primeiro envio após ativação precisa ser acompanhado pela plataforma chamadora e conferido na ficha do animal.

## Duração das etapas

Os logs do `ExamUploadService` incluem `envio_exame_etapa` e um resumo `envio_exame_tempos`, correlacionados por um UUID `medicao`. Eles medem validação, idempotência, consultas ao Supabase, autenticação HTTP ou reutilização da sessão, carregamento do ambiente no login inicial, conferência do animal, modelo/campos, upload, cadastro e persistência. Não incluem arquivo, cookies, campos clínicos ou códigos do paciente. `etapa_interrompida` mede o intervalo desde a última etapa concluída quando há falha.

O total medido começa na entrada do serviço, após autenticação da rota e recebimento do multipart; não inclui rede até o Cloud Run, cold start anterior à execução nem as etapas da plataforma geradora. A resposta HTTP do endpoint permanece a mesma. Para avaliar a duração completa da requisição, compare com `httpRequest.latency` do Cloud Run. As operações de upload e cadastro continuam sem repetição automática.

### Sessão HTTP e falhas de login

Na inicialização pela rota `dados-sessao`, o login faz um POST diretamente a `/login/crud.php` com `acao=get_ambientes`, e-mail, senha e `AMBIENTE` vazio, como na chamada sem cookies fornecida. As respostas `Set-Cookie` são guardadas em um cookie jar. Se a resposta trouxer `dadoslogin.authorization`, o token retornado pelo próprio servidor é usado na sessão; não aceitamos esse token como parâmetro da plataforma chamadora.

Quando há várias clínicas, o fluxo faz outro POST com `acao=login` para a configurada em `SIMPLESVET_AMBIENTE_ID` (padrão `30729`). A clínica é conferida quando informada na resposta/claims do token. As claims da resposta HTTPS são usadas apenas para conferir a clínica e identificar o vencimento, não para autenticar requisições recebidas de terceiros.

Um GET autenticado à página de clientes obtém `AMBIENTE`, sem executar JavaScript. Modelos e atributos são lidos com Cheerio. Upload e cadastro são feitos com `fetch`, sem navegador. Os cookies seguem domínio, caminho e expiração via `tough-cookie`. Redirecionamentos só são seguidos em GETs para a mesma origem; POSTs não são repetidos automaticamente.

A sessão é lida do Vault do Supabase e renovada por HTTP em `dados-sessao` quando o token expira. O refresh-token e os cookies são preservados. O envio de exames não faz login; se a sessão estiver ausente ou não puder ser renovada, inicialize/recupere em `POST /integrations/simplesvet/dados-sessao`. Somente essa rota permite novo login e alternativa pelo navegador. Reinícios/deploys não apagam a sessão. Não há repetição automática de upload/cadastro. Veja [ativação, migration e scheduler](autenticacao-simplesvet.md).

No envio, os tempos distinguem `sessao_vault_reutilizada` e `sessao_http_verificada`. As etapas de login e navegador aparecem apenas na manutenção `dados-sessao`, quando ela precisa recuperar o acesso.

O login continua respeitando as exigências retornadas pelo servidor. `envio_exame_falha` informa `medicao`, `aposEtapa`, tipo controlado e, quando disponível, `codigo`:

| Código | Significado |
|---|---|
| `session_missing` | Inicialize a sessão em POST `/integrations/simplesvet/dados-sessao`. |
| `captcha_required` | A rota de manutenção não conseguiu concluir a validação da página oficial; desafios interativos exigem validação humana. |
| `mfa_required` | O servidor exige código por e-mail. |
| `access_blocked` | Acesso bloqueado ou ação pendente na conta. |
| `credentials_rejected` | Autenticação recusada; revisar credenciais/restrições da conta. |
| `environment_missing` | A clínica configurada não está disponível ou não corresponde à sessão. |
| `invalid_reply` | Resposta de autenticação ou AMBIENTE não reconhecidos. |
| `session_expired` | Sessão expirada ou recusada. Os cookies/refresh persistidos são preservados para renovação ou recuperação pela rota de manutenção. |
| `rate_limited` | HTTP 429 retornado pelo SimplesVet, informado em `upstreamStatus`; não é o 429 de capacidade do Cloud Run. |
| `http_error` | Outra falha HTTP na comunicação com a origem. |

Os logs não incluem respostas brutas do login, e-mail, senha, cookies ou tokens. Falhas confirmadas antes do cadastro podem ser repetidas com a mesma chave e conteúdo. Não use uma chave nova para contornar um estado incerto depois de enviar `ins`.

Os campos do endpoint de exames não mudam. A persistência de sessão exige a migration do Vault descrita no guia de autenticação. Basta publicar a imagem atualizada com `package.json` e lockfile. Não houve upload real nem login com credenciais durante essa alteração; o sucesso informado na chamada sem cookies é a evidência fornecida pelo usuário, não uma garantia de comportamento idêntico a partir do IP do Cloud Run.

### HTTP 429 antes de entrar no endpoint

A mensagem do Cloud Run “The request was aborted after waiting too long for an available instance” indica falta de capacidade para iniciar a chamada. Não é uma recusa do SimplesVet e não significa limite de exames por usuário. Essa tentativa não executou o cadastro, mas outros envios da mesma integração podem estar ativos: mantenha a mesma chave de idempotência ao repetir.

O workflow mantém no máximo 1 instância, com concorrência 4, 2 CPUs e 2 GiB. Aumentar instâncias pode contornar momentaneamente a fila, mas não resolve por si só gargalos na origem. O fluxo de exames prioriza HTTP e reaproveita o login; o endpoint de exames nunca abre Chromium para login. A recuperação de sessão é exclusiva da rota dados-sessao. O 429 confirma indisponibilidade de instância, mas sozinho não identifica quais chamadas ocuparam o serviço. Compare as novas medições HTTP antes de ampliar recursos.

Se o limite chegou a ser aumentado manualmente, restaure-o no Cloud Shell:

```bash
gcloud run services update almanaque-chat-ai \
  --project=vernal-citadel-309420 \
  --region=us-central1 \
  --max=1
```

Essa configuração também será mantida pelo próximo deploy. A redução de instâncias não elimina por si só a possibilidade de 429 enquanto houver requisições longas ocupando a concorrência disponível.

## Consulta de status em lote

`POST /integrations/simplesvet/exames/status` retorna HTTP 200 e `Cache-Control: no-store`. Não há conflito com `GET /integrations/simplesvet/exames/:chave`, que continua disponível. A consulta apenas lê `public.exames_envios`, sem gerar PDF, chamar o SimplesVet ou alterar envios.

Use `Authorization: Bearer <EXAM_UPLOAD_TOKEN>`; na ausência dessa configuração, vale `CLIENT_IMPORT_TOKEN`, conforme a autenticação do upload. Os tokens são exclusivos dos servidores. Usa as mesmas configurações `SUPABASE_URL` e `SUPABASE_KEY` do upload, sem nova migration.

O escopo atual é uma única integração por implantação/banco: o token autoriza a leitura dos registros dessa integração inteira. Não há clientes/tenants distintos na tabela nem credenciais com escopos por cliente. Não compartilhe esse token/banco entre clientes que precisem de isolamento; para isso é necessário adicionar vínculo de cliente aos registros e autorização por cliente antes de habilitar o compartilhamento. Prefixos de chave não são autorização.

```bash
curl --request POST \
  'https://almanaque-chat-ai-870579198997.us-central1.run.app/integrations/simplesvet/exames/status' \
  --header "Authorization: Bearer ${EXAM_UPLOAD_TOKEN}" \
  --header 'Content-Type: application/json' \
  --data '{"chaves":["petlab-exame-123","petlab-exame-456"]}'
```

```json
{
  "envios": [
    {
      "chave": "petlab-exame-123",
      "status": "concluido",
      "atualizado_em": "2026-11-23T15:30:00.000Z"
    }
  ],
  "nao_encontradas": ["petlab-exame-456"]
}
```

Aceita de 1 a 100 chaves antes da deduplicação, cada uma string de 1 a 128 caracteres e não composta apenas por espaços. Preserva os valores recebidos, incluindo espaços nas extremidades, e consulta as chaves únicas em um único filtro PostgREST com valores escapados. Cada chave única aparece uma vez, em `envios` ou `nao_encontradas`, na ordem da requisição. Nenhum registro encontrado também retorna 200. Apenas `chave`, `status` e `atualizado_em` são expostos; a data é normalizada para ISO 8601 em UTC. Os cinco status persistidos são preservados: `processando`, `enviando`, `concluido`, `falha`, `incerto`.

O upload passa o header `Idempotency-Key` sem alteração como `p_chave` para `assumir_envio_exame`, que o grava em `exames_envios.chave`. Assim, use `petlab-exame-{id}` tanto no upload quanto na consulta. `codigo_exame` identifica o modelo de exame no SimplesVet, não o ID do Petlab. Uma chave não encontrada significa sem registro nesta integração; não exclui envio manual por outro canal.

Erros seguem o formato padrão do Nest: `{"statusCode":400,"message":"...","error":"Bad Request"}`. Payload inválido retorna 400; token ausente/inválido retorna 401 (`Unauthorized`). Falha de consulta retorna 500 com `error: "Internal Server Error"` e mensagem pública `Não foi possível consultar o status dos envios.`, sem detalhes do banco e sem `nao_encontradas`. Ausência de configuração de token também retorna 500, conforme o guard existente.

Validação local: `pnpm build && node --test tests/exam-status.test.mjs`. Os testes HTTP usam banco simulado, sem acessar serviços externos.
