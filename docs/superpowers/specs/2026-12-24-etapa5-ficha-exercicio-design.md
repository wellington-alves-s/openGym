# Etapa 5: Ficha do exercício com abas e diretório por músculo

Data: 2026-12-24. Estado: para revisão. Etapa 5 da spec mestra
[2026-11-01-personal-aluno-design.md](2026-11-01-personal-aluno-design.md) (seções 7.3 e 10). Não depende das etapas
de personal. Conferida contra as capturas da referência de layout: seguimos as funções e o layout dela, com as cores
e o estilo do openGym. Nenhuma marca, texto ou imagem dela entra no projeto (decisão 30 da spec mestra).

## 1. Objetivo

Uma ficha única por exercício, com as abas **Estatísticas, Instruções e Histórico**, no lugar das duas janelas de hoje
(detalhes e histórico) e do gráfico que mora em Atividades. Sucesso: o aluno vê, no mesmo lugar e sem sair do treino,
como fazer o exercício, se está evoluindo nele e o que fez das outras vezes.

Não é objetivo: mudar o registro do treino, a progressão ou o formato do que é gravado. Falha, mesmo com tudo
funcionando: sumir uma função que existe hoje, mostrar dois valores diferentes para o mesmo recorde, ou tirar o aluno
do treino.

## 2. Decisões tomadas

| Tema | Decisão |
|---|---|
| Forma | Uma janela (sheet) por cima da tela atual, não uma rota nova. |
| Atividades | O cartão "Progresso por exercício" vira uma lista curta dos últimos exercícios treinados, com busca. |
| Controles que a referência não tem | Ficam no fim da aba Instruções (seção 3.3). |
| Diretório | Um só mapa, com nomes, na aba Exercícios, em "Explorar músculos" e no "Por músculo" do seletor. |
| Dados | Mesmo formato de hoje. A ficha só ganha um caminho a mais para registrar um treino passado (3.2). Servidor, sync, backup, CSV, Apple Watch e MCP não mudam. |

### 2.1 Caminhos considerados

| Caminho | Troca | Resultado |
|---|---|---|
| Uma janela com três abas | Abre sobre o treino e sobre outras janelas, como as duas de hoje. O espaço é o de uma janela. | **Escolhido.** |
| Página própria (`/exercise/:id`) | Mais espaço e link direto, mas tira o aluno do treino e exige cuidar do voltar. | Descartado. |
| Manter duas janelas e só acrescentar gráficos | Menos mudança, mas não entrega as abas e mantém o progresso dividido em três lugares. | Descartado. |

## 3. A ficha

De cima para baixo:

1. Nome do exercício e estrela de favorito. **Só esta linha fica fixa**; o resto rola.
2. Músculo principal e secundários, por extenso (cardio: sistema cardiovascular como principal, e os secundários
   que o catálogo tiver; sem músculo conhecido: nada).
3. A animação, comum às três abas (trocar de aba não a recarrega).
4. As abas **Estatísticas, Instruções, Histórico**.

O botão "Adicionar ao meu plano" fica acessível nas três.

**Qual aba abre.** As duas funções de hoje ganham um segundo argumento opcional, a aba. Sem ele,
`exerciseHistorySheet` abre Histórico, e `exerciseDetailSheet` abre Estatísticas se houver sessão registrada e
Instruções se não houver.

| Entrada | Chamada | Aba |
|---|---|---|
| "Como se faz" (`Workout.jsx`), "Detalhes" e o botão de informação (`FocusView.jsx`), ficha prescrita (`RoutineEdit.jsx`) | detalhe, passando Instruções | Instruções |
| Aba Exercícios, lista, "Explorar músculos", exercício recém-criado | detalhe, sem argumento | Estatísticas ou Instruções |
| "Histórico" (`Workout.jsx`, `FocusView.jsx`), exercício no detalhe de um treino passado (`sheets.jsx`) | histórico, sem argumento | Histórico |
| Lista da visão Força (`Stats.jsx`), lista curta de Atividades | histórico, passando Estatísticas | Estatísticas |
| **Novo:** botão "Estatísticas" na configuração do exercício de uma rotina própria | histórico, passando Estatísticas | Estatísticas |

O botão "Histórico" que hoje existe dentro dos detalhes sai, porque vira aba.

### 3.1 Estatísticas

Na ordem da referência: **progresso** (título e seletor de período), **o gráfico**, **as fichas** do que ele mostra,
**uma frase** explicando a opção escolhida, **os recordes** e a calculadora de 1RM.

**Gráfico.** O período é o seletor de hoje e muda só o gráfico. Fichas roláveis, nesta ordem; só aparecem as que têm
dados, e abre na primeira delas. No cardio, abre em Minutos.

| Ficha | De onde vem |
|---|---|
| Volume total | **Nova:** volume da sessão. Só trabalho por reps; aquecimentos contam conforme o ajuste do perfil. Não aparece em máquina assistida |
| 1RM est. | Cartão de Atividades |
| Carga | É a "Melhor série" de hoje quando o gráfico mostra carga. Quando mostra reps, tempo ou velocidade (inclusive sustentação com peso), continua "Melhor série" |
| Reps | **Nova:** total de reps das séries de trabalho na sessão |
| Por série | Cartão de Atividades, com a legenda e a frase de onde você costuma cair |
| Reps máx | Cartão de Atividades (séries Max de pirâmide) |
| Minutos | Janela de histórico de hoje: minutos por sessão, só cardio (no cardio, "Melhor série" é a velocidade) |
| Esforço | Cartão de Atividades; a intensidade também continua marcada nos pontos de Carga |
| Peso corporal | Cartão de Atividades, com a escolha entre 1RM e melhor série e a frase do peso no período |

As quatro primeiras são as da referência; as demais o openGym já tem e não podem sumir. As frases são as de hoje,
mais duas novas, escritas por nós, para Volume total e Reps.

Menos de duas sessões no período: a frase de hoje, pedindo um período maior. Sem nenhuma sessão: uma linha dizendo
que ainda não há treinos, e a calculadora.

**Recordes**, de todo o histórico, cada um com a data e um botão de informação com uma linha de explicação: melhor
volume numa sessão, melhor 1RM estimado, maior carga e mais reps numa série. Conforme o tipo:

- Peso corporal nunca carregado: só mais reps numa série.
- Tempo: sustentação mais longa. Cardio: mais minutos numa sessão e maior velocidade, e 1RM e volume não aparecem.
- Máquina assistida: a "maior carga" é a menor ajuda; sem 1RM e sem melhor volume (o volume multiplica as reps pela
  ajuda, então premiaria quem usou **mais** ajuda).

Exercício registrado em mais de um modo segue o mais recente, como hoje. Recorde sem dado (1RM quando todas as séries
passam do limite de reps da fórmula, por exemplo) não aparece.

**Calculadora de 1RM**, como hoje (não aparece em cardio nem em máquina assistida).

### 3.2 Histórico

As sessões, da mais nova para a mais antiga: data, marca de PR, séries, volume, 1RM estimado. Mostra 10 e tem
"Mostrar mais" até a primeira (hoje são só as 10 últimas). Sem nenhuma, "Histórico vazio".

**"Registrar treino passado"**, no fim da lista e no estado vazio. Usa o fluxo que já existe no Histórico
(`logPastWorkoutSheet`), que passa a aceitar um exercício: a sessão começa como livre, já com ele. Com um treino em
andamento o botão não aparece. Ao continuar, a ficha fecha e abre a tela de treino.

### 3.3 Instruções

Nesta ordem: etiquetas de parte do corpo e equipamento (as de músculo saem, porque estão no cabeçalho); descrição;
passos, com o aviso de instruções em inglês; "Sugerir uma correção"; **"Músculos alvo"** (frente e costas,
principais na cor de destaque e secundários no mesmo tom mais fraco, sem os músculos com peso zero no catálogo, com
legenda dando os nomes); e os ajustes do openGym: apelidos, carga de discos e pilha de pesos, "o que o peso
significa" (halteres), editar e excluir (exercício próprio).

Os textos são os do catálogo do openGym; não criamos seções que ele não tem.

Sem nenhum músculo que o corpo desenhe (cardio sem secundários, exercício próprio sem músculo): sem diagrama. Exercício que não está mais no
catálogo (só o nome ficou no treino): a aba diz que não há instruções; Estatísticas e Histórico funcionam.

## 4. Atividades

O cartão "Progresso por exercício" passa a ter os **5 exercícios treinados mais recentemente**, cada um com nome, o
valor atual (o mesmo que o seletor de hoje mostra) e a data da última vez, e um botão para buscar entre todos os
exercícios já treinados. Tocar abre a ficha em Estatísticas. Sem nenhum treino, o cartão mostra só uma linha dizendo
que ainda não há dados. O lugar do cartão na tela não muda (ao lado de Esforço
no computador, coluna estreita quando está sozinho). O gráfico, os seletores e as últimas sessões saem de Atividades.

## 5. Diretório por músculo

O mapa com nomes, botão de girar, seleção múltipla e filtros já existe na aba Exercícios. Muda o seguinte:

- **Busca na tela do mapa.** Um campo acima do mapa. Sem músculo escolhido, digitar procura em todo o catálogo e
  os resultados **ocupam o lugar do mapa** (no celular o mapa enche a tela e esconderia o que viesse abaixo), e apagar
  o texto traz o mapa de volta. Com músculo escolhido, procura entre os dele, como hoje.
- **Cardio no mapa.** Um nome "Cardio" junto ao corpo, na frente e nas costas, que lista os exercícios de cardio e
  soma com os músculos escolhidos.
- **Lista ou cartões.** O botão de alternar aparece nos resultados e segue o ajuste que já existe (o padrão é
  cartões). Hoje a aba Exercícios força cartões; quem escolheu lista em outra tela passa a vê-la aqui também.
- **Um mapa só.** "Explorar músculos" (aberto por Atividades) e o "Por músculo" do seletor de exercícios passam a
  usar este. Quando abre num músculo, o corpo já vem virado para o lado em que ele aparece. O mapa antigo, com a
  lista de músculos e a contagem por músculo, sai.

O seletor continua abrindo na lista, como hoje (a referência abre no mapa; a lista é mais rápida para trocar um
exercício). No seletor, a busca e o mapa respeitam o que ele já esconde (exercícios próprios na visão do personal).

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
  são ajustados para as abas; os do mapa antigo passam para o mapa com nomes.

## 8. Fora

Visão do personal (etapa 7). Rota ou link direto para um exercício. Gravar a aba ou o gráfico escolhido (vale só
enquanto a janela está aberta). Mídia maior que 180 px. Mudar a tela em que o seletor de exercícios abre.
