---
title: NASH SD 1.5 LCM · ZeroGPU
emoji: 🎨
colorFrom: purple
colorTo: blue
sdk: gradio
sdk_version: 5.49.1
app_file: app.py
pinned: false
---

# NASH · SD 1.5 LCM ZeroGPU

Executor alternativo de geração de imagens para o NASH. Este Space usa **Diffusers diretamente**, com o modelo público `Lykon/dreamshaper-8-lcm`; ele **não executa um grafo ComfyUI nem custom nodes**. O caminho ComfyUI real continua sendo o servidor temporário no Colab/Kaggle, quando o uso estiver de acordo com as regras do provedor.

## Implantação gratuita

1. Confirme que a conta pessoal está em situação regular, com e-mail verificado e mais de 30 dias; a documentação atual permite até 2 Spaces ZeroGPU gratuitos por conta pessoal elegível.
2. Crie um Hugging Face Space com SDK **Gradio** e selecione hardware **ZeroGPU**.
3. Envie para a raiz do Space os arquivos `app.py`, `nash_workflow.py` e `requirements.txt` deste diretório.
4. Aguarde o build e teste o app pela interface do Space.
5. Confirme o endpoint `/gradio_api/call/generate_image` em `/gradio_api/openapi.json`.
6. Configure no Worker Preview `HF_ZERO_GPU_SPACE_URL` com a URL pública `.hf.space`.

O Space público pode ser chamado sem token, mas chamadas não autenticadas têm cota menor. Para usar a cota diária da conta gratuita autenticada, configure um token Hugging Face com acesso de leitura ao Space como Secret `HF_ZERO_GPU_TOKEN` no Worker Preview. Para Space privado, o token também precisa ter acesso ao repositório privado. Nunca coloque tokens no repositório, no notebook ou em mensagens; não envie tokens pelo chat.

## Perfil de geração

- Modelo: [Lykon/dreamshaper-8-lcm](https://huggingface.co/Lykon/dreamshaper-8-lcm)
- Pipeline: Diffusers + LCMScheduler
- Resolução: 512×512
- Inferência: 4 passos, guidance 1.5
- Carregamento do modelo: durante a inicialização do Space; inferência dentro de `@spaces.GPU`
- Saída: imagem PNG gerenciada pelo Gradio

A documentação do ZeroGPU recomenda carregar o modelo no escopo do módulo e mover para CUDA durante a inicialização; a alocação real é feita quando a função decorada é chamada. O tempo e a fila dependem do hardware compartilhado e da cota disponível.

## Regras de custo e limites

- Use somente ZeroGPU gratuito e confirme a elegibilidade/cota da conta.
- Não habilite hardware dedicado, PRO, créditos ou billing.
- Não há fallback para provedores pagos.
- A documentação atual indica **2 minutos diários para chamadas não autenticadas e 5 minutos diários para uma conta gratuita autenticada**; a cota reinicia 24 horas após o primeiro uso. A fila tem prioridade média para a conta Free e a disponibilidade pode variar.
- A hospedagem gratuita de até 2 Spaces exige conta pessoal elegível, em situação regular, e-mail verificado e mais de 30 dias de idade. A cota de inferência é da conta que chama a GPU, não uma cota multiplicada pelo número de Spaces hospedados.
- Não crie ou alterne contas para contornar quotas. O NASH deve respeitar os limites publicados e alternar apenas entre provedores/recursos cujo uso seja permitido.
- Se a conta não for elegível para hospedar ZeroGPU, não selecione GPU dedicada, PRO, créditos ou billing como substituto; mantenha alternativas gratuitas elegíveis, como Colab/Kaggle, somente dentro das regras de cada serviço.
- ZeroGPU é um executor por chamada, não um servidor ComfyUI persistente nem uma hospedagem 24/7.

## Validação obrigatória

1. O Space conclui o build sem erro.
2. A interface Gradio gera e mostra uma imagem real.
3. `/gradio_api/openapi.json` confirma o endpoint `generate_image`.
4. O Worker NASH consegue enviar um prompt e consultar o evento.
5. O NASH Studio recupera e exibe a imagem final.

A existência do código ou o estado `configured` não comprova geração. A integração só pode ser marcada como funcional após a validação ponta a ponta com uma imagem real.
