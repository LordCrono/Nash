# NASH Work Ledger — prevenção de retrabalho

## Objetivo

Impedir que o agente repita auditorias, revisões ou operações já concluídas e verificadas. O registro é persistido no Durable Object `NASH_MEMORY` pela rota interna `/work-ledger`.

## Regras

1. Cada operação recebe uma impressão digital determinística baseada no ID da ferramenta e nos parâmetros normalizados.
2. A mesma operação concluída não é executada novamente dentro da mesma mensagem.
3. Entre mensagens, o agente só pode pular uma operação quando existe registro `verified`, evidência rastreável e o identificador da revisão atual é exatamente igual ao da conclusão anterior.
4. Se a revisão mudou, a evidência é antiga, está incompleta ou não há identificador de revisão confiável, o trabalho volta para execução/revalidação.
5. Apenas resultados com `status: completed` e um objeto `verification` válido podem gerar um registro persistente. O modelo não pode transformar texto livre em evidência.
6. Registros são limitados a 300 itens, rejeitam possíveis credenciais e são incluídos no backup/restore da memória.

## Contrato de evidência

Um resultado que realmente tenha executado testes/validações pode fornecer:

```json
{
  "verification": {
    "verified": true,
    "references": [
      { "type": "test", "reference": "run-or-url", "verified": true },
      { "type": "commit", "reference": "sha", "verified": true }
    ]
  }
}
```

A referência precisa apontar para evidência concreta gerada pelo executor. Não usar este contrato para converter uma opinião do modelo ou um relatório textual em conclusão verificada.

## Revisão e invalidação

O NASH usa `NASH_WORK_REVISION` quando configurado; caso contrário, usa `CF_VERSION_METADATA.id`. Sem um identificador não vazio, o sistema não reutiliza registros persistentes. Uma nova revisão de deployment força revalidação. Para verificações ligadas a um commit de código, os executores devem preferir fornecer uma revisão de código/artefato explícita quando disponível.

## Limite atual

O mecanismo de ledger, persistência, leitura e bloqueio de duplicatas está implementado. A cobertura automática só cresce quando cada executor emite `verification` com referências reais; ferramentas que ainda não emitem evidência não serão marcadas como prontas. A suíte automatizada precisa rodar no GitHub Actions/ambiente Node antes de aprovar a integração.
