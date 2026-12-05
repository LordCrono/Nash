NASH — Arquitetura do Sistema

1. Objetivo

Definir a organização técnica do NASH, estabelecendo uma arquitetura modular, econômica, segura, escalável e independente de fornecedores específicos.

Este documento descreve a arquitetura planejada. Os componentes não devem ser considerados implementados até que sejam desenvolvidos e testados.

2. Princípios arquiteturais

* Modularidade: cada componente deverá possuir responsabilidades bem definidas.
* Baixo consumo: priorizar eficiência de memória, processamento, armazenamento e internet.
* Portabilidade: permitir utilização em computadores, celulares e navegadores.
* Independência: evitar dependência permanente de um único fornecedor de IA ou hospedagem.
* Segurança: controlar permissões, proteger credenciais e registrar operações importantes.
* Escalabilidade: permitir expansão sem reconstruir todo o sistema.
* Continuidade: manter documentação, histórico e possibilidade de recuperação.

3. Estrutura modular

NASH CORE

Núcleo responsável pela coordenação dos módulos, processamento das solicitações e comunicação com os modelos de inteligência artificial.

NASH MEMORY

Sistema de memória responsável por armazenar, organizar, consultar, atualizar e excluir informações autorizadas pelo usuário.

NASH LAB

Ambiente de pesquisa, experimentação, avaliação e desenvolvimento de melhorias.

NASH HOME

Interface de interação cotidiana, conversação, entretenimento e experiências pessoais.

NASH STUDIO

Ambiente voltado à criatividade, produção musical, desenvolvimento visual, audiovisual e projetos artísticos.

NASH AGENT

Sistema de planejamento e execução de tarefas, integrações e automações autorizadas.

NASH GUARD

Camada de segurança, permissões, registros, auditoria, cópias de segurança e recuperação.

NASH RESOURCE MANAGER

Gerenciador de recursos responsável por otimizar custos, consumo computacional, memória, armazenamento e utilização de serviços externos.

4. Camadas técnicas

A arquitetura deverá ser organizada em camadas independentes:

1. Interface: comunicação com o usuário por navegador e dispositivos móveis.
2. Aplicação: coordenação das funcionalidades e dos módulos.
3. Inteligência: integração com modelos de IA intercambiáveis.
4. Dados: armazenamento de memórias, configurações e registros.
5. Infraestrutura: hospedagem, processamento, comunicação e serviços externos.
6. Segurança: controle de acesso e autorização de operações.

5. Integração com modelos de IA

O NASH não deverá depender de um único modelo.

A arquitetura deverá permitir conectar diferentes modelos, priorizando alternativas gratuitas, acessíveis e adequadas à tarefa.

A escolha deverá considerar qualidade, latência, custo, privacidade, disponibilidade e consumo de recursos.

6. Estratégia de armazenamento

Os dados deverão ser organizados conforme sua finalidade:

* Memórias pessoais autorizadas.
* Histórico de conversas.
* Configurações do sistema.
* Documentação técnica.
* Registros de execução.
* Histórico de decisões e melhorias.

Deverão existir mecanismos de exportação, cópia de segurança, recuperação e exclusão de dados.

7. Engenharia de recursos mínimos

O desenvolvimento deverá considerar equipamentos com capacidade inferior à disponível.

Os testes deverão contemplar:

* Pouca memória RAM.
* Processadores limitados.
* Armazenamento reduzido.
* Internet lenta ou instável.
* Interrupções de conexão.
* Limitações de bateria em dispositivos móveis.

Sempre que possível, tarefas pesadas poderão ser executadas em infraestrutura remota, sem exigir processamento local elevado.

8. Autonomia e permissões

O sistema poderá pesquisar, planejar, analisar, experimentar e propor melhorias.

Operações sensíveis, alterações em produção, modificações de segurança, movimentações financeiras e ações irreversíveis deverão depender de autorização humana explícita.

O sistema deverá possuir mecanismos de interrupção e recuperação.

9. Independência tecnológica

Linguagens, bancos de dados, modelos de IA, provedores de hospedagem e ferramentas deverão ser escolhidos considerando compatibilidade, custo, desempenho e possibilidade de substituição.

Nenhuma tecnologia deverá ser adotada apenas por popularidade.

10. Evolução da arquitetura

A arquitetura deverá evoluir progressivamente:

* Fase inicial: interface e conversação.
* Fase seguinte: memória persistente.
* Expansão: planejamento e execução de tarefas.
* Integrações: ferramentas e automações.
* Evolução: pesquisa, avaliação e melhorias controladas.
* Expansão futura: voz, identidade visual e recursos criativos.

Cada fase deverá ser testada e documentada antes da expansão.

⸻

Status: Arquitetura planejada.
Implementação: Pendente de desenvolvimento e validação.

Este documento poderá ser atualizado conforme decisões técnicas forem tomadas e justificadas.

---

Atualização — 05/12/2026

Arquivo renomeado de `ARQUITETURA.md.` (com ponto extra no final) para `ARQUITETURA.md`, sem alterar nenhuma decisão ou conteúdo. O arquivo antigo com o ponto extra foi removido na mesma branch.

Implementação do 0.1: a seção 5 (integração com modelos de IA) está implementada para o 0.1 pelo roteador híbrido v3 (`nash-router.js`, fundido na main pela PR #230): local primeiro (Ollama, LM Studio, Jan, llama.cpp, GPT4All, WebLLM) e nuvem gratuita (Gemini, Groq, OpenRouter, Mistral, Cloudflare, NVIDIA, Cohere, SambaNova), com Colab/Kaggle sob demanda. Os demais módulos da seção 3 continuam planejados, não implementados.
