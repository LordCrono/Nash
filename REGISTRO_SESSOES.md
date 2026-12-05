NASH — Registro de Sessões

Este documento mantém o histórico cronológico do desenvolvimento do NASH.

Seu objetivo é preservar o conhecimento adquirido e permitir a continuidade do projeto.

Sessão 001 — Fundação do projeto

Data: 03/11/2026

Ambiente: iPhone 11 e GitHub pelo navegador.

Objetivos

* Estabelecer a filosofia do NASH.
* Criar a base de documentação.
* Iniciar o desenvolvimento utilizando recursos mínimos.

Atividades realizadas

* Criação do repositório privado NASH no GitHub.
* Criação dos primeiros documentos do projeto.
* Definição da estratégia de desenvolvimento pelo navegador.
* Estabelecimento do princípio de engenharia de recursos mínimos.
* Definição da continuidade operacional como princípio do projeto.
* Planejamento da arquitetura modular.
* Organização inicial do roadmap.

Decisões importantes

* Priorizar ferramentas gratuitas ou de baixo custo.
* Desenvolver considerando limitações de hardware.
* Manter o controle humano sobre operações sensíveis.
* Evitar dependência de uma única plataforma ou modelo de IA.
* Documentar decisões e progresso.
* Utilizar português brasileiro nos novos documentos.

Problemas identificados

* Limitações da interface móvel do GitHub.
* Dificuldade para corrigir o nome de um arquivo com pontuação extra no final.

Situação ao final da sessão

O repositório e a documentação inicial estão em construção.

A implementação do sistema ainda não começou.

Próxima sessão

* Conferir todos os documentos.
* Verificar os nomes dos arquivos.
* Avaliar os recursos técnicos disponíveis.
* Preparar o ambiente de desenvolvimento.

Sessão 002 — Roteador híbrido 0.1 e implantação no GitHub

Data: 05/12/2026

Ambiente: Muse (assistente) via GitHub, repositório LordCrono/Nash.

Objetivos

* Implementar o roteador híbrido do NASH 0.1 com o máximo de IAs gratuitas.
* Garantir redundância local para o Nash não parar por depender de um só provedor.
* Implantar o roteador no GitHub e corrigir a documentação do 0.1.

Atividades realizadas

* Roteador híbrido v1: 5 provedores (Ollama local, Gemini, Groq, OpenRouter e Colab opcional), com fallback e contagem de uso.
* Roteador híbrido v2: ampliado para 10 provedores (Mistral, Cloudflare, NVIDIA, Cohere e SambaNova) e roteamento por força da tarefa.
* Roteador híbrido v3: 16 provedores, cadeia local primeiro (Ollama, LM Studio, Jan, llama.cpp, GPT4All e WebLLM) + nuvem gratuita + Colab/Kaggle sob demanda.
* Verificação com `node --check` e testes funcionais com fetch simulado (classificação, fallback após 429 e falha total voltando ao modo local).
* Branch `nash-hybrid-v3` criada a partir da main; PR #230 aberta e fundida na main (commit `d3476f1830b5128b683114d0cf530605ea633562`).
* Verificação de que `nash-router.js`, `App.js` e `index.html` estão na main.
* Início da correção da documentação: `ARQUITETURA.md` sem o ponto extra, preenchimento do `ROADMAP.md` e atualização deste registro e de `PROXIMOS_PASSOS.md`.

Decisões importantes

* Usar o máximo de IAs gratuitas existentes, sem depender de uma só.
* Redundância local máxima: vários runtimes locais, para nunca parar por causa de uma dependência.
* Nenhuma chave de API no código ou no repositório; chaves só no navegador, em `localStorage`.
* Colab e Kaggle desativados por padrão.

Problemas identificados

* GitHub Pages ainda não ativado para o repositório: o endereço retorna 404.
* Nomes dos modelos gratuitos mudam com frequência e precisam ser confirmados no painel de cada provedor.
* Hardware do computador principal ainda não avaliado.

Soluções encontradas

* Fallback automático entre provedores locais e de nuvem, com pausa de 10 minutos após 429.
* Modo local como último fallback, sem travar a interface.

Situação ao final da sessão

O roteador híbrido v3 está fundido na main. O teste funcional de ponta a ponta ainda depende da ativação do GitHub Pages e de um runtime local (Ollama) ou de uma chave gratuita de nuvem.

Próxima sessão

* Ativar o GitHub Pages e testar a interface publicada.
* Instalar o Ollama e testar com um modelo local.
* Criar as chaves gratuitas de nuvem e testar o fallback.
* Concluir a correção da documentação (PR da branch `nash-docs-0.1`).

⸻

Modelo para novas sessões

Sessão [número]

Data:

Ambiente:

Objetivos

Atividades realizadas

Decisões importantes

Problemas identificados

Soluções encontradas

Situação ao final da sessão

Próxima sessão

⸻

Regra: registrar apenas atividades efetivamente realizadas. Ideias e funcionalidades planejadas não devem ser registradas como implementadas.
