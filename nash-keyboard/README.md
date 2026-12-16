# NASH Keyboard Ω — nativo, R$0

Teclado iOS de imersão PT→EN, escrito do zero (sem copiar código de
nenhum app). Melhor que o fluxo de referência nos pontos que importam
para o dono: **modo música/gíria** (trap, rua, estúdio), vocabulário
salvo com a frase, quiz SRS no app, pronúncia e tradução **no aparelho**
— sem conta, sem servidor, sem assinatura.

## O que faz
- Digita em português em qualquer app → barra ao vivo mostra o inglês
  (Apple Translation on-device em extensões iOS 18+; no iOS 17.4–17.x usa o dicionário local
  embutido, marcado "local" na barra quando em uso).
- **Toque na tradução** substitui a frase PT pela EN no campo.
- **Toque numa palavra** da frase: mostra o significado, ouve a
  pronúncia e salva no vocabulário **com a frase de contexto**
  (App Group compartilhado com o app hospedeiro).
- **♪ modo música/gíria**: corre→hustle, quebrada→hood, refrão→chorus…
- Pronúncia EN (AVSpeech, no aparelho).
- App hospedeiro: ativação guiada, vocabulário, **quiz SRS** (SM-2 leve).
- QWERTY PT com ç, acentos segurando a tecla, shift/caps, 123, globo.

## Limites honestos do iOS
- Campos de senha: o iOS troca pelo teclado nativo. Sem exceção.
- Sem botão de ditado em teclado de terceiros.
- "Permitir Acesso Total" é necessário para o vocabulário chegar ao
  app e para a tradução do sistema; sem ele, salva só local na extensão.
- No iOS 18+, o pacote de idioma PT/EN pode precisar ser baixado uma vez em
  Ajustes → Geral → Traduzir (grátis, fica no aparelho).

## Build R$0
GitHub Actions (runner macOS gratuito em repo público) compila e gera
**IPA não assinado** — workflow `.github/workflows/nash-keyboard.yml`,
projeto gerado por XcodeGen (`project.yml`), nenhum certificado no repo.

## Instalação
Ver [INSTALACAO-SIDESTORE.md](INSTALACAO-SIDESTORE.md): SideStore +
Apple ID gratuito, renovação a cada 7 dias pelo próprio iPhone.

## Estado
Código escrito e estruturado; compilação real só o CI macOS prova,
uso real só o iPhone do dono prova. Nada aqui foi declarado "pronto"
antes dessas duas provas.
