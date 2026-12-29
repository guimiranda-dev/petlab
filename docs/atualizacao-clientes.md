# Atualização de clientes

Configure `EXAM_UPLOAD_TOKEN` no ambiente do servidor, com o token da importação do SimplesVet. Em desenvolvimento, use `.env.local` e reinicie o Next.js após alterar a variável. Configure a mesma variável no ambiente de produção.

Na listagem de exames, **Atualizar clientes** chama uma rota autenticada do Petlab, que solicita a importação ao serviço. A página mostra o carregamento até a resposta e é recarregada após o sucesso. Em caso de erro, a mensagem é exibida na página. O serviço usa GET e autenticação Bearer; não exige um User-Agent específico.
