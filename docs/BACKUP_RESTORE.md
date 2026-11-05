# Backup e restauração do NASH

## O que está incluído

O endpoint autenticado `/api/backup` exporta um arquivo JSON versionado (`nash-backup`, versão 1) com registros persistentes do Durable Object:

- Memória principal e diário de estudo.
- Conversas arquivadas e chats sincronizados.
- Fila de tarefas, agendamentos e notificações.
- Histórico de execuções de ferramentas e estado de autonomia.

O backup usa SHA-256 para detectar alterações acidentais ou corrupção. Ele não é uma assinatura criptográfica: a autenticação da sessão e a confirmação explícita continuam necessárias.

## O que não está incluído

- Arquivos binários armazenados no bucket R2 (biblioteca de arquivos).
- Tokens OAuth e credenciais de provedores.
- Variáveis de ambiente, secrets, bindings ou configuração de infraestrutura.
- Arquivos do repositório GitHub.

## Exportar

Na seção **Memória do NASH**, use **Exportar backup**. O navegador baixa um arquivo `nash-backup-AAAA-MM-DD.json`. Guarde-o em local privado e seguro.

## Restaurar

1. Abra a seção **Memória do NASH**.
2. Selecione **Restaurar backup** e escolha um arquivo JSON do NASH.
3. Leia o aviso e confirme apenas se deseja substituir os dados persistentes atuais.
4. O servidor valida versão, chaves permitidas, tamanho, credenciais suspeitas, estrutura de registros e checksum antes de iniciar a transação.

A restauração substitui os registros incluídos no backup dentro de uma transação do Durable Object. Tarefas em andamento/pendentes são marcadas como canceladas, agendamentos ficam pausados e a autonomia em segundo plano fica desativada. Isso evita que um estado restaurado dispare ações automaticamente.

Se o arquivo falhar em qualquer validação anterior à transação, os dados atuais permanecem intactos.

## Limites

- Tamanho máximo: 1,5 MB.
- Máximo de 1.000 registros.
- Sessão autenticada obrigatória.
- POST de restauração exige mesma origem e rate limiter configurado.
- O bucket R2 precisa de um procedimento de exportação separado antes que a biblioteca de arquivos possa ser considerada protegida por backup.

## Critério de validação

A capacidade `compute.08` só deve ser considerada operacional no ambiente publicado depois de validar no Preview:
- exportação autenticada e download de arquivo;
- restauração de um arquivo íntegro;
- rejeição de checksum alterado e estrutura inválida;
- confirmação de que dados anteriores permanecem intactos quando a validação falha;
- confirmação de que tarefas/agendamentos não são reativados.

Os testes automatizados não substituem a verificação do arquivo baixado e restaurado em um navegador/dispositivo real.
