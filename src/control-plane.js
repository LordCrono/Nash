const REPOSITORY = "LordCrono/Nash";
const WORKFLOW = "nash-preview.yml";
/* NASHVERSE Fase 5 (hub, auditoria §8.1): o dispatch de Preview aponta
 * para a linha de consolidação — a branch antiga (feat/nash-chatgpt-mcp)
 * não é mais a linha de desenvolvimento. */
const REF = "fix/comfyui-first-png-lcm-fast-path-v1";
const API_VERSION = "2022-11-28";

export async function dispatchPreviewDeployment(env) {
  const token = env.GITHUB_ACTIONS_TOKEN;
  if (typeof token !== "string" || token.length < 20) {
    return { error: "O controle remoto ainda não foi configurado no Preview.", status: 503 };
  }
  try {
    const response = await fetch(
      "https://api.github.com/repos/" + REPOSITORY + "/actions/workflows/" + WORKFLOW + "/dispatches",
      {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          accept: "application/vnd.github+json",
          "content-type": "application/json",
          "x-github-api-version": API_VERSION,
        },
        body: JSON.stringify({ ref: REF }),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (response.status !== 204) {
      console.error("NASH control-plane dispatch failed:", response.status);
      return {
        error: response.status === 401 || response.status === 403
          ? "O GitHub recusou a permissão do controle remoto. Verifique o token Actions: write."
          : response.status === 404
            ? "O workflow de Preview não foi encontrado ou não está habilitado na branch de desenvolvimento."
            : "O GitHub não aceitou a solicitação de Preview. Verifique o workflow e tente novamente.",
        status: response.status === 429 ? 429 : 502,
      };
    }
    return {
      accepted: true,
      action: "preview_deploy",
      workflow: WORKFLOW,
      branch: REF,
      productionTouched: false,
      auditLocation: "GitHub Actions workflow run",
    };
  } catch (error) {
    console.error("NASH control-plane request failed:", error);
    return { error: "Não foi possível contatar o GitHub para solicitar o Preview.", status: 502 };
  }
}
