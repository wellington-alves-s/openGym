# Etapa 11: agenda do personal

Data: 2026-12-31. Spec mestre: `2026-11-01-personal-aluno-design.md` (seção 10, etapa 11).

Os itens marcados **(minha decisão)** não foram discutidos um a um; valem se ninguém os mudar na revisão.

## Objetivo

O personal organiza os atendimentos presenciais com dia e hora marcados. O aluno vê os dele e é avisado quando
algo muda e na véspera. Vem antes de colocar o app no ar e validar no celular.

## Fora do escopo

- O aluno confirmar presença, pedir, marcar ou remarcar horário.
- Disponibilidade do personal, lista de espera, turmas e grupos de alunos.
- Pacotes de aulas e qualquer efeito da agenda na cobrança.
- Google Agenda, arquivo `.ics` e outros calendários.
- Ligação com os dias de treino do programa prescrito.
- Local e observação no horário **(minha decisão)**.
- Aviso ao próprio personal (ele vê o cartão do dia) **(minha decisão)**.
- Fuso diferente do aluno: a hora mostrada é a do relógio do personal, porque o atendimento é presencial.
- O personal usar a agenda sem internet, como o resto das telas dele.

## Abordagens consideradas

**O que o aluno faz** (o usuário escolheu a primeira):

- **A. Só vê (escolhida).** Vê os próximos atendimentos e recebe aviso.
- **B. Confirma presença.** O personal sabe antes quem vem; um passo a mais para o aluno.
- **C. Pede ou remarca horário.** Exige disponibilidade, aprovação e conflitos.

**Como guardar a repetição** **(minha decisão)**:

- **A. Uma série mais as exceções por dia, calculada no servidor (escolhida).** Guarda pouco, não tem prazo de
  validade e a regra existe num lugar só: o app recebe as ocorrências prontas.
- **B. Gravar cada ocorrência algumas semanas à frente.** Leitura simples, mas "este e os próximos" reescreve muitos
  registros e algo precisa estender o horizonte.

## O que se marca

| Tipo | Com | Situações |
|---|---|---|
| Atendimento | um aluno | feito, faltou, cancelado |
| Avaliação | um aluno | feito, faltou, cancelado |
| Compromisso | ninguém, só um título (até 80 caracteres) | cancelado |

Cada horário tem data, hora de início e duração (15 a 480 minutos, 60 por padrão), sem passar da meia-noite.
Data e hora são as do relógio do personal (`YYYY-MM-DD` e `HH:MM`), nunca um instante em UTC.

Aluno é qualquer ficha **convidada ou ativa** que não esteja inativa. Não precisa já ter entrado no app.

### Repetição

- Semanal, num ou mais dias da semana, a partir de uma data, com fim opcional.
- Num horário que se repete há duas ações de mudança: **só este** (muda data, hora ou duração daquele dia) e **este
  e os próximos** (a série antiga acaba na véspera e começa uma nova).
- Duas de cancelamento: **cancelar só este** (continua na agenda, riscado) e **encerrar a partir deste**.
- "Este e os próximos" e "encerrar" só valem de hoje em diante; o passado não muda **(minha decisão)**.
- Ao mudar "este e os próximos", as marcas (feito, faltou, cancelado) passam para a série nova nos dias que ela
  ainda tiver; as mudanças de data e hora de um dia só são descartadas **(minha decisão)**.
- Um horário sem repetição pode ser editado, cancelado ou apagado. Ele não vira série, e uma série só muda por
  "só este" ou "este e os próximos".
- O aluno e o tipo são escolhidos ao marcar e **não mudam**. Para trocar, cancele ou encerre e marque outro
  **(minha decisão)**.

Feito e faltou aparecem só para horários de hoje ou de antes, e podem ser desfeitos.

Horários que se sobrepõem (cancelados não contam; terminar na hora em que o outro começa não é sobrepor) ganham
uma marca na lista e um aviso ao salvar. **Nunca bloqueiam.**

## Telas

**Personal**

- **Início:** um cartão "Hoje", sempre presente (é a entrada da agenda, a barra de baixo não ganha aba), com os
  horários do dia, os botões feito e faltou, e "Abrir agenda". Ele aparece mesmo com a tela carregando, sem alunos
  ou com falha nos dados deles; se a agenda não carregar, mostra o erro e "Tentar de novo".
- **Agenda (`/agenda`):** uma semana por vez, agrupada por dia, com anterior, próxima, "Hoje" e ir para uma data.
  Botão para marcar; tocar num horário abre as ações.
- **Página do aluno:** botão "Agendar", que abre o formulário com o aluno escolhido.

**Aluno**

- **Início:** um cartão com o próximo horário não cancelado, só quando há algum.
- **Agenda (`/agenda`):** os próximos 60 dias em lista; cancelados aparecem riscados. Também se abre por um botão
  em "Meu personal".

### Próxima avaliação

A data "próxima avaliação" da ficha (10c) aparece na agenda, naquele dia, como lembrete só de leitura, com o botão
"Marcar horário". Conta a ficha concluída mais recente (pela data) daquele personal, só com a parte Avaliações
compartilhada. O lembrete some quando há um horário de avaliação não cancelado para o aluno com data depois da
ficha **(minha decisão)**. Nada é marcado sozinho, e o aluno não vê o lembrete na agenda (já vê a data na ficha).

## Avisos

Notificação web, como os outros avisos do app (os apps nativos só mostram ao abrir).

- **Mudança:** ao marcar, mudar data, hora ou duração, cancelar, descancelar, encerrar ou apagar, quando atinge um
  horário de hoje em diante. Marcar feito ou faltou não avisa. Uma série gera um aviso só, e um novo substitui o
  anterior no aparelho.
- **Pausa ou desvínculo:** quando o personal marca o aluno como inativo ou desfaz o vínculo e há horários não
  cancelados depois de hoje, o aluno recebe **um** aviso de mudança, para não aparecer num horário que sumiu. Quando é
  o próprio aluno que sai, não há aviso.
- **Véspera:** entre 18h e 21h no fuso do personal, um por aluno por data, com a hora do primeiro horário **não
  cancelado** do dia seguinte. Se estiverem todos cancelados, não há aviso. O envio fica registrado em disco, para não repetir depois de reiniciar o servidor **(minha decisão)**.

O texto leva o nome do personal e, na véspera, a hora. Nunca o nome de outro aluno nem o título de um compromisso.
O fuso vem do aparelho do personal em cada gravação.

## Dados

Um arquivo por personal, `DATA_DIR/trainers/<trainerId>/agenda.json`: os horários (com suas exceções por dia), as
pausas de cada aluno, o fuso e os avisos de véspera já enviados. Só arquivo ausente conta como vazio. Sem `await` entre ler e gravar. Cada
rota muda um horário só, e as exceções têm rota própria, então gravar a série não apaga a marca feita em outro
aparelho (a última gravação de cada item vale; não há revisão nem 409) **(minha decisão)**.

Limites **(minha decisão)**: 2000 horários por personal, 1000 exceções por horário, consulta de até 62 dias.

### Rotas (só com `TRAINER_MODE`)

| Rota | Faz |
|---|---|
| `GET /api/trainer/agenda?from&to` | ocorrências do período, com a marca de sobreposição, e os lembretes de avaliação |
| `PUT /api/trainer/agenda/{id}` | cria ou edita; com `from`, muda "este e os próximos" |
| `PUT /api/trainer/agenda/{id}/on/{date}` | marca ou muda um dia só |
| `DELETE /api/trainer/agenda/{id}` | apaga um horário sem repetição; com `from`, encerra a série |
| `GET /api/student/agenda` | os horários do próprio aluno, de hoje a 60 dias |

A resposta ao aluno é montada campo a campo: data, hora, duração, tipo e se está cancelado, mais o nome do
personal. Nunca id de outro aluno, título, compromisso pessoal, feito ou faltou.

Acesso negado responde 404, como aluno desconhecido; personal aguardando aprovação, 403. Nada da agenda é
auditado, e título e nome não vão para o log.

Não há texto de consentimento novo: quem escreve é o personal e nenhum dado novo do aluno sai dele. A agenda não
depende das chaves de compartilhamento (só o lembrete de avaliação depende).

### Quando o vínculo muda

| Acontece | Efeito |
|---|---|
| Aluno marcado inativo | a pausa vai do dia seguinte à véspera da reativação. Os horários desses dias não aparecem para ninguém, nem depois, como na cobrança, e não há avisos. Ao reativar, as séries voltam daquele dia em diante; um horário sem repetição que caía na pausa não volta **(minha decisão)** |
| Vínculo desfeito | as séries acabam hoje e os horários depois de hoje são apagados; o passado fica com o personal |
| Ficha apagada (nunca entrou) | os horários do aluno são apagados |
| Conta do aluno apagada | tudo dele sai da agenda de todos, com o modo ligado ou não |
| Conta do personal apagada ou modo de personal retirado | a pasta do personal já leva o arquivo; no segundo caso vale "vínculo desfeito" |
| Cobrança bloqueada | a agenda continua visível |

### No aparelho do aluno

Uma cópia por conta em `localStorage`, para ver sem internet, atualizada ao abrir o app e ao voltar para ele. Sai ao
fazer logout, trocar de conta, apagar a conta, sair do personal e quando o servidor disser que não há mais vínculo.
Nunca em `useStore`, IndexedDB ou backup. No personal, tudo fica só na memória.

## Testes

- **Regras puras (API):** ocorrências de uma série no período (início, fim, dia movido para dentro e para fora do
  período), "este e os próximos", encerrar, pausa e reativação, sobreposição, corte no desvínculo, limites e valores recusados.
- **Rotas:** outro personal e id hostil respondem 404; o aluno só recebe os campos listados e só os dele; inativo,
  desvínculo e exclusão de conta; aviso de véspera na janela, uma vez só, no fuso do personal.
- **App:** semana na tela do personal, ações de um horário que se repete, lista do aluno sem internet, limpeza da
  cópia nos casos acima.

## Para quem constrói

Os nomes de arquivos, a forma exata do JSON e o desenho das telas ficam livres, seguindo o que já existe: regras em
`api/agenda.js` com rotas e arquivo como o caixa (`cashbook*.js`), a cópia do aluno como a das avaliações
(`lib/assessment-cache.js` e `assessment-sync.js`), textos novos traduzidos em pt e pt-BR e em inglês nos demais,
`openapi.yaml`, `Dockerfile` e `CLAUDE.md` atualizados.
