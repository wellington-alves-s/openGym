# Etapa 9d: metas, painel e relatórios de nutrição

Data: 2026-12-27. Continua a [spec 9c](2026-12-27-etapa9c-diario-design.md) (diário) e a
[spec 9b](2026-12-27-etapa9b-alimentos-e-plano-design.md) (plano). O que não é dito aqui continua como nelas.

As decisões marcadas **(minha)** não foram discutidas; vale a pena conferir.

## 1. Objetivo

O aluno vê de relance quanto falta no dia e como foi a semana. O personal ajusta o plano olhando números,
sem abrir dia por dia.

## 2. O que entra

- Meta prescrita pelo personal, por cardápio: calorias, proteína, carboidrato, gordura e água.
- Ajuste da meta pelo aluno.
- Registro de água no diário.
- Painel do dia: o que falta, no diário e na Home.
- Relatórios por dia, semana e mês, para o aluno e para o personal.

## 3. Fora desta etapa

Meta por dia da semana (o cardápio faz esse papel); meta de calorias por refeição (o plano já mostra o
planejado de cada uma); cálculo automático de meta (peso, atividade, objetivo); lembretes de água; uma visão
do personal com **todos** os alunos lado a lado; meta de peso e gráfico de peso (já existem em Corpo); e o
que a 9c já excluiu (passos, calorias de exercício, sódio, açúcar, receitas, código de barras).

## 4. Abordagens

**Quem define a meta.** Só o personal (quem sai dele fica sem meta); só o aluno (a prescrição perde o
sentido); o personal prescreve e o aluno ajusta. **Escolhido pelo usuário: o último.**

**Qual vale quando há as duas.** A) o aluno acompanha o dia pela ajustada e o personal mede pela prescrita;
B) a ajustada vale para os dois (o aluno poderia melhorar a própria nota mexendo na meta).
**Escolhido: A.**

**Onde guardar a prescrita.** 1) dentro do plano alimentar, por cardápio: aproveita versões, entrega sem
internet, congelamento por cobrança e a cópia do cardápio em cada dia; mudar só a meta exige publicar.
2) fora do plano: vale na hora, mas pede armazenamento, sincronização e histórico novos. **Escolhido: 1.**

## 5. Desenho

### 5.1 Meta prescrita

Cada cardápio ganha um `goal` opcional: `{ kcal?, p?, c?, f?, water? }` (proteína, carboidrato e gordura em
gramas; água em ml). Campo ausente = sem meta; `0` é meta válida. Limites **(minha)**: kcal e água até
20000, macros até 2000. O servidor valida (hoje ignoraria o campo).

A meta que vale num cardápio, campo a campo **(minha)**:

- kcal, P, C, G: o do `goal`; se ausente e o cardápio tem alimentos, a soma deles;
- fibra: sempre a soma;
- água: só o do `goal`; sem ele não há meta de água.

No editor do plano, um bloco **Meta** por cardápio, com a soma do cardápio como sugestão em cada campo. Os
macros podem ser digitados em gramas ou em % das calorias (guardados em gramas) **(minha)**.

A aba Plano, a impressão/PDF, os modelos, duplicar cardápio, a prévia e a restauração de versões mostram ou
levam a meta junto.

**Publicar só com meta** **(minha)**: passa a valer publicar um plano sem nenhum alimento se algum cardápio
tiver meta. Cardápio sem refeições mostra no diário as cinco refeições padrão. Nesses dias nada conta como
"extra" nem entra na adesão.

### 5.2 Ajuste do aluno

No diário, **Ajustar meta** abre os mesmos cinco campos, preenchidos com o que está valendo. Só os campos
mudados são guardados; os outros seguem a prescrita. **Voltar à prescrita** apaga o ajuste.

- O ajuste é por cardápio (Treino, Descanso). Guarda o id e o nome; ao procurar, vale o id, senão o nome.
  Sem plano, há um ajuste "geral", que é a meta própria de quem não tem prescrição.
- **Nova prescrição derruba o ajuste** **(minha, proposta na conversa)**: o ajuste guarda os valores
  prescritos sobre os quais foi feito e só vale enquanto eles forem os mesmos (comparados arredondados).
  Corrigir um texto no plano não derruba; mudar um número da meta, ou a soma dos alimentos quando a meta vem
  dela, derruba. O aluno vê "O personal mudou a meta e seu ajuste saiu" até tocar em OK, que apaga o ajuste antigo.
- Hoje e amanhã usam o ajuste atual. **Dia passado com registro guarda o ajuste da época**, como já guarda o
  cardápio. Dia passado em branco segue o atual. Mudar o ajuste atualiza a cópia de hoje, se hoje já tem
  registro.

### 5.3 Água

Um total por dia, em ml, no diário: **+200**, **+500** e **editar total**. Vale a mudança mais nova
**(minha)**: dois aparelhos sem internet não somam um ao outro. Bebidas registradas como alimento não contam
como água.

Um dia só com água guarda também o cardápio e o ajuste, mas **não** conta como dia registrado nem entra em
média de calorias ou adesão.

### 5.4 Painel do dia

O cartão de totais do diário passa a mostrar o que falta:

```
Faltam 450 kcal                              [Ajustar meta]
1.350 de 1.800 · ajustada por você (prescrita 2.000)
Proteína      ████████░░░░   90 de 140 g
Carboidrato   ██████░░░░░░   95 de 180 g
Gordura       █████████░░░   42 de 55 g
Fibra 18 g
Água          1,2 de 2,5 L   [+200] [+500] [Editar]
```

Passando da meta: "Passou 120 kcal", sem tom de erro. Sem meta, mostra só o consumido. O cartão da Home
mostra o mesmo resumido: falta em kcal, três barras e a água.

### 5.5 Relatórios

Aluno: terceira aba em Plano alimentar, **Relatórios**. Personal: em cima da lista de dias, no Diário
alimentar do aluno. Os dois têm **Dia / Semana / Mês** com setas. A semana começa no dia configurado no app.

```
‹        21 – 27 dez        ›
[Dia] [Semana] [Mês]
Média de 5 dias registrados (hoje fora)
  1.780 de 2.000 kcal · P 132/140 · C 170/180 · G 60/55
[barras: kcal por dia, com a marca da meta de cada dia]
Refeições do plano: 18 de 20 (90%)
Calorias por refeição    Almoço 34% · Jantar 27% · ...
O que mais pesa  [Calorias ▾]   Arroz 1.240 · Frango 980 · ...
Água por dia             média 2,1 L
```

- Semana e mês: médias sobre os dias registrados, **sem hoje**, e dizem quantos são. A meta média é a média
  das metas desses mesmos dias. Água: média dos dias com água registrada.
- Dia: inclui hoje; calorias por refeição, macros em % contra a meta, o que mais pesa.
- Itens sem valores: o mesmo aviso de hoje ("não inclui itens sem valores").
- **O personal compara sempre com a prescrita.** Onde o aluno ajustou, aparece "aluno usa 1.800".
- Sem internet, o aluno alcança o mês atual e o anterior. Uma semana que cruza dois meses faz o personal
  carregar os dois (duas leituras auditadas).

### 5.6 Dados

- Plano: `menu.goal`, como acima. A cópia do cardápio no dia leva a meta.
- Mês do diário: `day.plan` ganha `goal?` (o ajuste daquele dia) e o dia ganha `water?: { at, ml }`.
- `foods.json` do diário ganha `goals`: o ajuste atual por cardápio, `{ at, name, goal, base }` ou apagado.
  Arquivos sem essa parte leem como vazios. Fica ali para reaproveitar cache, fila e envio. Até 50 ajustes
  guardados.
- Mudanças novas na fila: água, ajuste, e o `goal` na mudança de dia (que passa a existir também sem plano).
  Mesmas regras de "mais nova vale", limites, "não salvo" (com o nome certo: água ou meta) e aviso de não
  enviado.
- App novo com servidor antigo: as mudanças novas são recusadas e ficam como "não salvo" até o servidor
  atualizar. API e web sobem juntas.

### 5.7 Consentimento e privacidade

- O texto passa à **versão 4**. Refeições continuam valendo com a 3; água e ajuste exigem a 4. A meta
  prescrita é do próprio personal. Quem aceitou a 3 vê o cartão de confirmação citando só o que é novo.
- Sem a 4, o personal vê refeições e a meta prescrita, e a tela diz que o aluno não compartilha água nem
  ajustes (nunca que ele "segue a prescrita").
- O que sai para o personal continua montado campo a campo. A anotação segue sem sair. Nada de alimento,
  meta ou água em log, auditoria, notificação ou URL.
- Excluir conta apaga tudo com a pasta do diário. O CSV ganha, nos dias que têm, uma linha "Água" (quantidade
  em ml) e uma "Meta do aluno" (valores nas colunas de calorias e macros, água na quantidade).
- `CLAUDE.md`, `docs/SELF_HOSTING.md` e `openapi.yaml` acompanham.

## 6. Restrições

Sem dependência nova (os gráficos são SVG próprio). Nada do diário em `localStorage` nem no `useStore`.
Gravar o diário nunca pode impedir salvar um treino. Texto novo em todos os pacotes, traduzido em pt e
pt-BR, inglês nos outros. Funciona sem internet no que a 9c já funcionava. Cores e layout do openGym.

## 7. A cargo de quem implementar

Nomes de módulos, componentes de gráfico, desenho fino das telas dentro dos esboços, e a ordem das tarefas.
