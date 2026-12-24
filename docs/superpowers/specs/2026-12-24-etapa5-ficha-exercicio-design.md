# Etapa 5: Ficha do exercício com abas e diretório por músculo

Data: 2026-12-24. Estado: para revisão. Etapa 5 da spec mestra
[2026-11-01-personal-aluno-design.md](2026-11-01-personal-aluno-design.md) (seções 7.3 e 10). Não depende das etapas
de personal. Desenhada a partir do texto da spec mestra; as imagens do app de referência não foram conferidas.

## 1. Objetivo

Uma ficha única por exercício, com as abas **Estatísticas, Instruções e Histórico**, no lugar das duas janelas de hoje
(detalhes e histórico) e do gráfico que mora em Atividades. Sucesso: o aluno vê, no mesmo lugar e sem sair do treino,
como fazer o exercício, se está evoluindo nele e o que fez das outras vezes.

Não é objetivo: mudar o registro do treino, a progressão ou o que é gravado. Falha, mesmo com tudo funcionando: sumir
uma função que existe hoje, mostrar dois valores diferentes para o mesmo recorde, ou tirar o aluno do treino.

## 2. Decisões tomadas

| Tema | Decisão |
|---|---|
| Forma | Uma janela (sheet) por cima da tela atual, não uma rota nova. |
| Atividades | O cartão "Progresso por exercício" vira uma lista curta dos últimos exercícios treinados, com busca. |
| Controles sem lugar na spec mestra | Ficam no fim da aba Instruções (seção 3.3). |
| Diretório | Busca na própria tela do mapa; "Explorar músculos" passa a usar o mapa com nomes. |
| Dados | Nada novo é gravado. Servidor, sync, backup, CSV, Apple Watch e MCP não mudam. |

### 2.1 Caminhos considerados

| Caminho | Troca | Resultado |
|---|---|---|
| Uma janela com três abas | Abre sobre o treino e sobre outras janelas, como as duas de hoje. O espaço é o de uma janela. | **Escolhido.** |
| Página própria (`/exercise/:id`) | Mais espaço e link direto, mas tira o aluno do treino e exige cuidar do voltar. | Descartado. |
| Manter duas janelas e só acrescentar gráficos | Menos mudança, mas não entrega as abas e mantém o progresso dividido em três lugares. | Descartado. |

## 3. A ficha

Cabeçalho fixo: nome do exercício e estrela de favorito. Abaixo, as três abas. Botão "Adicionar ao meu plano"
acessível nas três.

**Qual aba abre.** As duas funções de hoje ganham um segundo argumento opcional, a aba. Sem ele,
`exerciseHistorySheet` abre Histórico, e `exerciseDetailSheet` abre Estatísticas se houver sessão registrada e
Instruções se não houver.

| Entrada | Chamada | Aba |
|---|---|---|
| "Como se faz" (`Workout.jsx`), "Detalhes" e o botão de informação (`FocusView.jsx`), ficha prescrita (`RoutineEdit.jsx`) | detalhe, passando Instruções | Instruções |
| Aba Exercícios, lista, "Explorar músculos", exercício recém-criado | detalhe, sem argumento | Estatísticas ou Instruções |
| "Histórico" (`Workout.jsx`, `FocusView.jsx`), exercício no detalhe de um treino passado (`sheets.jsx`) | histórico, sem argumento | Histórico |
| Lista da visão Força (`Stats.jsx`), lista curta de Atividades | histórico, passando Estatísticas | Estatísticas |

O botão "Histórico" que hoje existe dentro dos detalhes sai, porque vira aba.

### 3.1 Estatísticas

**Recordes**, de todo o histórico, cada um com a data: maior carga, melhor 1RM estimado, maior volume numa sessão e
mais reps numa série. Conforme o tipo:

- Peso corporal nunca carregado: só mais reps numa série.
- Tempo: sustentação mais longa. Cardio: mais minutos numa sessão e maior velocidade, e 1RM e volume não aparecem.
- Máquina assistida: a "maior carga" é a menor ajuda; sem 1RM.

Exercício registrado em mais de um modo segue o mais recente, como hoje. Recorde sem dado (1RM quando todas as séries
passam do limite de reps da fórmula, por exemplo) não aparece.

**Um gráfico**, com um seletor do que ele mostra (fichas roláveis) e do período (o mesmo seletor de hoje; o período
muda o gráfico, não os recordes). Só aparecem as opções que têm dados.

| Opção | De onde vem |
|---|---|
| Melhor série | Cartão de Atividades (carga, tempo, velocidade ou reps, conforme o exercício) |
| Por série | Cartão de Atividades, com a legenda e a frase de onde você costuma cair |
| 1RM est. | Cartão de Atividades |
| Volume | **Nova:** volume da sessão. Só trabalho por reps; aquecimentos contam conforme o ajuste do perfil |
| Reps | **Nova:** total de reps das séries de trabalho na sessão (escolha minha) |
| Reps máx | Cartão de Atividades (séries Max de pirâmide) |
| Minutos | Janela de histórico de hoje: minutos por sessão, só cardio (no cardio, "Melhor série" é a velocidade) |
| Esforço | Cartão de Atividades; a intensidade também continua marcada nos pontos de Melhor série |
| Peso corporal | Cartão de Atividades, com a escolha entre 1RM e melhor série e a frase do peso no período |

Menos de duas sessões no período: a frase de hoje, pedindo um período maior. Sem nenhuma sessão: uma linha dizendo
que ainda não há treinos, e a calculadora.

**Calculadora de 1RM**, como hoje (não aparece em cardio nem em máquina assistida).

### 3.2 Histórico

As sessões, da mais nova para a mais antiga: data, marca de PR, séries, volume, 1RM estimado. Mostra 10 e tem
"Mostrar mais" até a primeira (hoje são só as 10 últimas).

### 3.3 Instruções

Nesta ordem: animação; etiquetas; **diagrama de músculos** (frente e costas, principais em destaque e secundários em
tom mais fraco, sem os músculos com peso zero no catálogo); descrição; passos, com o aviso de instruções em inglês;
apelidos; carga de discos e pilha de pesos; "o que o peso significa" (halteres); editar e excluir (exercício
próprio); "Sugerir uma correção".

Sem músculos conhecidos (cardio, exercício próprio sem músculo): sem diagrama. Exercício que não está mais no
catálogo (só o nome ficou no treino): a aba diz que não há instruções; Estatísticas e Histórico funcionam.

## 4. Atividades

O cartão "Progresso por exercício" passa a ter os **5 exercícios treinados mais recentemente**, cada um com nome, o
valor atual (o mesmo que o seletor de hoje mostra) e a data da última vez, e um botão para buscar entre todos os
exercícios já treinados. Tocar abre a ficha em Estatísticas. Sem nenhum treino, o cartão mostra só uma linha dizendo
que ainda não há dados. O lugar do cartão na tela não muda (ao lado de Esforço
no computador, coluna estreita quando está sozinho). O gráfico, os seletores e as últimas sessões saem de Atividades.

## 5. Diretório por músculo

O mapa com nomes, botão de girar, seleção múltipla e filtros já existe na aba Exercícios. Faltam duas coisas:

- **Busca na tela do mapa.** Um campo acima do mapa. Sem músculo escolhido, digitar procura em todo o catálogo e
  os resultados **ocupam o lugar do mapa** (no celular o mapa enche a tela e esconderia o que viesse abaixo), e apagar
  o texto traz o mapa de volta. Com músculo escolhido, procura entre os dele, como hoje.
- **"Explorar músculos"** (aberto por Atividades) usa o mesmo mapa. Quando abre num músculo, o corpo já vem virado
  para o lado em que ele aparece. Com a troca, saem dessa tela a contagem de exercícios por músculo e o botão de
  alternar lista e cartões: ela passa a ser igual à aba Exercícios (escolha minha).

O seletor de exercícios (ao montar rotina ou trocar exercício) não muda.

## 6. Cuidados

- **Um 1RM só.** Hoje o histórico usa sempre a fórmula padrão (`bestSetOf` sem fórmula em `lib/exercise-history.js`) e
  Atividades usa a escolhida no perfil. A ficha usa a do perfil em tudo.
- **PR em máquina assistida.** Hoje `exerciseHistory` marca o recorde com `value > best`, então em máquina assistida a
  marca vai para a sessão com **mais** ajuda. Para carga, `best` e a marca passam a usar `beatsWeight`, com teste.
- **Halteres** são lidos no significado atual do exercício (`lib/dumbbells.js`) em recordes, gráficos e histórico.
- **Durante o treino** a janela redesenha a cada mudança. As séries dos gráficos precisam ser memorizadas, senão o
  `LineChart` perde a dica ao passar o dedo.
- **Mídia licenciada.** A animação e as miniaturas não podem ser enviadas a ferramenta de IA (CLAUDE.md). Conferência
  visual com navegador automatizado bloqueia as imagens dos exercícios antes de qualquer captura.
- **Textos novos:** pt e pt-BR traduzidos, os outros idiomas em inglês.
- **Documentação:** `CLAUDE.md` e `docs/ARCHITECTURE.md` são atualizados nesta etapa.

## 7. Como fica o código (escolhas minhas)

- A ficha vai para `components/` num arquivo próprio; `sheets.jsx` só a abre. `exerciseDetailSheet` e
  `exerciseHistorySheet` continuam existindo com o argumento de aba da seção 3; só mudam os chamadores que o passam.
- Os cálculos que hoje estão dentro de `views/Stats.jsx` (o que cada gráfico mostra, o valor atual de um exercício)
  e os novos (recordes, volume, reps) viram funções puras em `lib/`, com teste ao lado, recebendo os dados e não o
  store, para a etapa 7 poder mostrá-las ao personal.
- Os testes do cartão de Atividades (período, peso corporal, velocidade) passam a testar a ficha; os das duas janelas
  são ajustados para as abas.

## 8. Fora

Visão do personal (etapa 7). Rota ou link direto para um exercício. Gravar a aba ou o gráfico escolhido (vale só
enquanto a janela está aberta). Mídia maior que 180 px. Mudar o seletor de exercícios.
