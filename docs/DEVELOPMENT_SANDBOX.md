# Sandbox de execução do NASH

## Estado atual

O NASH possui um adaptador de execução para **Cloudflare Dynamic Workers** em `src/sandbox.js`, integrado ao despacho central como `code.sandbox`.

A execução fica bloqueada por padrão. Ela só aparece como `configured_unverified` quando o ambiente fornece um binding `LOADER.load()`. Isso evita executar código arbitrário no Worker principal ou simular isolamento com `eval`/ `Function` no processo da aplicação.

## Proteções implementadas no adaptador

- Cada execução cria um Dynamic Worker separado por meio do binding `LOADER`.
- `globalOutbound: null` bloqueia chamadas de rede de saída do código executado.
- Nenhuma variável de ambiente, chave, binding de memória, R2 ou serviço do NASH é passada ao Worker dinâmico.
- Limite de CPU: 50 ms por execução.
- Timeout de espera: 5 segundos.
- Código de entrada: até 5.000 caracteres.
- Saída JSON: até 12 KB.
- Logs: até 50 linhas, limitadas a 500 caracteres cada.
- Não há persistência automática de arquivos nem acesso ao sistema de arquivos.

O timeout de espera limita quanto tempo o NASH aguarda o resultado; o limite de CPU do Dynamic Worker é a proteção contra código que consome processamento continuamente.

## Dependência externa

A documentação atual da Cloudflare informa que Sandboxes/Dynamic Workers exigem o plano **Workers Paid**. Portanto, a integração foi preparada sem ativar um binding inexistente e sem alterar a configuração atual do Preview.

Documentação oficial:
- https://developers.cloudflare.com/sandbox/
- https://developers.cloudflare.com/sandbox/get-started/build-an-ai-code-interpreter/

## Ativação quando houver plano compatível

1. Confirmar que a conta Cloudflare está em um plano que oferece Dynamic Workers.
2. No arquivo `wrangler.jsonc`, adicionar no nível raiz:

```jsonc
"worker_loaders": [
  { "binding": "LOADER" }
],
```

3. Adicionar o mesmo binding à configuração de `previews`, se o ambiente de Preview também oferecer suporte.
4. Gerar novamente os tipos/configuração com Wrangler e publicar primeiro em Preview.
5. Confirmar que `GET /api/tools` mostra `code.sandbox` como `configured_unverified`.
6. Executar testes controlados: cálculo simples, tentativa de `fetch()`, loop intensivo, espera longa, saída excessiva e tentativa de acessar dados do Worker principal.
7. Só depois desses testes marcar a capacidade como validada em runtime.

**Não adicionar tokens, segredos ou bindings de aplicação ao Worker dinâmico.** Se no futuro o código precisar de uma operação externa, o NASH deverá expor uma função estreita e validada no Worker principal, em vez de entregar credenciais ou rede irrestrita.

## Critério para concluir a capacidade

A capacidade `development.11` só poderá ser marcada como concluída após:
- binding real conectado em Preview;
- execução real confirmada no Dynamic Worker;
- tentativa de rede bloqueada;
- ausência de acesso aos segredos e bindings do NASH demonstrada;
- limites de CPU, timeout e tamanho de saída verificados;
- CI e smoke test do Preview aprovados.

Até lá, o catálogo mantém o estado **parcial**.
