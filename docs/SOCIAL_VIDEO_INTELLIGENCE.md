# Inteligência Visual e Análise Multiplataforma de Vídeos

Status: proposta técnica / critérios de aceitação. Esta documentação não declara a capacidade implementada.

## Objetivo

Permitir que o NASH analise referências audiovisuais públicas ou fornecidas pelo usuário em YouTube, Instagram, TikTok e outras plataformas compatíveis; extraia padrões técnicos e narrativos; compare criadores; e converta as descobertas em planos de produção executáveis pelas ferramentas conectadas ao NASH.

O caso inicial de estudo é:
- @spikeandred
- @abrahubstudio

A análise deve aprender princípios e técnicas gerais, não reproduzir identidade, personagens, logotipos, obras ou a assinatura criativa exata de terceiros. O resultado deve orientar criações originais do usuário.

## Entradas suportadas

1. URL pública de vídeo, Reel, Short ou publicação.
2. URL pública de perfil/canal, para descobrir amostras públicas disponíveis.
3. Arquivo de vídeo ou áudio enviado pelo usuário.
4. Imagens-chave e capturas de tela fornecidas pelo usuário.
5. Transcrição, legenda ou descrição colada pelo usuário.
6. Fontes públicas indexadas por pesquisa web e APIs oficiais/autorizadas.

A análise de perfil deve priorizar uma amostra limitada e representativa (por exemplo, 5 a 10 publicações recentes e/ou de maior relevância), evitando baixar ou processar o perfil inteiro sem necessidade.

## Pipeline de análise

1. **Resolver a fonte:** identificar plataforma, URL canônica, disponibilidade, metadados públicos e método permitido de acesso.
2. **Obter conteúdo:** usar APIs oficiais/autorizadas, metadados públicos, legendas/transcrições disponíveis ou arquivos fornecidos pelo usuário. Se o vídeo não puder ser obtido legalmente/tecnicamente, pedir URL alternativa, arquivo ou frames; nunca alegar que assistiu ao vídeo.
3. **Extrair sinais:** transcrição, duração, proporção, cortes, cenas, movimento de câmera, composição, iluminação, paleta, textura, efeitos, legendas, trilha/ambiente e estrutura narrativa. Processamento de áudio/vídeo deve usar ferramentas disponíveis e registrar quais sinais foram realmente observados.
4. **Analisar atenção:** gancho inicial, progressão, mudanças visuais, ritmo, clareza, payoff e CTA. Não inferir retenção real ou desempenho privado sem analytics verificáveis.
5. **Comparar referências:** identificar convergências e diferenças entre os perfis, separando observações verificadas de hipóteses.
6. **Gerar receita:** entregar roteiro, storyboard, lista de planos, prompts por cena, referências visuais, instruções de câmera, edição, áudio, duração e formato de exportação.
7. **Mapear ferramentas:** recomendar o backend mais adequado por etapa (FLUX/ComfyUI para imagens; Seedance 2.5 ou Seedance 2 Fast quando disponíveis para vídeo com referências; Higgsfield Genjutsu Motion Control quando disponível para transferência de movimento; editor/áudio conectado para finalização).
8. **Aprender com feedback:** registrar resultados, correções do usuário, configurações e métricas que o usuário fornecer; não tratar estimativas como fatos.

## Modos de operação e eficiência

### Modo rápido
- Uma URL ou amostra curta.
- Análise de gancho, estética, ritmo e estrutura.
- Entrega de uma receita de produção enxuta.
- Evitar transcrição completa ou análise quadro a quadro quando não agregarem valor.

### Modo comparativo
- Dois ou mais perfis/vídeos.
- Matriz de padrões comuns, diferenças e oportunidades.
- Uma direção criativa original que combine princípios úteis sem copiar um criador.

### Modo profundo
- Amostra maior, transcrição, segmentação por cenas e análise audiovisual detalhada.
- Executar somente quando o usuário solicitar ou quando a tarefa justificar o custo/tempo.

## Estrutura mínima do relatório

- Fonte, plataforma, URL e data da consulta.
- Escopo analisado: número de vídeos, duração e partes efetivamente acessadas.
- Evidências observadas versus inferências.
- Gancho e estrutura narrativa.
- Linguagem de câmera, composição e movimento.
- Luz, cor, textura e direção de arte.
- Montagem, ritmo, transições, texto e áudio.
- Elementos que parecem contribuir para atenção (hipóteses, não causalidade comprovada).
- Receita original de produção.
- Ferramentas recomendadas, dependências, tempo estimado e custo estimado quando conhecido.
- Limitações de acesso e confiança da análise.

## Requisitos técnicos

- Criar adaptadores por plataforma, começando por YouTube e URLs públicas compatíveis do Instagram.
- Preferir APIs oficiais, OAuth autorizado, oEmbed/metadados públicos e arquivos fornecidos pelo usuário.
- Não contornar login, paywall, CAPTCHA, controles anti-bot, DRM, limites de API ou restrições de acesso.
- Não armazenar credenciais de redes sociais no cliente; usar secrets server-side e escopos mínimos.
- Respeitar direitos autorais, termos de plataforma, privacidade e direitos de imagem/voz.
- Não clonar voz, rosto, identidade ou personagem de terceiros sem autorização apropriada.
- Guardar apenas metadados e derivados necessários; oferecer retenção configurável e exclusão.
- Não fazer publicação automática em redes sociais sem uma autorização específica para a publicação.
- Antes de qualquer geração paga, mostrar provedor, modelo, estimativa de custo e pedir confirmação específica.

## Critérios de aceitação

1. O usuário consegue enviar uma URL pública ou arquivo e ver claramente se a fonte foi acessada.
2. O sistema nunca inventa que analisou mídia que não conseguiu abrir.
3. O relatório distingue evidência, inferência e informação indisponível.
4. O modo rápido gera uma análise útil sem exigir processamento integral do perfil.
5. O modo comparativo apresenta padrões comuns e diferenças entre @spikeandred e @abrahubstudio, com fontes e exemplos verificáveis.
6. O NASH converte a análise em storyboard e prompts utilizáveis pelos backends conectados.
7. O sistema informa quando Seedance, Higgsfield, ComfyUI ou outros backends estão apenas catalogados, sem conexão operacional.
8. O usuário consegue corrigir a análise e salvar o aprendizado no banco de memória do NASH.
9. Testes cobrem URLs inválidas, fonte inacessível, mídia sem legenda, falhas de API, limites de taxa e conteúdo muito longo.
10. Nenhuma geração paga ou publicação é disparada sem autorização específica.

## Plano incremental

- Fase A: relatório estruturado e análise de vídeos fornecidos pelo usuário.
- Fase B: ingestão por URL do YouTube com metadados e transcrição quando disponíveis.
- Fase C: adaptador Instagram para conteúdo público e autorizado, respeitando limites oficiais.
- Fase D: extração de cenas/frames e análise audiovisual com modelos multimodais conectados.
- Fase E: geração de storyboard/prompts e integração com ComfyUI, Seedance e Higgsfield conforme APIs e credenciais válidas.
- Fase F: memória de padrões, feedback e melhoria mensurável das receitas.

## Estudo inicial

### @spikeandred
Uma submissão pública intitulada **RIO** descreve uma abordagem documental inspirada em filme 16 mm, com intenção de produzir uma sensação crua, íntima e realista. Isso é uma pista textual da direção visual, não substitui a análise dos frames e do vídeo completo.

### @abrahubstudio
O site público da ABRAhub apresenta um método centrado em análise de vídeos, atenção, narrativa, estética e produção de mídia com IA. O catálogo público menciona filmes, campanhas, UGC, vídeos para redes, personagens e trailers. Isso orienta a investigação de formatos e pipeline, mas não prova como cada vídeo específico foi produzido.

### Perguntas para a análise real
- Quais formatos e temas aparecem com maior frequência?
- Como os vídeos abrem nos primeiros 1–3 segundos?
- Quais padrões de plano, lente aparente, movimento e iluminação são recorrentes?
- Como a narrativa progride e termina?
- Quais cenas são geradas, filmadas ou compostas? Marcar como hipótese quando não houver crédito ou evidência.
- Quais técnicas podem ser reproduzidas com ferramentas que o NASH realmente tem conectadas hoje?
- Qual é a versão mais econômica e rápida de uma receita original com qualidade comparável?

## Não objetivos

- Não prometer acesso universal a todas as redes ou a conteúdo privado.
- Não copiar vídeos integralmente nem reproduzir prompts privados ou materiais não publicados.
- Não inferir analytics internos, prompts ou ferramentas secretas sem evidência.
- Não apresentar um modelo listado no catálogo como integrado até passar por teste real.
