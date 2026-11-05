# NASH + ComfyUI — executor v1

## Estado

O código adiciona uma API autenticada no Worker para submeter workflows, consultar o histórico de uma tarefa e recuperar imagens de saída. Isso não significa que uma instância ComfyUI já esteja conectada ou que o recurso esteja validado em produção.

## Requisitos do endpoint

- Instância ComfyUI própria ou serviço autorizado, acessível por HTTPS.
- Endpoint atrás de um proxy/API gateway que valide um token Bearer. A instalação padrão do ComfyUI não deve ser presumida como protegida por esse mecanismo.
- O endpoint deve expor a API HTTP compatível com ComfyUI: POST /prompt, GET /history/{prompt_id} e GET /view.
- O endpoint deve ser dedicado e confiável. O Worker bloqueia HTTP, hosts locais óbvios e redirecionamentos, mas não substitui controles de rede do operador.

## Configuração no Cloudflare Worker

Configure como secrets, nunca no código ou no navegador:
- COMFYUI_BASE_URL: URL HTTPS pública do gateway ComfyUI.
- COMFYUI_API_TOKEN: token Bearer do gateway.

Não coloque token em workflow, prompt, URL ou mensagens. Não compartilhe o token no chat.

## API interna

Todas as rotas exigem sessão NASH válida:
- POST /api/comfyui/jobs com JSON contendo workflow: envia workflow e retorna promptId.
- GET /api/comfyui/jobs/{promptId}: consulta estado e metadados dos outputs.
- GET /api/comfyui/output?filename=...&subfolder=...&type=output: recupera imagem PNG/JPEG/WebP/GIF, limitada a 12 MB.

A submissão é limitada a workflows JSON de 48 KB, 500 nós de primeiro nível e rate limit existente do Worker. O token é enviado apenas server-side. Redirecionamentos são bloqueados. Arquivos com caminhos suspeitos, tipos não permitidos e respostas não-imagem são rejeitados.

## Validação necessária antes de ativar

1. Configurar endpoint e token no ambiente Preview.
2. Usar workflow mínimo de teste com checkpoint permitido.
3. Confirmar submissão, prompt_id, estado concluído e recuperação de imagem.
4. Confirmar que token inválido falha, que workflow malformado é rejeitado e que sessão ausente recebe 401.
5. Só então atualizar o painel de capacidades para indicar ComfyUI validado.

O NASH ainda não envia automaticamente todo pedido de imagem ao ComfyUI; esta entrega disponibiliza a camada segura de execução para a próxima integração da interface/orquestrador.