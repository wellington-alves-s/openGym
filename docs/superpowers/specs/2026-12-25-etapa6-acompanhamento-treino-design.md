# Etapa 6: Acompanhamento do treino (estatísticas ao vivo, lista e treino guiado)

Data: 2026-12-25. Estado: para revisão. Etapa 6 da spec mestra
[2026-11-01-personal-aluno-design.md](2026-11-01-personal-aluno-design.md) (seções 7.4, 10 e 13). Não depende das
etapas de personal. Conferida contra as capturas da referência de layout: seguimos as funções e o layout dela, com as
cores e o estilo do openGym. Nenhuma marca, texto ou imagem dela entra no projeto (decisão 30 da spec mestra).

## 1. Objetivo

Durante o treino, o aluno sabe onde está, o que vem depois e quanto falta, sem sair da tela. No fim, vê quanto tempo
foi gasto preparando, executando e descansando.

Não é objetivo: mudar o que é uma série feita, a progressão, o 1RM ou os recordes. Falha, mesmo com tudo
funcionando: passar a exigir toques a mais para registrar uma série, marcar como feita uma série que ninguém fez,
mostrar dois valores diferentes para o mesmo número, ou perder o cronômetro de descanso e os avisos que existem hoje.

## 2. Caminhos considerados

| Caminho | Troca | Resultado |
|---|---|---|
| A: só estatísticas ao vivo e lista | Pequeno, não muda o jeito de treinar, mas deixa de fora o que mais diferencia a referência | Descartado |
| **B: A mais o treino guiado no modo Foco e a divisão de tempo** | Mexe na tela do Foco e grava tempo por série; treinos antigos não têm a divisão | **Escolhido pelo dono do projeto** |

## 3. Fora de escopo

Cartão para compartilhar com foto, "sugestão inteligente" (já há progressão), pergunta sobre a última série (já há
RIR/RPE), som diferente para cada fase, calorias nos totais de Atividades, mudanças no Apple Watch, no app de
relógio e nas atividades ao vivo, mudanças no servidor, no MCP, no CSV e no FIT, e o acompanhamento pelo personal
(etapa 7).

## 4. Botões "Estatísticas" e "Lista"

Uma linha com dois botões, **Estatísticas** e **Lista de exercícios**, logo abaixo da barra de progresso do treino,
nos quatro layouts (Cartões, Lista, Compacto e Foco) e no editor de treino salvo. Cada um abre uma janela (sheet) por
cima do treino. Na Lista e no Compacto, a linha rola com a página (não fica presa no topo, para o cabeçalho preso não
crescer). O minimizar, o nome, o mapa muscular, o menu ⋯ e o Finalizar ficam onde estão.

## 5. Janela de estatísticas do treino

De cima para baixo:

1. **Concluído:** porcentagem e barra, com a mesma contagem de séries do cabeçalho do treino.
2. **Tempo de treino** e **Calorias** (seção 10). No treino passado e no editor, não há tempo nem calorias.
3. **Exercícios** (feitos de quantos), **Séries**, **Repetições** e **Carga**. São os mesmos cálculos dos totais de
   Atividades (séries de trabalho, repetições concluídas e volume), aplicados ao treino em andamento.
4. **Fadiga muscular:** uma barra por músculo **treinado hoje**, com a porcentagem do modelo de recuperação do app
   (histórico mais as séries já feitas hoje). É o mesmo modelo do cartão de fadiga, então depois de salvar o treino
   os dois mostram o mesmo valor. Sem série feita, mostra uma frase no lugar das barras.

A janela é ao vivo: uma série marcada por trás dela (inclusive pelo relógio) atualiza os números. Só o relógio do
tempo muda a cada segundo; o resto só recalcula quando as séries mudam.

## 6. Janela da lista de exercícios

Uma linha por exercício, na ordem do treino: marca de estado (vazia, pela metade, feita), miniatura, nome, resumo
(séries e reps, tempo ou minutos) e séries feitas do total. O exercício atual leva o selo **Em execução**. Supersérie
aparece agrupada.

- A marca é só estado, **não é um botão**: marcar o exercício inteiro por ali registraria séries que ninguém fez.
- Tocar numa linha fecha a janela e vai até o exercício, do jeito que cada layout já faz pelos números no topo.
- O **+** no topo adiciona um exercício (o mesmo fluxo do menu ⋯).
- Substituir, remover, mover e agrupar continuam nos menus de hoje.

## 7. Modo Foco

### 7.1 Tela

Acima do cartão da série: **Exercício 3 de 9**. Abaixo: o cartão **Próximo exercício** (miniatura, nome, resumo), que
leva até ele ao toque e some no último. Na base, um painel fixo que junta o cronômetro e o botão principal.

```
┌──────────────────────────────┐
│ ⌄  Treino A      ⋯ [Finalizar]│
│ ▓▓▓▓░░░░░░░░░░░░ 32%          │
│ [Estatísticas] [Lista]        │
│ Exercício 3 de 9              │
│  Puxada alta (cartão da série)│
│  Próximo: Remada baixa        │
├──────────────────────────────┤
│  0:56 Descanso −15 +15 ⏸ Pular│
│  ‹     [ Concluir série ]     │
└──────────────────────────────┘
```

O painel substitui, **só no Foco**, a barra flutuante do cronômetro e o botão "Concluir" de dentro do cartão. O
descanso é o mesmo de hoje: mesmos segundos, ajuste, pausa, roda de tempo, som, vibração, piscar, notificação e
alarme. Fora do Foco, ou com o treino minimizado, a barra de hoje continua.

### 7.2 Fases do painel

O botão principal é **sempre "Concluir série"** (menos na sustentação e no fim), em qualquer fase, inclusive durante
o descanso: registrar uma série nunca pede um toque a mais. O que muda com a fase é a linha do cronômetro.

| Fase | Linha do cronômetro | Botão principal | Sai quando |
|---|---|---|---|
| Parado | "Série 2 de 3" e **Começar** | Concluir série | Começar ou Concluir |
| Preparação (se ligada) | contagem regressiva, "Prepare-se", **Pular** | Concluir série | zera, Pular ou Concluir |
| Execução (reps) | cronômetro subindo, "Faça a série" | Concluir série | Concluir |
| Execução (sustentação) | a contagem de hoje, Cancelar | **Concluir** | zera ou toque |
| Descanso | contagem, −15, +15, pausa, **Pular** | Concluir série (na sustentação, **Começar**) | zera, Pular ou Concluir |
| Fim | "Treino concluído" | **Finalizar treino** | toque |

- **Concluir série** faz exatamente o que o "Concluir" de hoje faz (inclusive por lado, superséries, avanço de
  exercício, descanso e a tela de fim). Não há outro caminho para marcar série.
- Quando o descanso zera ou é pulado, começa a preparação (se ligada) e depois a execução, sem toque. O "Pronto" de
  hoje deixa de aparecer no Foco.
- Se o descanso zerar com o aluno fora da tela do treino (ou com o celular bloqueado), a execução conta a partir do
  fim do descanso, respeitado o limite de 5 minutos (seção 8).
- **Parado** é o estado sem execução marcada: primeira série do treino, descanso desligado, ou depois de trocar de
  exercício pela lista. "Começar" é opcional: quem só toca em "Concluir série" treina como hoje.
- Sustentação: o "Começar" é o "Start" de hoje; com preparação ligada, a contagem regressiva vem antes de a
  sustentação correr.
- Cardio: não tem execução cronometrada; o painel fica em Parado ou Descanso, e o tempo é o dos minutos da série.
- Série por lado: a pausa de troca de lado continua como hoje e conta como descanso.
- Supersérie: entre os exercícios da mesma volta não há descanso; vem a preparação (se ligada) ou Parado.
- **Exercício 3 de 9** conta uma supersérie como um, como os números do topo. **Próximo exercício** é o próximo com
  série por fazer.
- **‹** volta para a série anterior, sem desmarcar nada. Os pontos e as setas de série continuam.
- Uma série marcada pelo relógio, ou em outro layout, move o painel do mesmo jeito.
- O avanço sozinho de hoje, depois do descanso de um exercício cronometrado, continua igual.

A regra das fases é uma função pura em `frontend/src/lib`, com teste ao lado.

A preparação usa o cronômetro de descanso com um tipo próprio: não agenda notificação nem alarme de "descanso
acabou", toca os três bipes finais e sobrevive a recarregar o app.

## 8. Tempo medido

Três campos opcionais na série, em segundos inteiros:

| Campo | O que é | Quando é gravado |
|---|---|---|
| `tPrep` | contagem de preparação antes desta série | ao marcar a série |
| `tWork` | do início da execução até marcar a série (só reps) | ao marcar a série |
| `tRest` | o descanso que veio antes desta série, do início ao fim ou ao Pular, com pausas | ao marcar a série |

- Só o modo Foco marca o início das fases, e só em treino ao vivo (nunca em treino passado nem no editor). A marca do
  início fica no treino em andamento e sobrevive a recarregar.
- A marca vale para a próxima série marcada, seja qual for. Marcada durante o descanso, sem Pular, a série leva o
  `tRest` até aquele momento e não leva `tWork`.
- `tWork` acima de 5 minutos é descartado (o aluno largou o celular).
- Desmarcar uma série apaga os três campos.
- Os campos ficam no treino salvo e seguem na sincronização e no backup. **Nunca** são copiados para série copiada,
  série nova, treino repetido ou próximo treino.
- Versões antigas do app ignoram os campos.

**Divisão do tempo:** Preparação = soma de `tPrep`; Execução = soma de `tWork`, dos segundos das sustentações e dos
minutos de cardio; Descanso = soma de `tRest`; **Outros** = o resto da duração do treino (montar aparelho, andar,
o que não foi medido), nunca negativo. A divisão só aparece quando há algum `tPrep`, `tWork` ou `tRest`; sem eles, só
o tempo total.

## 9. Relatório final e histórico

O resumo que já existe ao finalizar ganha, mantendo tudo o que tem hoje: **Concluído** (%), **Exercícios**,
**Repetições**, **Calorias**, a divisão do tempo (barra empilhada com legenda, cores do tema), a lista de
**exercícios executados** com séries feitas do total, a **fadiga muscular** (seção 5) e o campo de **observação** do
treino, que é a nota de sessão de hoje, editável ali.

O treino é salvo antes do resumo, como hoje: o resumo não tem botão de confirmar e não altera séries.

O detalhe do treino no Histórico ganha a divisão do tempo e as calorias, quando existirem.

## 10. Calorias

Estimativa, mostrada com "≈" e o texto de que é estimada.

- `kcal = MET × 3,5 × peso em kg / 200 × minutos`.
- Musculação: 3,5 MET (Compêndio de Atividades Físicas 2024, código 02054, vários exercícios de 8 a 15
  repetições), sobre a duração do treino menos os minutos de cardio.
- Cardio: 5,5 MET (código 02060, exercício geral de academia), sobre os minutos das séries de cardio feitas.
- Peso: o do treino; sem ele, o último registrado. Libras são convertidas. Sem peso, não há número, só o convite a
  registrar o peso.
- É calculada na hora, **não é gravada** nem exportada para o Apple Saúde, o Health Connect ou o FIT. Não substitui a
  medição do relógio.

Fonte: [Compendium of Physical Activities, conditioning exercise](https://pacompendium.com/conditioning-exercise/).

## 11. Ajustes

Em Ajustes → Treino e na janela de ajustes do treino (as duas gravam o mesmo valor):

| Ajuste | Opções | Padrão |
|---|---|---|
| Contagem de preparação (modo Foco) | Desligada, 5, 10 ou 15 s | Desligada |
| Iniciar sozinho a próxima sustentação | Ligado, Desligado | Desligado |

"Iniciar sozinho" vale só para exercício de sustentação: quando o descanso (e a preparação) acaba, a contagem começa.
**Nunca marca uma série de repetições.**

A janela de ajustes do treino hoje mostra "Cartões" quando o Foco está ativo e não deixa escolhê-lo; passa a ter a
opção **Foco**.

Com os dois desligados, quem usa o Foco ganha o painel e os novos blocos, com os mesmos toques de hoje. Quem usa os
outros layouts só ganha os dois botões.

## 12. Textos, testes e riscos

- Textos novos traduzidos em pt ("tu") e pt-BR ("você"); os outros idiomas ficam em inglês.
- Testes: as fases, o tempo medido, a divisão, os números ao vivo e as calorias são funções puras em `src/lib` com
  teste ao lado. Telas: painel em cada fase, as duas janelas, o relatório, e que copiar ou repetir não leva o tempo.
- Conferência visual em 390 px e 320 px, claro e escuro, antes de entregar (com a mídia dos exercícios bloqueada).
- Riscos: o painel precisa caber em 320 px com o teclado fechado e aberto; no Android, a contagem de preparação não
  pode disparar o alarme de descanso; só testaremos em navegador, não em celular real.

## 13. Escolhas minhas, a conferir

1. Os dois botões ficam numa linha abaixo da barra de progresso, não no cabeçalho como no desenho que mostrei: com o
   menu ⋯ e o Finalizar, não cabem em 320 px.
2. O botão grande é sempre "Concluir série", em vez do "Próximo" do desenho que mostrei; "Pular" fica na linha do
   cronômetro, para nunca custar um toque a mais registrar uma série.
3. A marca na lista não é clicável (seção 6).
4. O tempo que não dá para medir aparece como "Outros", em vez de entrar na execução.
5. A fadiga usa o modelo de recuperação do app, não a porcentagem só de hoje.
6. O relatório vem depois de salvar, como hoje, sem lista para desmarcar exercícios antes.
7. A divisão do tempo e as calorias também aparecem no detalhe do treino no Histórico.
8. MET 3,5 para musculação, o valor mais cauteloso do Compêndio para pesos.
