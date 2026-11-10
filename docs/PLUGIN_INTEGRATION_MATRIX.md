# NASH90s — matriz de integrações do ambiente de engenharia

**Revisão:** 2026-11-06  
**Catálogo:** 89 capacidades operacionais + NASH SINGULARITY (habilidade 90).  
**Objetivo:** registrar ferramentas disponíveis para construir, auditar e validar o NASH sem confundir conectores do ambiente de engenharia com integrações incorporadas ao produto.

## Conectores disponíveis no ambiente de engenharia

| Conector | Uso na construção do NASH | Estado no runtime NASH |
|---|---|---|
| GitHub | Repositório, branches, commits, PRs e workflows | Não integrado como conector do runtime |
| TinyFish | Pesquisa e auditoria de páginas e fluxos web | Não integrado |
| Neon | PostgreSQL e backend | Não provisionado nem integrado |
| PostHog | Eventos, erros, métricas e feature flags | Não integrado |
| Vercel | Previews, deploys e logs | Não validado como hospedagem NASH |
| Railway | Serviços e execução de backend | Não provisionado nem integrado |
| Render | APIs, serviços e logs | Não provisionado nem integrado |
| Replit | Prototipagem e desenvolvimento auxiliar | Não substitui o repositório oficial |
| Higgsfield | Geração audiovisual | Não integrado ao runtime NASH |

A presença de uma ferramenta no ambiente de engenharia significa que o assistente pode usá-la quando a conexão e as permissões estiverem disponíveis. Não significa que o NASH em produção tenha credenciais, adaptadores ou acesso a essas contas.

## Firebase

A instalação do plugin Firebase no ChatGPT falhou. Firebase permanece como integração desejada para avaliação via SDK oficial (Authentication, Firestore e Storage), mas não entra na contagem de conectores instalados nem deve ser marcado como conectado. A integração direta exige configuração de projeto e regras de segurança; segredos administrativos nunca podem ser expostos no cliente.

## Regras de uso conjunto

1. GitHub é a fonte de verdade do código e das Pull Requests.
2. TinyFish audita interfaces e previews quando a automação estiver disponível; registrar URL, horário e evidência.
3. Neon, Supabase e Firebase são opções de backend que devem ser comparadas antes de provisionar; não criar bancos redundantes.
4. PostHog é observabilidade, não substitui logs de segurança nem testes.
5. Vercel, Railway e Render são alternativas de hospedagem; selecionar uma principal após teste de compatibilidade, custo, persistência e domínio estável.
6. Replit é ambiente auxiliar, não uma segunda fonte de verdade do repositório.
7. Higgsfield é ferramenta audiovisual, não dependência de autenticação ou backend.
8. Nenhuma integração deve receber secrets pelo chat, nem executar operações pagas ou irreversíveis sem autorização específica.
9. Não fazer merge nem deploy de produção sem aprovação explícita.
10. Não converter "disponível no ambiente de engenharia" em "conectado ao NASH" sem evidência.

## Prioridade de finalização

1. Recuperar acesso seguro do proprietário e provar login real.
2. Preparar Preview independente da Cloudflare sem expor o aplicativo anonimamente.
3. Preservar e migrar memória, conversas, arquivos e tarefas com checksum e rollback.
4. Ligar observabilidade e testes de integração.
5. Validar provedores e executores, incluindo limites e fallback.
6. Validar áudio, imagem, vídeo, Colab/ComfyUI e PWA em dispositivos reais.
