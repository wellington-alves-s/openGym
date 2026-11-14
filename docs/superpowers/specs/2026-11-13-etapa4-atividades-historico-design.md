# Etapa 4: Atividades e Histórico

Data: 2026-11-13. Estado: para revisão. Etapa 4 da spec mestra
[2026-11-01-personal-aluno-design.md](2026-11-01-personal-aluno-design.md) (seções 2, 7.2 e 10). Não depende das
etapas de personal. Encaixa a tela Corpo das etapas 3a e 3b como aba.

## 1. Objetivo

"Estatísticas" vira **Atividades**, com três abas: **Atividades, Histórico e Corpo**. A aba Atividades ganha os
totais por período, as regiões mais treinadas e os tipos de exercício. A aba Histórico mostra o calendário do mês
na própria tela, com o resumo do mês e os treinos dele. Sucesso: o aluno abre Atividades, vê quanto treinou nos
últimos 7, 14, 28 ou 90 dias e onde, troca para Histórico e percorre os meses, troca para Corpo e está na tela que
já conhece.

## 2. Decisões tomadas

| Tema | Decisão |
|---|---|
| Divisão | Uma etapa só. É mais composição do que código novo. |
| Abas | As rotas `/stats`, `/history` e `/body` continuam. Uma faixa de abas compartilhada aparece no topo das três. Nenhum link existente muda. |
| Cards atuais do Stats | Somar e enxugar: os blocos novos entram no topo, os cards de treino ficam, sai só o que ficou duplicado (seção 4.2). |
| Histórico | Calendário mensal no topo e, abaixo, os treinos e notas de dia **do mês mostrado**. A rolagem infinita sai. |
| Tipos de exercício | O `cat` do catálogo (`CATEGORIES` em `lib/exercises.js`). Exercício próprio sem tipo conta como "Outros". |
| Dados | Nada novo é gravado. Servidor, sync, backup, CSV, Apple Watch e MCP não mudam. |
| Fora | Ficha do exercício com abas (etapa 5). Visão do personal (etapa 7). Exportar (já existe). Dividir o `Stats.jsx` além do que a mudança pede. |

## 3. Navegação

- `components/ActivityTabs.jsx`: um `Segmented` com Atividades (`/stats`), Histórico (`/history`) e Corpo (`/body`).
  A aba ativa vem do caminho atual. Trocar de aba navega com `replace`, como a barra inferior faz entre abas
  irmãs, para o voltar do Android não desfazer aba por aba.
- Entra logo abaixo do cabeçalho em `Stats`, `History` e `Body`. Em Histórico e Corpo a seta de voltar para
  `/stats` sai (são abas, não um nível abaixo). `StructuralBalance` e `Muscles` mantêm a seta: continuam sendo telas
  abertas a partir de Atividades.
- A tela Corpo tem as próprias abas internas (Peso, Medidas, Avançado, em `?tab=`). Ficam como estão, abaixo das
  fotos; são um segundo nível e não conflitam, porque as abas de cima são rotas.
- A barra inferior (`TabBar`) e o título da tela passam de "Stats" para "Activities" (pt: "Atividades"). O ícone
  e o `PARENT` da barra não mudam.
- `/measurements` segue redirecionando para `/body?tab=measurements`. `/stats?focus=weekly-volume` segue rolando
  até o card de volume semanal.

## 4. Aba Atividades (`views/Stats.jsx`)

### 4.1 Blocos novos, no topo, nesta ordem

Um seletor de período (`Segmented`: 7, 14, 28, 90 dias; padrão 28, só na sessão, não é gravado) comanda os três
blocos.

1. **Totais do período.** Quatro números: tempo, séries, reps e carga. Cada um com um mini-gráfico dos valores
   por dia (o `LineChart` existente, baixo e com `axes={false}`) e a variação contra o período anterior de mesmo
   tamanho ("+12%"; sem variação quando o período anterior é zero).
2. **Regiões mais treinadas.** O corpo colorido pelo componente de mapa que o card de equilíbrio muscular já usa
   e, ao lado, a lista dos grupos em % do período, do maior para o menor, só os que têm séries. Tocar num grupo
   abre `/muscles?m=...` como o card atual faz.
3. **Tipos de exercício.** Barras horizontais (elementos comuns, sem biblioteca) com a % das séries por tipo, na
   ordem de `CATEGORIES`, só os tipos presentes, e "Outros" por último.

Sem nenhum treino no período, os três blocos viram uma linha só: "Nenhum treino neste período."

### 4.2 O que fica e o que sai

- **Ficam,** abaixo dos blocos novos, na ordem atual: tiles (treinos, mês, sequência, peso 30d, total levantado),
  equilíbrio muscular e fadiga, volume semanal do plano, equilíbrio estrutural, esforço, progresso por exercício
  (até a etapa 5 levá-lo para a ficha do exercício). O botão de relatório do cabeçalho fica.
- **Saem:**
  - card de peso corporal e o atalho "Body" (Corpo agora é aba);
  - "Recent workouts" e o botão de histórico do cabeçalho (Histórico agora é aba);
  - o heatmap de 12 meses (o calendário do Histórico cobre). `components/Heatmap.jsx` e o teste dele são
    apagados: o Stats era o único uso. `S.heatmapMetric` fica no estado, sem uso; nada migra.
- Os imports e o estado local que só serviam ao que saiu (`range`, `bwPts`) são removidos junto. `bwDelta30`
  fica: o tile "Weight 30d" usa.

## 5. Aba Histórico (`views/History.jsx`)

- O componente `Calendar` sai de `sheets.jsx` para `components/MonthCalendar.jsx`, sem mudar o que desenha
  (grade, pontos de treinado, planejado, remarcado e nota, legenda, resumo "N treinos · tempo · volume"). Ganha
  duas props opcionais: `month`/`onMonth` (mês controlado por quem usa; sem elas guarda o próprio mês, como hoje)
  e `close` (opcional; na tela não há folha para fechar).
- `calendarSheet` continua em `sheets.jsx`, agora uma linha que abre `MonthCalendar` numa folha. A Home segue
  usando.
- A tela: cabeçalho (título "History", contagem de treinos, relatório), faixa de abas, botão "Log a past
  workout", `MonthCalendar` num card, e a lista do mês.
- **Lista do mês:** `historyRows(S)` filtrado pelo mês mostrado, mais novo primeiro, treinos e notas de dia de
  folga como hoje. Mês sem nada: "No workouts this month." (texto que o calendário já usa). `HISTORY_PAGE`, o
  `IntersectionObserver` e `grownTo` saem.
- O mês mostrado é lembrado durante a sessão (variável de módulo, como `grownTo` era), para voltar de um treino
  aberto cair no mesmo mês.
- Tocar num dia segue como hoje: treinado abre o treino (ou a lista do dia, com mais de um); outro dia abre o
  planejamento do dia.

## 6. Aba Corpo (`views/Body.jsx`)

Só troca a seta de voltar pela faixa de abas. Nada mais muda.

## 7. Funções puras (`frontend/src/lib/activity.js`)

Com teste ao lado. Recebem os dados e `today` (`'YYYY-MM-DD'`), não o store, para a etapa 7 mostrar as mesmas
telas ao personal. Um período de `days` dias são os dias de `today - (days - 1)` até `today`, pelo `workoutDay`
de cada treino.

- `periodTotals(S, days, today)` → `{ time, sets, reps, volume, daily, prev }`
  - `time`: soma de `workoutDuration` (ms); `sets`: `workSetsDone`; `reps`: `completedRepsOf` das séries de
    trabalho feitas; `volume`: `sessionVolume(w, S)`, que já respeita a opção de contar aquecimento.
  - `daily`: `{ time, sets, reps, volume }`, cada um um vetor de `days` valores, do dia mais antigo a hoje.
  - `prev`: os mesmos quatro totais dos `days` dias imediatamente anteriores.
- `regionShare(workouts, days, today)` → `[{ muscle, pct }]`, do maior para o menor, a partir de
  `loadOfWorkouts` dos treinos do período; as % somam 100 (arredondamento à parte). Vazio sem séries.
- `kindShare(workouts, days, today)` → `[{ kind, sets, pct }]`, séries de trabalho feitas por `cat` do exercício
  (`EXIDX`), `'other'` para o que não tem tipo. Vazio sem séries.
- `deltaPct(now, prev)` → inteiro, ou `null` quando `prev` é 0.

Em `views/History.jsx`: `monthRows(S, 'YYYY-MM')` → as linhas de `historyRows` daquele mês.

## 8. Erros e casos de borda

- Treino sem `end`: duração 0, como `workoutDuration` já trata.
- Treino importado sem dia válido (`workoutDay` nulo) não entra em período nenhum.
- Fuso: o período compara dias ISO como texto, nunca `Date` em UTC (a lição do `Calendar`, que lê o dia ao
  meio-dia local).
- Exercício apagado ou próprio: sem `cat`, conta em "Outros"; os músculos vêm do `muscleSnapshot` da sessão,
  como `loadOfWorkouts` já faz.

## 9. Testes

- `lib/activity.test.js`: totais nos quatro períodos, a borda do período (o dia `today - days` fica de fora), o
  período anterior, `daily` com o tamanho certo e zeros nos dias sem treino, aquecimento fora das séries e reps,
  `regionShare` e `kindShare` vazios e somando 100, "Outros", `deltaPct` com anterior zero.
- `components/MonthCalendar.test.jsx`: o que `sheets.calendar.test.jsx` cobre hoje, movido, mais o mês
  controlado (`onMonth` chamado nas setas).
- `components/ActivityTabs.test.jsx`: a aba ativa por rota e a navegação com `replace`.
- `views/History`: `History.grow.test.jsx` sai; entra o teste da lista do mês (`monthRows`, trocar de mês troca
  a lista, mês vazio).
- `views/Stats.*`: `Stats.body-card`, `Stats.bodyweight` e `Stats.weight-window` testam cards que saem. Antes de
  apagar cada um, conferir se a tela Corpo já cobre o mesmo comportamento (`Body.test.jsx` e os testes de
  `WeightTab`); o que não estiver coberto lá é movido, não perdido. Os outros (`ex-range`, `lifetime-volume`,
  `plan-volume`, `recovery`, `speed`, `weekly-volume`) só perdem o mock do `Heatmap`.
- `sheets.day-note.test.jsx` e os testes que procuram a seta de voltar em Histórico e Corpo são ajustados.
- `Heatmap.test.jsx` é apagado com o componente.
- Verificações do CI: `check-locales`, `check-source-strings --strict`, `test-audit`.

## 10. Textos

Novos nos 19 pacotes (política da etapa 1: pt e pt-BR traduzidos, os outros em inglês): "Activities", os rótulos
de período ("7d", "14d", "28d", "90d"), "Time", "Most trained regions", "Exercise types", "Other", "No workouts in
this period.". Antes de criar cada um, procurar a chave em `locales/en`: várias ("Sets", "Reps", "Volume",
"History", "Body") já existem. Chaves que ficarem sem uso depois das remoções saem dos pacotes se o
`check-locales` pedir. Sem travessão.

## 11. Documentação

`CLAUDE.md` e `docs/ARCHITECTURE.md`: um parágrafo sobre as três abas, `lib/activity.js` e `MonthCalendar`.
`CHANGELOG.md` só na versão.
