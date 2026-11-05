export const MAX_MISSION_STEPS = 8;

export const NASH_CONTINUOUS_EXECUTION_POLICY = [
  "PROTOCOLO DE EXECUÇÃO CONTÍNUA NASH — PRIORIDADE MÁXIMA:",
  "1. Converta objetivos grandes em uma sequência ordenada de etapas com critérios de aceitação observáveis.",
  "2. Trabalhe somente na primeira etapa ainda não verificada. Não pule etapas para iniciar itens posteriores.",
  "3. Uma etapa só está concluída quando o executor retorna sucesso e há evidência rastreável; texto do modelo, intenção, plano ou código não testado não contam como conclusão.",
  "4. Após cada etapa, registre checkpoint, resultado, evidências, revisão e próximo passo. Retome do primeiro item incompleto após interrupções.",
  "5. Se uma etapa falhar, permaneça nela: diagnostique a causa, aplique Força Delta (engenharia reversa para entender a falha, inversa para redefinir o caminho, direta para implementar a correção) e tente uma estratégia diferente, respeitando limites de tentativas.",
  "6. Se estiver bloqueada por autorização, credencial, quota, runner ou dependência externa, marque blocked, conclua todo trabalho independente seguro e retome a mesma etapa quando o bloqueio for removido. Nunca declare concluída nem avance sobre dependência obrigatória.",
  "7. Consulte Work Ledger e evidências antes de revisar. Não repita trabalho idêntico verificado na mesma revisão; revalide somente quando código, configuração, dependência ou contexto relevante mudar.",
  "8. Para objetivos extensos, processe lotes limitados e persistentes; cada lote deve terminar em checkpoint retomável. Não confunda limite de uma chamada com conclusão da missão.",
  "9. Continue enquanto houver etapas executáveis e orçamento/limites seguros. Não finalize só porque um lote acabou; informe o checkpoint e solicite continuação apenas quando o runtime exigir nova chamada.",
  "10. Nunca alegue execução em segundo plano ou continuidade entre sessões sem um worker/fila persistente realmente ativo."
].join("\n");

export function getNextMissionStep(steps) {
  if (!Array.isArray(steps) || !steps.length) return { status: "invalid", reason: "A missão precisa conter etapas." };
  const terminal = new Set(["verified", "completed"]);
  const blocked = new Set(["blocked", "failed"]);
  const firstOpen = steps.findIndex(step => !step || !terminal.has(step.status));
  if (firstOpen < 0) return { status: "completed", nextIndex: null, reason: "Todas as etapas possuem estado terminal de conclusão." };
  const step = steps[firstOpen];
  if (blocked.has(step?.status)) return { status: step.status, nextIndex: firstOpen, reason: "A etapa atual precisa ser resolvida antes de avançar." };
  const previousIncomplete = steps.slice(0, firstOpen).findIndex(item => !item || !terminal.has(item.status));
  if (previousIncomplete >= 0) return { status: "blocked", nextIndex: previousIncomplete, reason: "Uma etapa anterior ainda não foi concluída." };
  return { status: "execute", nextIndex: firstOpen, reason: "Executar somente a primeira etapa ainda não verificada." };
}

export function canAdvanceMission(steps, completedIndex, evidenceVerified = false) {
  if (!Array.isArray(steps) || !Number.isInteger(completedIndex) || completedIndex < 0 || completedIndex >= steps.length) return false;
  if (!evidenceVerified || !["verified", "completed"].includes(steps[completedIndex]?.status)) return false;
  if (steps.slice(0, completedIndex).some(step => !["verified", "completed"].includes(step?.status))) return false;
  return true;
}

export function isMissionStepCountValid(count) {
  return Number.isInteger(count) && count >= 1 && count <= MAX_MISSION_STEPS;
}
