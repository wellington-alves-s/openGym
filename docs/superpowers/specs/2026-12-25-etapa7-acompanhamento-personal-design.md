# Etapa 7: acompanhamento pelo personal

Spec mestra: [2026-11-01-personal-aluno-design.md](2026-11-01-personal-aluno-design.md), secções 4.5, 6 e 10.
Onde esta spec diz algo diferente da mestra (os níveis de engajamento), vale esta.

## 1. Para quê

O personal já monta e publica a ficha, mas não vê o que o aluno fez com ela. Nesta etapa o personal
passa a ver quem está treinando e quem está parando, abrir um aluno e ler os treinos e o corpo dele, e
receber um recado do aluno sobre o treino. O aluno continua dono dos próprios dados e controla o que
compartilha.

## 2. Objetivos

1. Em cada aluno, o personal vê Atividades, Histórico e Corpo como o aluno vê, só para leitura.
2. O personal vê a semana do aluno, há quanto tempo ele não treina, a média por semana e o nível de
   engajamento, e enxerga no Início e na lista quem precisa de atenção.
3. O aluno escreve um recado para o personal ao fim do treino.
4. O personal guarda anotações privadas sobre o aluno, inativa um aluno sem excluir, e os dois se falam
   pelo WhatsApp com um toque.

## 3. Fora desta etapa

Caixa de atualizações, grupos de alunos, percentuais mensais de retenção, lembrete de foto, aniversários,
resposta do personal ao recado, notificação de recado novo, exportação de dados do aluno pelo personal,
uso offline pelo personal, financeiro (etapa 8), dieta (etapa 9), avaliações (etapa 10).

## 4. O que não pode acontecer

- O personal receber nota do aluno, medida ou foto sem autorização, ou qualquer campo fora da lista da
  secção 6.
- Uma tela em modo leitura mostrar dados do personal como se fossem do aluno, ou gravar qualquer coisa.
- Dados de um aluno ficarem salvos no aparelho do personal.
- Mudar o comportamento de quem não usa o modo personal, ou as telas do próprio aluno além do recado, do
  botão de WhatsApp e dos textos de consentimento.
- Marca, imagem ou ilustração das referências no projeto.

## 5. Abordagens consideradas

| Abordagem | Como é | A favor | Contra |
|---|---|---|---|
| **A (escolhida)** | As telas e janelas recebem os dados e um aviso de só leitura | Cada leitura fica explícita e testável; botões de escrita somem | Mexe em telas que o aluno usa todo dia |
| B | Uma segunda loja de dados, só leitura, que as telas consultam | Muda menos código | Janelas abertas fora da tela e leituras diretas escapam sem aviso |
| C | Telas próprias para o personal | Nenhum risco para as telas do aluno | Duas cópias que se separam com o tempo, contra a decisão 29 da spec mestra |

Como as janelas (treino, exercício, calendário) são montadas na raiz do app e leem a loja global, um
contexto em volta da tela não as alcança. Por isso os dados são passados adiante a cada janela aberta.
Os dados do aluno nunca entram na loja global (`useStore`), que sincroniza o documento de quem está logado.

## 6. Recorte de dados (projeção)

Rota nova `GET /api/trainer/students/{id}/data`, só leitura, atrás da mesma guarda das rotas de ficha:
aluno de outro personal ou desconhecido responde 404; convidado ou desvinculado responde como as rotas de
ficha; conta desativada responde 404. Cada leitura é registrada na auditoria. A resposta sai com
`Cache-Control: no-store`.

O servidor **monta** a resposta campo a campo, em cada nível (documento, treino, exercício do treino,
série, rotina, exercício próprio). O que não está na lista não sai. O plano faz o inventário do que as três
telas, suas janelas e os cálculos que elas chamam leem, e coloca cada campo em um destes grupos:

| Grupo | Conteúdo |
|---|---|
| Sempre | treinos (datas, horários, exercícios, séries, cargas, esforço, tempos, recordes), peso corporal e peso-alvo, rotinas e semana, exercícios próprios (sem mídia), preferências que mudam números ou rótulos (unidade, fórmula de 1RM, contagem de aquecimento e afins), recado |
| Com **Medidas** | medidas, medidas personalizadas e quais estão ligadas, dobras, diâmetros, sexo, nascimento, altura |
| Com **Fotos** | fotos de progresso, fotos e vídeos dos treinos, mídia dos exercícios próprios |
| **Nunca** | notas de sessão, de exercício, de rotina, de dia e de corpo; frequência cardíaca; treino em andamento; todo o resto (lembretes, coach, cartões de academia, equipamentos, favoritos) |

A descrição de um exercício criado pelo aluno faz parte do exercício e vai junto com ele.

Dieta não tem dado nesta etapa. A resposta diz quais autorizações estão ligadas, para a tela distinguir
"o aluno não compartilha" de "o aluno não registrou".

O recado só sai para treinos a partir da data do vínculo, para um personal não ler o que foi escrito em
treinos anteriores a ele.

**Painel de administrador (a confirmar).** Hoje ele entrega a qualquer administrador os treinos, com as
notas, e o peso de qualquer conta, e o personal costuma ser o dono do servidor. Para conta de aluno,
vinculada ou não, nem a lista (`GET /api/admin/users`) nem o detalhe (`GET /api/admin/user`) enviam dado de
treino ou de peso: quantidade de treinos, último treino, treino em andamento, treinos, peso e rotinas. O
painel mostra para ela só os dados da conta. Contas sem papel não mudam. Quem tem acesso aos arquivos do
servidor continua podendo lê-los, como em qualquer instalação própria.

**Mídia:** rota nova `GET /api/trainer/students/{id}/media/{hash}`, com a mesma guarda, que exige a
autorização de Fotos e só serve um hash que a projeção daquele aluno referencia (incluindo o poster). No
aparelho do personal o arquivo fica só em memória, nunca no armazenamento local de mídia.

Revogar uma autorização ou desvincular vale no pedido seguinte.

## 7. Telas em modo leitura

A página do aluno passa a ter quatro abas: **Resumo**, **Atividades**, **Histórico**, **Corpo**.

- Os dados são buscados ao entrar no aluno, ficam em memória enquanto o personal está nas páginas dele e
  são descartados ao sair. Nada em `localStorage`, IndexedDB ou cache de service worker.
- Carregando, falha com "Tentar de novo" e aluno que deixou de existir (volta à lista) são estados
  previstos.
- Os números aparecem na unidade e na fórmula de 1RM do aluno; o idioma é o do personal.
- Exercícios próprios do aluno aparecem com nome e músculos certos. Ao sair, o índice de exercícios volta
  a ser só o do personal, mesmo que uma sincronização dele aconteça no meio.
- Atividades, Histórico e Corpo incluem a galeria de fotos (o "Ver tudo" de Corpo). Os atalhos de
  Atividades para o explorador de músculos e para o equilíbrio estrutural não aparecem; os cartões com os
  números continuam.
- Ficam ausentes (não desabilitados): registrar, check-in, registrar treino passado, editar e excluir,
  notas, anotar dia, meta de peso, gerenciar medidas, adicionar e apagar fotos, "Adicionar ao meu plano",
  editar exercício próprio, exportar, compartilhar, copiar, PDF e FIT.
- Continuam: trocar período e mês, abrir um treino, abrir um exercício (Estatísticas, Instruções,
  Histórico), pesquisar exercício, comparar fotos, ver os gráficos.
- Em Corpo, a aba de peso sempre aparece. Medidas, Avançado, IMC e fotos sem autorização mostram "O aluno
  não compartilha isto".
- Um treino com recado tem uma marca no Histórico, e o recado aparece no detalhe.

## 8. Resumo do aluno

De cima para baixo:

1. Cabeçalho: nome, nível, botão de WhatsApp.
2. **Semana:** sete marcas, começando no dia de início de semana do aluno: treinou, faltou (previsto, já
   passou, sem treino), previsto (hoje ou adiante) ou descanso. Treino em dia não previsto conta como
   treinou.
3. **Último treino há N dias** e **média por semana** (dias treinados nos últimos 28 dias dividido por 4,
   ou pelas semanas desde o vínculo, no mínimo 1).
4. **Recados recentes:** os cinco escritos por último, com a data do treino; tocar abre o treino.
5. **Anotações** privadas.
6. O cartão **Treino** que já existe (Editar plano, Publicar, Versões).
7. **Opções:** editar telefone, inativar ou reativar, desvincular.

Aluno convidado que ainda não entrou mantém a página atual, mais telefone e anotações; a linha dele na
lista passa a abrir a página (hoje só a de aluno ativo abre).

## 9. Engajamento

Regra única em um módulo puro e testado no cliente (`lib/engagement.js`), com os limites em um só lugar.
Não há tela para mudá-los.

**Dias previstos.** Para cada dia da janela, vale a versão publicada mais recente até aquele dia e, nela,
a fase que `phaseAt` indica. O dia é previsto se aquela fase tem rotina naquele dia da semana. Não há
dia previsto antes da primeira publicação, antes do vínculo, antes da data de início do programa nem
depois do fim dele. Programa sem data de início vale como em `phaseAt`: a primeira fase, sem fim.

**Aderência.** Janela de 28 dias que termina ontem, em quatro blocos de 7 dias. Em cada bloco contam
`min(dias treinados, dias previstos)`, para quem troca o dia da semana não ser punido. Aderência é a soma
do que contou dividida pela soma dos previstos. Sem dia previsto, não há aderência.

**Nível**, na primeira linha que servir (`D` é o número de dias desde o último treino ou desde o vínculo,
o que for mais recente, para ninguém entrar já como Abandono):

| Ordem | Nível | Condição |
|---|---|---|
| 1 | Abandono | `D` ≥ 30 |
| 2 | Em risco | `D` ≥ 14 |
| 3 | Recuperado | voltou nos últimos 14 dias depois de 14 dias ou mais parado |
| 4 | Novo | vínculo há menos de 14 dias, ou primeiro dia previsto há menos de 7 dias |
| 5 | Sem ficha | sem dia previsto na janela |
| 6 | Em risco | aderência abaixo de 40% |
| 7 | Engajado | aderência de 80% ou mais |
| 8 | Oscilando | o resto |

Novo e Sem ficha são estados neutros, fora das cinco contagens.

**Voltou** quer dizer: entre um dia treinado e o dia treinado seguinte passaram 14 dias ou mais, e esse
seguinte está nos últimos 14 dias e é posterior ao vínculo. O primeiro treino da vida não é volta. O treino
anterior à parada pode ser de antes do vínculo.

**Dados para a lista.** Rota `GET /api/trainer/engagement`: para cada aluno vinculado que o personal pode
acessar, a data do vínculo, os treinos dos últimos 90 dias (só data, início e fim), o treino mais recente
anterior a essa janela (para o último treino e para reconhecer uma volta), e o calendário de cada versão publicada (data de publicação, data de início, semanas e
dias da semana com rotina de cada fase). Nada de cargas nem exercícios. O servidor não calcula nível; o
cliente usa `phaseAt` e a mesma regra de dia do treino do resto do app.

## 10. Início e lista de alunos

- A barra do personal ganha **Início**, e o app do personal passa a abrir nele. Financeiro vem na etapa 8.
- **Início:** contagem por nível; tocar numa contagem abre a lista filtrada. Abaixo, os alunos em Abandono
  e Em risco, do mais parado ao menos, e os recados escritos nos últimos 7 dias. Sem alunos, convida a
  criar o primeiro.
- **Lista:** cada aluno vinculado mostra nível e último treino; filtros por nível e por Ativos ou Inativos.

A rota de engajamento também devolve os recados dos últimos 7 dias, para o Início não baixar os dados de
cada aluno.

## 11. Recado ao personal

- Campo "Recado para o personal" no resumo de fim de treino e no detalhe do treino no Histórico, só para
  aluno vinculado. Até 500 caracteres. Apagar o texto remove o recado.
- É um campo do próprio treino (`toTrainer`, com o texto e a hora em que foi escrito), então segue a
  sincronização por campo que já existe e entra no backup. Não entra em texto copiado, imagem, PDF ou FIT.
- O campo não aparece em treinos anteriores ao vínculo, que o personal não receberia.
- Editar ou substituir um treino salvo mantém o recado (o registro do treino é remontado campo a campo,
  como a nota da sessão).
- Separado da nota da sessão, que continua só do aluno.
- O personal não responde pelo app.

## 12. Anotações, inativar e WhatsApp

- **Anotações:** um texto livre por aluno, até 4000 caracteres, no armazenamento do personal, com revisão
  própria (duas abas não se sobrescrevem). Nenhuma rota do aluno o devolve. Depois de desvincular, o texto
  fica no registro do aluno para o personal. Excluir a conta do aluno apaga o texto em todo registro dele,
  também depois de desvinculado.
- **Inativar:** organização do personal. O aluno sai da lista padrão, do Início e das contagens, e aparece
  no filtro Inativos. O vínculo, a ficha no aparelho do aluno e o que o personal pode ver não mudam, e o
  aluno não é avisado. Para cortar o acesso existe Desvincular.
- **WhatsApp:** o botão abre `https://wa.me/<dígitos>`. Número com 10 ou 11 dígitos e sem `+` ganha o 55.
  - Personal para aluno: usa o telefone do aluno, agora editável na página dele.
  - Aluno para personal: na tela "Meu personal". O Perfil do personal ganha o campo "WhatsApp para
    alunos", com rota própria para gravar. Só o que for escrito ali é mostrado ao aluno; o telefone dado no
    cadastro de personal não é exposto.
  - Sem telefone, não há botão.

## 13. Consentimento

A tela de convite e "Meu personal" passam a dizer:

- o personal sempre vê os treinos e as rotinas, o peso corporal e a meta de peso, os exercícios criados
  pelo aluno e os recados;
- as notas do aluno não são compartilhadas;
- Medidas inclui sexo, nascimento e altura;
- Fotos inclui fotos e vídeos dos treinos.

**Quem já tinha consentido (a confirmar).** Os interruptores ligados antes deste texto valeram para algo
mais estreito. O consentimento passa a guardar a versão do texto aceito. Enquanto o aluno não confirmar o
texto novo (um cartão em "Meu personal"), sexo, nascimento, altura e a mídia de treinos e de exercícios
não saem; medidas e fotos de progresso seguem o interruptor. Convite aceito com o texto novo já conta como
confirmado.

## 14. Restrições

- Sem `TRAINER_MODE` as rotas novas não existem.
- Nenhuma dependência nova. A API não importa o frontend.
- Toda rota nova entra em `openapi.yaml`, e todo módulo novo da API no `COPY` do Dockerfile.
- Texto novo: `pt` e `pt-BR` traduzidos, os demais idiomas em inglês.
- `CLAUDE.md` descreve o que mudou ao fim da etapa.

## 15. Testes que a etapa precisa ter

- Projeção: nenhuma nota sai; cada grupo só com a autorização; campo desconhecido não sai; um documento
  com todos os campos conhecidos dá os mesmos totais, volume, 1RM e recordes na projeção e no original.
- Acesso: outro personal, desvinculado, desativado e hash não referenciado.
- Painel de administrador: conta de aluno não entrega treino nem peso na lista nem no detalhe; conta comum não
  muda.
- Engajamento: cada linha da tabela, troca de versão no meio da janela, programa sem data de início, fim do
  programa, dia trocado.
- Recado: sobrevive a editar e a substituir o treino, e à sincronização entre aparelhos.
- Consentimento antigo: os campos acrescentados não saem antes da confirmação.
- Modo leitura: com dados marcados na loja do personal, nada deles aparece; abrir telas e janelas não
  grava nada nem na loja nem em `localStorage`; nenhum controle de escrita na tela.
- As telas do aluno seguem passando nos testes atuais.

## 16. Fica com quem implementa

Disposição visual dentro do estilo do openGym, nomes de componentes, como os dados e o aviso de leitura
passam por telas e janelas, ordem das tarefas e o inventário de campos da secção 6.
