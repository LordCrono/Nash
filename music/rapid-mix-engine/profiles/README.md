# NASH RAPID MIX ENGINE — profiles/

Biblioteca de perfis vocais e estilos de mixagem reutilizáveis.

Fonte de verdade dos parâmetros: `../engine/presets.py`.

## Perfis

| Perfil | Status | Base |
|---|---|---|
| `approved` | **APROVADO pelo dono** (NASH VOCAL SIGNATURE v1.0, 2026-12-10) | cadeia DissHavoc: afftdn nr=12 nf=-50, x42-autotune corr 0,7, HP 80, comp 4:1, de-esser -5 dB @ 6,5 kHz, presença +4 dB @ 5 kHz, balanço vocal +1,5 dB, master -14,0 LUFS / -1,0 dBTP |
| `melodic-trap` | definido — pendente de validação | approved + tuning corr 0,85, design full |
| `boom-bap` | definido — pendente de validação | approved + tuning corr 0,3, design none |
| `modern-trap` | definido — pendente de validação | approved + tuning corr 0,85, design rapid |
| `dark-trap` | definido — pendente de validação | approved + tuning corr 0,6, design rapid |
| `atmospheric-trap` | definido — pendente de validação | approved + tuning corr 0,7, design full |
| `aggressive-rap` | definido — pendente de validação | approved + tuning corr 0,5, design none |
| `clean-studio-rap` | definido — pendente de validação | approved + tuning corr 0,5, design none |
| `brazilian-melodic-rap` | definido — pendente de validação | approved + tuning corr 0,8, design full |

## Regras (iguais às do VOCAL SIGNATURE §9)

- Uma mudança só entra num perfil aprovado se (a) melhorar ≥ 1 métrica
  sem piorar nenhuma outra, (b) passar na escuta do dono, (c) ser
  registrada com data, motivo e medições antes/depois.
- Versão NÃO APROVADA nunca alimenta o perfil.
- Os deltas dos 8 perfis artísticos são HIPÓTESES de engenharia
  (baseadas nas características gerais dos estilos citados pelo dono)
  até que uma produção real com cada perfil seja ouvida e aprovada.
  Não são análises de músicas específicas — o banco de referências
  (`../references/`) é quem registra o que foi de fato ouvido/medido.
