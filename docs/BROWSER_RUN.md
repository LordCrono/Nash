# Browser Run — leitura visual controlada

O NASH possui um adaptador inicial de leitura de páginas renderizadas pelo Cloudflare Browser Run.

## O que esta etapa faz

- Abre páginas HTTPS em um navegador headless do Cloudflare.
- Extrai Markdown da página renderizada.
- Limita o resultado a 16 KB.
- Aceita somente hosts exatos configurados em `NASH_BROWSER_ALLOWED_HOSTS`.
- Exige confirmação explícita em cada execução.
- Registra o tempo de navegador informado pelo provedor quando disponível.

## O que ainda não faz

- Não clica em botões, não preenche formulários, não envia dados e não faz login.
- Não controla o navegador do iPhone/Android ou do computador do usuário.
- Não contorna CAPTCHA, paywall, autenticação ou proteção anti-bot.
- Não deve ser tratado como automação completa de sites.

## Ativação no Cloudflare

O binding `BROWSER` é declarado no `wrangler.jsonc`. Para liberar domínios, configure a variável `NASH_BROWSER_ALLOWED_HOSTS` com hosts exatos separados por vírgula, por exemplo:

`docs.cloudflare.com,developers.cloudflare.com,github.com`

Não use curingas. O executor bloqueia HTTP, credenciais na URL, endereços IP, hosts locais e portas alternativas.

## Custo e limites

O Browser Run tem uma franquia publicada de 10 minutos de navegador por dia no Workers Free e 10 horas por mês no Workers Paid. No plano Paid, o excedente de horas é cobrado a US$ 0,09 por hora. Esta ferramenta exige confirmação por chamada e não é incluída na allowlist autônoma do agente. A confirmação não garante que o consumo total da conta esteja dentro da franquia: acompanhe o painel Browser Run.

Fonte oficial: https://developers.cloudflare.com/browser-run/pricing/

## Garantias de execução

- `browser.inspect` requer `confirmed: true` na entrada validada pelo runtime.
- A interface apresenta uma confirmação antes de enviar a chamada.
- A ferramenta permanece fora de `AUTONOMOUS_TOOL_ALLOWLIST`; o agente não pode iniciá-la por decisão autônoma.
- Os testes de runtime verificam o registro, a confirmação, a allowlist de hosts e a exclusão da execução autônoma.
- Até que CI e Preview executem com sucesso, o estado permanece `configured_unverified`.
