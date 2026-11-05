# NASH — Engenharia independente e central multimodal

## Princípio de arquitetura

NASH é o produto e o ambiente de execução. ComfyUI, modelos abertos e serviços externos são adaptadores de capacidade, não o núcleo nem a identidade do NASH.

O sistema deve continuar utilizável quando qualquer provedor externo sair do ar, mudar preço ou perder acesso. Para isso, cada capacidade deve ter:
1. Uma implementação nativa/open-weight preferencial, quando tecnicamente possível.
2. Um contrato de entrada/saída independente de fornecedor.
3. Adaptadores opcionais para provedores externos.
4. Verificação de disponibilidade e custo antes da execução.
5. Histórico, arquivos e resultados sob controle do NASH.

Não copiar código, pesos, interfaces privadas, APIs não documentadas ou serviços proprietários. Reconstruir os fluxos de trabalho a partir de capacidades observáveis, padrões abertos e implementações licenciadas.

## Componentes do NASH Core

- **Capability Registry:** catálogo único de funções, requisitos, estado, modalidade, dependências, custo e fallback.
- **Intent Router:** transforma pedido em plano de execução, seleciona engine e prepara workflow.
- **Workflow Engine:** executa grafos/tarefas com etapas, cancelamento, timeout, retry idempotente e progresso.
- **Model Runtime:** executa modelos locais/open-weight quando há hardware compatível; remoto apenas como executor opcional.
- **Node/Adapter Runtime:** instala e chama nós compatíveis com ComfyUI e adaptadores próprios.
- **Asset Library:** imagens, vídeos, áudios, máscaras, arquivos e referências; upload, preview, metadados, versionamento e download.
- **Job Queue + Checkpoints:** fila persistente, logs, progresso, pausa/retomada e recuperação.
- **Provider Connectors:** conectores isolados e opcionais para Higgsfield e outros provedores.
- **Policy & Cost Guard:** limites de custo, permissões, confirmação para operações externas pagas e proteção de credenciais.

## Contrato comum de uma capacidade

Cada módulo deve declarar:
- `id`, nome, categoria e versão.
- Modalidades de entrada e saída.
- Esquema de parâmetros e validação.
- Engine nativa e adaptadores opcionais.
- Dependências de hardware/modelo/credencial.
- Estado: `ready`, `limited`, `missing`, `error`.
- Estimativa de custo/tempo, se disponível.
- Testes de saúde e teste funcional.
- Fallback escolhido quando a engine primária não estiver disponível.

O NASH nunca deve mostrar “funcionando” só porque uma chave existe. “Configurado”, “conectado”, “testado” e “pronto para executar” são estados diferentes.

## Interface única no iPhone

### 1. Barra principal
- Conversar
- Criar
- Biblioteca
- Tarefas
- Ferramentas
- Configurações

### 2. Central Criar
Uma área de trabalho multimodal compartilhada:
- Prompt/instruções.
- Upload de imagem, vídeo e áudio.
- Referências múltiplas com preview, ordem e remoção.
- Máscara/área de edição quando suportado.
- Proporção, duração, resolução, seed e parâmetros avançados.
- Seleção de capacidade/engine com recomendação automática.
- Estimativa, permissões e botão executar.
- Progresso, cancelar, repetir e enviar para biblioteca.
- Download/exportação do resultado.

### 3. Ferramentas como botões de capacidades
Botões não devem ser apenas links. Cada botão abre um painel NASH com o workflow daquela capacidade:
- **Imagem:** gerar, editar, inpaint/outpaint, upscale, remover fundo.
- **Vídeo:** texto→vídeo, imagem→vídeo, referências→vídeo, edição, extensão e interpolação.
- **Movimento:** transferência de movimento, pose, face/character consistency e troca de objeto.
- **Áudio:** transcrição, voz, limpeza, separação e trilha.
- **3D:** geração/edição quando houver runtime e modelo compatíveis.
- **Automação:** pipelines e processamento em lote.

Ações externas opcionais devem ser claramente identificadas como “Abrir serviço externo” ou “Executar via provedor”, sem parecer uma função nativa.

## Matriz de independência

| Capacidade | Engine própria/open | Adaptador externo opcional |
|---|---|---|
| Imagem | ComfyUI + modelos abertos | Higgsfield, outros provedores |
| Vídeo | Modelos abertos de vídeo quando houver GPU/VRAM adequada | Seedance e outros provedores |
| Movimento | Nós/modelos abertos compatíveis | Genjutsu quando acessível |
| Áudio | Modelos abertos de fala/áudio | Serviços de voz opcionais |
| Referências | Asset Library + pré-processamento NASH | Upload para provedores somente com consentimento |
| Workflow | NASH Workflow Engine | Execução delegada a ComfyUI/provedor |
| Memória | Banco persistente próprio | Não depende de memória do provedor |

A tabela é um alvo de arquitetura, não uma declaração de que todos os modelos já estão instalados ou executáveis.

## Plano de implementação

### Fase A — Fundação funcional
1. Consolidar o executor ComfyUI autenticado.
2. Configurar um endpoint ComfyUI HTTPS controlado pelo usuário.
3. Criar Capability Registry no backend e UI derivada dele.
4. Criar Asset Library com upload/preview/download de imagem, vídeo e áudio.
5. Fazer a Central Criar usar o mesmo contrato para todas as engines.
6. Testar com um checkpoint aberto pequeno e um workflow ComfyUI simples.

### Fase B — Independência multimodal
1. Instalar/adicionar modelos abertos de imagem adequados ao hardware.
2. Adicionar vídeo/movimento conforme VRAM e licença.
3. Criar adaptadores próprios para os formatos/workflows comuns.
4. Adicionar áudio e pré/pós-processamento.
5. Implementar fallback entre engines, sem perda de tarefa ou referência.

### Fase C — Provedores opcionais
1. Adaptadores de API para serviços que ofereçam acesso legítimo.
2. Catálogo dinâmico de modelos e recursos por conta.
3. Estimativa de custo e aprovação explícita.
4. Logs, quotas e remoção segura de credenciais.

### Fase D — Qualidade e autonomia
1. Checkpoints e retomada testados.
2. Execução em lote e filas.
3. Observabilidade, diagnóstico e testes ponta a ponta.
4. Evolução do próprio código via branch/PR e revisão.
5. Nenhuma publicação de produção sem validação e autorização.

## Restrições reais

- O iPhone é cliente de interface; não executa modelos grandes de vídeo localmente.
- Um Worker serverless não é uma GPU para inferência pesada.
- Colab gratuito é uma sessão temporária de notebook, não um servidor persistente ou endpoint público permanente.
- Modelos de vídeo abertos podem exigir GPUs com VRAM alta e armazenamento considerável.
- Serviços comerciais podem continuar cobrando mesmo quando acionados pelo ComfyUI.
- “100% funcional” só pode ser declarado após testes ponta a ponta de cada capacidade, incluindo upload, execução, recuperação e download.

## Critério de aceite

Uma capacidade só está pronta quando:
- a interface aceita todos os inputs previstos;
- backend valida e registra o job;
- engine real executa;
- progresso e erros aparecem;
- artefatos são armazenados no NASH;
- preview e download funcionam no iPhone;
- o teste automatizado e o smoke test real passam;
- a dependência e eventual custo estão transparentes.


## NASH SWARM — orquestração coletiva

O SWARM é um modo de execução do NASH Core, não um aplicativo separado. O usuário envia um pedido por texto ou voz; a entrada de voz é convertida em texto pelo navegador e segue o mesmo contrato do chat.

### Fluxo
1. Validar sessão, origem, tamanho e conteúdo do pedido.
2. Consultar o Capability Registry e selecionar apenas agentes realmente configurados.
3. Executar em paralelo os agentes disponíveis (Workers AI, OpenAI, Anthropic, Gemini e DeepSeek), cada um com o mesmo pedido e contexto de memória.
4. Reunir resultados, registrar falhas parciais e pedir ao coordenador para sintetizar uma entrega única.
5. Arquivar a conversa e retornar a lista de agentes, modelos e estados; nunca ocultar falhas ou afirmar que um agente indisponível participou.

### Regras de execução
- O SWARM usa somente provedores com credenciais configuradas; ausência de credencial não é mascarada.
- Workers AI pode atuar como agente e coordenador de síntese. Sem coordenador, o sistema apresenta as respostas individuais em vez de inventar uma síntese.
- Execução paralela tem timeout e limite de saída por agente. Operações externas, pagas ou irreversíveis exigem confirmação específica antes de serem executadas.
- O modo atual é uma primeira versão funcional de consulta/síntese multiagente. Ainda não equivale a execução autônoma de pipelines multimodais; imagem, vídeo, movimento, áudio e tarefas de código precisam ser conectados ao Workflow Engine por contratos próprios e testes end-to-end.
- Estados devem indicar agentes concluídos, falhos e indisponíveis; um resultado parcial nunca é rotulado como conclusão total.

### Critérios de aceite
- Um pedido chega pelo campo único do chat e pode ser ditado por voz.
- Mais de um agente configurado executa em paralelo.
- A resposta informa os participantes reais e falhas parciais.
- A síntese não inventa consenso nem execução de ferramentas.
- Testes cobrem autenticação, execução paralela, falha de provedor, ausência de provedores e arquivamento.
