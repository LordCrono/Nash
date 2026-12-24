// Runner de heartbeat: uma execução, sem loop e sem agendamento interno.
//
// Quem agenda (GitHub Actions 2×/dia e/ou cron do Worker — desenho em
// docs/INTEGRACAO-BACKEND.md, PENDENTE DE ATIVAÇÃO) chama runHeartbeat
// uma vez por disparo.
//
// O sink persistente é OBRIGATÓRIO e injetado (interface { append(record) }):
// registro importante não pode viver só em memória. Sem sink → erro,
// antes de qualquer escrita. Sucesso e falha de rede são registrados
// no sink; falha de rede não lança — retorna { ok: false, error }.
// Se o próprio sink falhar, o erro propaga (falhar alto é melhor do
// que fingir que registrou).

export async function runHeartbeat({ backend, sink, source = 'nash' } = {}) {
  if (!backend || typeof backend.heartbeat !== 'function') {
    throw new Error('runHeartbeat exige um backend com heartbeat().');
  }
  if (!sink || typeof sink.append !== 'function') {
    throw new Error(
      'runHeartbeat exige um sink persistente injetado ({ append(record) }): ' +
        'registro de heartbeat não pode viver só em memória.',
    );
  }

  let row;
  try {
    row = await backend.heartbeat(source);
  } catch (err) {
    // A mensagem do backend já é sanitizada (método/tabela/status);
    // mesmo assim, só a mensagem entra no registro, nunca o objeto cru.
    const message =
      err && typeof err.message === 'string' && err.message
        ? err.message
        : 'erro desconhecido no heartbeat';
    const record = {
      ok: false,
      at: new Date().toISOString(),
      source,
      error: message,
    };
    await sink.append(record);
    return { ok: false, error: message };
  }

  const record = {
    ok: true,
    at:
      row && typeof row.created_at === 'string' && row.created_at
        ? row.created_at
        : new Date().toISOString(),
    id: row && row.id !== undefined ? row.id : null,
    source,
  };
  await sink.append(record);
  return { ok: true, at: record.at, id: record.id };
}
