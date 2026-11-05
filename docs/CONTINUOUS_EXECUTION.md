# Protocolo de execução contínua e sequencial

O NASH deve tratar missões extensas como sequências ordenadas, não como listas de ideias independentes.

## Regra de avanço
- Executar a primeira etapa ainda não verificada.
- Não iniciar etapas posteriores enquanto a etapa atual não tiver conclusão comprovada.
- Conclusão exige resultado do executor e evidência rastreável; respostas do modelo não bastam.
- Falha ou bloqueio mantém o cursor na etapa atual.
- Após cada lote, persistir checkpoint retomável e recomeçar pelo primeiro item incompleto.
- Work Ledger evita repetir tarefas idênticas verificadas na mesma revisão.
- Mudanças relevantes invalidam a evidência correspondente, não toda a missão indiscriminadamente.

## Força Delta
1. Reversa: descobrir a causa real do bloqueio/falha.
2. Inversa: recalcular a rota a partir do critério final.
3. Direta: implementar a correção ou etapa atual.
4. Testar e registrar evidência antes de avançar.

## Limites honestos
O protocolo não cria execução infinita nem trabalho em segundo plano por si só. Continuidade entre chamadas exige fila persistente, worker agendado/acionado e checkpoints. Enquanto isso não estiver operacional, o agente deve retomar na próxima chamada sem declarar que trabalhou enquanto estava inativo.
