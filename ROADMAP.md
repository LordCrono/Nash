# NASH — Roadmap 0.1

## Feito (05/12/2026)

- Interface 0.1: `index.html`, `style.css` e `App.js` (chat com resposta em modo local).
- Roteador híbrido v3: local primeiro (Ollama, LM Studio, Jan, llama.cpp, GPT4All, WebLLM) + nuvem gratuita (Gemini, Groq, OpenRouter, Mistral, Cloudflare, NVIDIA, Cohere, SambaNova) + Colab/Kaggle sob demanda — 16 provedores, com fallback automático e contagem de uso.
- PR #230 fundida na main (branch `nash-hybrid-v3`, commit `b27b26969d85b6a87865ba327f895767e2caa2d3`).

## Falta para o 0.1 funcionar de ponta a ponta

- Ativar o GitHub Pages em Settings > Pages (em 05/12/2026 o endereço retorna 404: não há site publicado).
- Testar a interface no Pages com o Ollama local rodando.
- Criar as chaves gratuitas de nuvem e testar o fallback entre provedores.
- Corrigir o nome `ARQUITETURA.md.` (ponto extra no final) — correção nesta branch, aguardando revisão.

## Depois do 0.1

- NASH MEMORY: memória persistente.
- NASH AGENT: planejamento e execução de tarefas.
- NASH GUARD: permissões, auditoria e recuperação.
- NASH LAB, HOME, STUDIO e RESOURCE MANAGER, conforme a arquitetura planejada.
