# Etapa 10a: anamnese e questionários do personal

Data: 2026-12-28. Spec mestre: `2026-11-01-personal-aluno-design.md` (seção 6, "Avaliações").

A etapa 10 foi dividida em três: **10a** anamnese (este documento), **10b** avaliação física (dobras, medidas,
bioimpedância, frequência cardíaca, VO2máx) e **10c** neuromotora e postural. 10b e 10c têm specs próprias.

## Objetivo

O personal monta questionários, a começar por uma anamnese pronta para editar, e pede ao aluno que responda.
O aluno responde no app e envia. O personal lê as respostas, com data, na página do aluno.

As respostas são dados de saúde e são do aluno: só chegam ao personal quando o aluno envia, ele pode retirar o
envio e apagar, e elas entram na exportação dele.

## Fora do escopo

- O personal preencher ou corrigir respostas (nem em entrevista presencial). Observações vão nas notas privadas.
- O app interpretar respostas: nada de "apto" ou "não apto", pontuação, alerta ou sugestão. Ele só mostra.
- Enviar as respostas ao coach de IA.
- Envio automático quando o aluno entra, pedido que se repete sozinho, lembrete de pendência.
- Seções ou títulos entre perguntas, perguntas condicionais, anexos e fotos nas respostas.
- Editar as perguntas só para um aluno (edita-se o modelo), comparar respostas entre datas, exportação ou
  impressão pelo personal.
- Responder sem internet.

## Abordagens consideradas

- **A. Modelos de questionário (escolhida).** Vários modelos por personal, um deles enviado ao aluno. Atende
  perfis diferentes e o formato pode servir às listas da 10c. Mais telas.
- **B. Um formulário único por personal.** Menos telas, mas uma segunda versão obriga a reescrever a primeira, e
  passar a modelos depois é retrabalho.
- **C. PDF pelos arquivos da 9a.** Descartada: o aluno não responderia no app.

## Modelos (do personal)

Um modelo tem nome e uma lista ordenada de perguntas. Cada pergunta tem identificador, tipo, enunciado, marca de
obrigatória e, nos tipos de escolha, as opções.

| Tipo | Resposta |
|---|---|
| Texto | texto livre |
| Sim ou não | sim ou não; com "sim" aparece um campo opcional de detalhe |
| Escolha única | uma das opções |
| Múltipla escolha | uma ou mais opções |
| Número | um número |
| Data | uma data |

Limites: 30 modelos por personal; 60 perguntas por modelo; nome até 80 caracteres; enunciado até 200; 2 a 12
opções de até 80; texto da resposta até 2000; detalhe até 500. Um modelo precisa de nome e de ao menos uma
pergunta para ser salvo.

- Ficam em `DATA_DIR/trainers/<trainerId>/`, e somem com a conta do personal.
- Na página **Modelos**, ao lado de Treino e Nutrição, entra **Questionários**: criar, renomear, editar e apagar.
- **Novo** oferece "Em branco" ou "Anamnese" (modelo inicial abaixo). O texto do modelo inicial é criado no idioma
  em que o personal usa o app e passa a ser texto dele, que não muda se o idioma mudar.
- O editor permite adicionar, remover, reordenar (subir e descer) e editar perguntas, e salva num botão. Nada
  digitado se perde sem o personal ser avisado.
- Apagar ou editar um modelo não muda pedidos já feitos.

### Modelo inicial "Anamnese"

Texto próprio, não copiado de formulário existente. (ob.) = obrigatória.

1. Qual é o seu principal objetivo com o treino? Texto (ob.)
2. Que atividade física você pratica hoje, e com que frequência? Texto
3. Quantos dias por semana você consegue treinar? Número
4. Você tem ou já teve algum problema de coração, circulação ou pressão? Sim ou não (ob.)
5. Você já passou mal fazendo esforço (dor no peito, tontura, desmaio, muita falta de ar)? Sim ou não (ob.)
6. Você tem diabetes, asma, problema de tireoide ou outra condição de saúde? Sim ou não (ob.)
7. Você toma algum remédio com frequência? Sim ou não (ob.)
8. Você já fez alguma cirurgia? Sim ou não (ob.)
9. Você tem lesão ou dor em articulação, músculo ou coluna? Sim ou não (ob.)
10. Tem algum exercício ou movimento que você precisa evitar? Sim ou não (ob.)
11. Gestação ou parto nos últimos 12 meses? Escolha única: Não; Em gestação; Tive parto; Não se aplica
12. Você fuma? Sim ou não
13. Com que frequência você bebe álcool? Escolha única: Não bebo; De vez em quando; Toda semana; Quase todo dia
14. Quantas horas você dorme por noite, em média? Número
15. Como está o seu nível de estresse? Escolha única: Baixo; Médio; Alto
16. Como é a sua rotina de trabalho ou estudo? Escolha única: Mais sentado; Em pé ou andando; Esforço físico pesado
17. Há mais alguma coisa que eu deva saber? Texto

## Pedidos e respostas

Um **pedido** nasce quando o personal escolhe um modelo para um aluno ativo. Guarda uma **cópia** do nome e das
perguntas, o `trainerId`, a data do pedido e, depois, o rascunho ou as respostas.

| Situação | O personal vê | O aluno pode |
|---|---|---|
| Pendente | nome e data do pedido, nunca o rascunho | responder, salvar rascunho, enviar, apagar |
| Enviado | as respostas | ver, retirar o envio, apagar |
| Retirado (volta a pendente, com a data da retirada) | nome, data do pedido e "o aluno retirou o envio" | como em Pendente |
| Cancelado pelo personal | nada | ver o que escreveu, apagar |

- **Cancelar** (só um pedido não enviado): se o aluno não escreveu nada, o registro é apagado; senão fica com o
  aluno como cancelado. O personal vê o mesmo nos dois casos.
- **Apagar** pelo aluno remove o registro inteiro, também do que o personal vê. O personal não apaga respostas.
- Depois de enviado, para mudar uma resposta o aluno retira, edita e envia de novo (nova data de envio).
- Pedir outra vez cria outro registro, e o histórico fica por data.
- Limites: 5 pedidos pendentes e 50 registros por aluno para um mesmo personal. Cancelados não contam em
  nenhum dos dois (senão o limite revelaria que o aluno tinha escrito algo); retirados contam como pendentes, mas
  retirar sempre funciona, mesmo que passe de 5.
- Corridas: um rascunho que chega depois do envio é recusado e não muda o que foi enviado; enviar um pedido
  cancelado é recusado; se o personal cancela com o questionário aberto, o aluno é avisado e o texto continua na
  tela.

### Rascunho

Fica no servidor, salvo sozinho enquanto o aluno preenche, e invisível ao personal. A última gravação vale. Nada
das perguntas ou respostas vai para `useStore`, `localStorage` ou arquivo do aparelho: ficam na memória. Sem
conexão, o que está na tela continua lá e o app avisa que não salvou; se o app fechar nesse meio-tempo, perde-se
o que não foi salvo.

### Envio e consentimento

Ao tocar em Enviar, o app mostra: "{nome do personal} vai ver estas respostas. São informações sobre a sua saúde.
Você pode retirar o envio depois." O botão de confirmação envia as respostas que estão na tela, e o servidor só
aceita o envio com a confirmação, grava a data dela e confere as obrigatórias.

É um consentimento por envio, separado das chaves de compartilhamento: não depende delas, e o texto de
consentimento atual (versão 4) não muda. 10b decide o próprio consentimento, porque lá quem registra é o
personal; dela e de 10c se espera reaproveitar o lugar onde os dados ficam e a regra de acesso.

## Acesso, vínculo e exclusão

- As respostas ficam numa pasta por aluno, `DATA_DIR/forms/<studentId>/`, com um arquivo por pedido (salvar um
  rascunho não reescreve o resto), nunca na pasta do personal. Só um arquivo ausente se lê como vazio. Isso troca o que a seção 4.2 da spec mestre previa (avaliações no documento do personal), como já
  fizeram 9a e 9c.
- O personal só alcança registros com o seu `trainerId` de um aluno com vínculo ativo. O resto responde 404,
  como aluno desconhecido.
- **Desvincular:** o personal perde o acesso na hora. O aluno mantém tudo, mas pedidos pendentes não podem mais
  ser enviados. Um novo personal não vê os anteriores. O acesso se decide pelo `trainerId` do registro mais o
  vínculo ativo, como nos arquivos; hoje não há como refazer um vínculo, e esta etapa não cria esse fluxo.
- **Conta do personal apagada ou desativada:** vale como desvincular.
- **Conta do aluno apagada:** a pasta é apagada, com o modo personal ligado ou não.
- **`TRAINER_MODE` desligado:** as rotas não existem; o que está no disco fica.
- Bloqueio por cobrança e aluno marcado como inativo não mudam nada aqui.

## Privacidade

Respostas com `no-store`. Enunciados, respostas e nomes de modelo ou pedido nunca vão para log, auditoria,
notificação, URL ou rota de administrador. A auditoria registra o ato (pedir, cancelar, enviar, retirar, apagar,
ler pelo personal) com quem e sobre quem.

## Telas

**Personal**

- Página do aluno: cartão **Avaliações**, com "Enviar questionário" (escolhe um modelo; sem nenhum, leva a
  Modelos) e a lista por data. Pendente pode ser cancelado; enviado abre a leitura, em que pergunta opcional sem
  resposta aparece como "—". Para aluno que ainda não entrou, o cartão não oferece envio.
- Início do personal: cartão com os questionários respondidos nos últimos 7 dias (aluno, nome, data), que abre a
  leitura.

**Aluno**

- Início: aviso enquanto houver pedido pendente que ainda possa ser enviado, que abre o questionário.
- **Avaliações** (`/forms`): todos os registros do aluno, a partir de "Meu personal" e, como os arquivos, também
  quando não há mais personal. Cancelados e os que não podem mais ser enviados aparecem marcados, sem o botão
  Enviar, e podem ser vistos e apagados. "Retirar o envio" só aparece com o vínculo ativo com quem recebeu.
  10b e 10c acrescentam a esta tela.
- Preencher: uma página com as perguntas em ordem e Enviar no fim. Faltando obrigatória, o app leva até ela.

**Notificações:** ao pedir, o aluno recebe "Seu personal pediu que você responda um questionário"; ao enviar, o
personal recebe "{aluno} respondeu um questionário".

## Exportação

Botão na tela Avaliações do aluno gera um CSV de tudo o que há dele (questionário, data do pedido, data do envio,
pergunta, resposta), inclusive rascunhos. A mesma opção aparece na tela de excluir conta quando há registros, com
o aviso de que o backup de treinos não os inclui. Como no diário, o backup, a importação e o zerar dados não mexem
neles.

## Servidor

Módulos novos ao lado dos outros (regras puras e rotas), só com `TRAINER_MODE` ligado:

- personal: modelos (listar, criar, ler, salvar, apagar) e, por aluno, pedidos (listar, criar, ler, cancelar);
- aluno: listar, ler, salvar rascunho, enviar, retirar, apagar. Vale para conta com papel de aluno, com ou sem
  vínculo; enviar exige o personal do pedido.

Também: `openapi.yaml` e a página de API gerada, lista COPY do `Dockerfile`, textos novos em todos os pacotes de
idioma (traduzidos só em pt e pt-BR), `CLAUDE.md` e o texto de privacidade em `docs/SELF_HOSTING.md`.

## Testes

- Regras: limites e validação de modelo e resposta por tipo, obrigatórias, transições da tabela.
- Acesso: outro personal, ex-personal, pendente de aprovação, outro aluno e conta sem papel recebem a recusa; o
  personal nunca recebe rascunho.
- Vida: desvincular, apagar conta de aluno e de personal, modelo editado sem mudar pedido.
- Vazamento: nada de enunciado, resposta ou nome em auditoria e notificação.
- Telas: criar pelo modelo inicial, pedir, responder, enviar, ler, retirar, exportar; e uma passada no navegador.

## Fica a cargo de quem implementa

Nomes de rotas, arquivos e componentes; formato exato do JSON; como o Início do personal obtém as respostas
recentes; aparência dos cartões e do editor dentro do que o app já usa.
