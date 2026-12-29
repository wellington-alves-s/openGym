# Etapa 10b: avaliação física feita pelo personal

Data: 2026-12-29. Spec mestre: `2026-11-01-personal-aluno-design.md` (seção 6, "Avaliações"). Vem depois da
10a (`2026-12-28-etapa10a-anamnese-design.md`) e usa as contas da 3b (`2026-11-11-etapa3b-avancado-design.md`).

Os itens marcados **(minha decisão)** não foram discutidos um a um; valem se ninguém os mudar na revisão.

## Objetivo

O personal avalia o aluno presencialmente e registra no app: dobras, circunferências, diâmetros ósseos,
bioimpedância, frequência cardíaca e VO2máx. O app calcula o que já sabe calcular. O aluno lê a avaliação, e os
números dela entram nos gráficos do Corpo, marcados como registrados pelo personal, para os dois acompanharem a
evolução.

São dados de saúde: o personal só registra com a autorização do aluno, e o aluno pode exportar e apagar.

## Fora do escopo

- Neuromotora, postural e fotos na avaliação (10c).
- Avaliação "online" (o aluno já registra medidas e fotos, que o personal vê) e protocolo personalizado.
- Outras fórmulas de gordura (Guedes, Faulkner, outras de Pollock) e outras de zona de frequência (Karvonen).
- Testes que calculam o VO2máx (Cooper e semelhantes): o valor é digitado.
- Três leituras por dobra com média: um valor por ponto, e o personal digita a média. **(minha decisão)**
- Tela de comparação entre duas avaliações: a evolução aparece nos gráficos.
- O aluno editar uma avaliação ou criar a sua. O que ele mede continua no Registrar, como hoje.
- Avaliar quem ainda não entrou no app, e o personal preencher sem internet.
- Levar os valores para cargas de peso corporal, sincronização de saúde do celular, coach ou MCP.

## Abordagens consideradas

**Como a avaliação se junta ao Corpo do aluno** (o usuário escolheu a primeira):

- **A. Ficha por data que também alimenta os gráficos (escolhida).** Um histórico visível só, sem o aluno alterar
  o que o personal mediu.
- **B. Ficha separada.** Mais simples, mas ficam duas evoluções de dobras que não se comparam.
- **C. Gravar no Corpo do aluno como registro dele.** O aluno poderia mudar o medido.

**Onde guardar**, dada a A: a ficha fica no servidor, em pasta do aluno, fora do documento sincronizado, e o app
junta as duas fontes só na hora de ler. Gravar no documento do aluno, pelo servidor ou pelo aparelho dele,
deixaria os valores editáveis e sujeitos a conflito de sincronização.

## A ficha

Uma avaliação tem data, o `trainerId`, situação (rascunho ou concluída), os dados usados nas contas, os valores e
uma observação para o aluno (até 2000 caracteres). Todo campo é opcional; concluir exige ao menos um valor
medido (o peso ou qualquer campo dos outros grupos; sexo, nascimento e altura não contam).

**Dados das contas** (cópia guardada na ficha, para o resultado não mudar depois): sexo, data de nascimento,
altura e peso. O app preenche sexo, nascimento e altura com o que o personal já pode ver do aluno e, senão, com
a avaliação anterior; o personal confere e corrige. O **peso começa vazio**, com o último conhecido como
sugestão: só o peso digitado entra nas contas e nos gráficos, para um peso antigo não virar medida nova.
**(minha decisão)**

| Grupo | Campos | Unidade | Faixa aceita |
|---|---|---|---|
| Dados | altura; peso | cm; kg | 50 a 260; 20 a 400 |
| Dobras | as 9 da 3b | mm | 1 a 80 |
| Circunferências | as mesmas de Medidas, sem os campos personalizados | cm | 1 a 300 |
| Diâmetros | os 4 da 3b | cm | 2 a 20 |
| Bioimpedância | gordura; massa muscular; água; gordura visceral (nível); metabolismo basal; massa óssea | %; kg; %; nível; kcal; kg | 2 a 70; 5 a 150; 20 a 80; 1 a 60; 500 a 5000; 0,5 a 10 |
| Coração | frequência de repouso; frequência máxima informada | bpm | 25 a 150; 100 a 230 |
| Aptidão | VO2máx | ml/kg/min | 5 a 100 |

Os campos da bioimpedância são os que a maioria dos aparelhos mostra. **(minha decisão)**

Tudo é guardado em kg, cm e mm; a tela mostra na unidade de quem olha, menos dobras (mm) e diâmetros (cm), como
na 3b. Uma ficha só, com as seções que se abrem, sem escolher protocolo antes: cada resultado aparece quando há o
que o calcule. **(minha decisão)**

**Uma avaliação por data, por aluno e por personal.** Criar outra na mesma data abre a existente; a de um personal
anterior não conta nem aparece. A data não pode ser futura. **(minha decisão)**

### Resultados

- Soma das dobras, gordura por Jackson e Pollock de 7 e de 3 dobras, composição (simples; avançada com punho e
  fêmur), IMC e faixa de peso ideal, pelas mesmas funções da 3b, só com os dados da própria ficha.
- **Frequência máxima:** `220 - idade`, marcada como estimativa; o personal pode informar outro valor, que passa a
  valer. Zonas em porcentagem da máxima: faixa ideal de 60% a 75% e limite de 90%. **(minha decisão: as
  porcentagens são fixas)**
- **VO2máx:** o valor digitado.

### Ciclo

| Situação | O personal | O aluno |
|---|---|---|
| Rascunho | vê, edita, conclui, apaga | não vê |
| Concluída | vê, corrige, apaga | vê, exporta, apaga |

- O rascunho salva sozinho. A correção de uma concluída **não**: vale quando o personal toca em **Salvar**, para
  o aluno não ver um valor pela metade. **(minha decisão)**
- Sem rede, o que foi digitado continua na tela e o app avisa; se o app fechar, perde-se
  o que não foi salvo.
- Duas telas abertas na mesma ficha: a segunda gravação recebe 409 e o personal decide.
- Corrigir uma concluída muda o que o aluno vê; a ficha mostra a data da última alteração.
- O personal pode apagar as suas (medida errada, aluno errado). **(minha decisão)**
- Apagar pelo aluno remove o registro inteiro, também do que o personal vê.
- Limite: 100 avaliações por aluno para um mesmo personal.

Os limites e faixas são conferidos no servidor e no app, com um teste que compara os dois.

## Autorização

- O texto de consentimento passa à **versão 5** e ganha uma chave **Avaliação física**, ao lado de Medidas, Fotos
  e Dieta, desligada até o aluno ligar: "Seu personal registra avaliações físicas suas: peso, altura, sexo, data
  de nascimento, dobras, medidas, bioimpedância e dados do coração e do condicionamento. Ele pode gerar e
  compartilhar um PDF delas. Você pode ler, exportar e apagar." A chave vale mesmo com Medidas desligada.
- Vale só com a chave ligada **e** o texto 5 aceito. Quem entra agora aceita no convite; quem já está vinculado
  recebe o cartão de confirmação em Meu personal, que passa a citar a novidade. Quem já confirmou o texto 4 não
  perde nada do que compartilha.
- Desligar a chave: o personal deixa de ver e de registrar avaliações; o aluno continua com as dele. A chave é a
  forma de retirar a autorização. **(minha decisão)**
- Um app desatualizado não conhece a chave nova: chave que não vem no pedido mantém o valor guardado, para ele
  não desligar a autorização sem querer nem ser recusado.
- Sem autorização, o cartão do personal diz que o aluno ainda não autorizou e onde ele liga. Nada é criado.

## Junto com o Corpo

Só **concluídas** entram, e só na tela do Corpo (abas Peso, Medidas e Avançado, do aluno e a visão que o personal
tem dele). A junção é feita na leitura: o que grava (Registrar, meta, importação, backup, CSV de treinos,
sincronização) usa sempre e só os dados do próprio aluno.

- **Tudo o que o Corpo mostra lê a mesma junção**, para a tela não ter dois "pesos atuais": valor atual e
  variação, distância da meta, ritmo semanal, "Todas as pesagens", histórico de medidas, IMC e gráficos.
  **(minha decisão)**
- Uma linha vinda do personal é identificada como tal; o aluno não a edita nem apaga ali, e tocar nela abre a
  avaliação. Os valores entram mesmo que o aluno não tenha ligado aquele campo.
- Sexo, nascimento e altura da ficha valem só para as contas daquela data; nunca trocam os do perfil.
- **Mesma data nas duas fontes:** aparece o valor do personal; o do aluno continua guardado e volta se a
  avaliação for apagada. Com duas avaliações na mesma data (personais diferentes), vale inteira a concluída por
  último, sem juntar campos das duas.
- **Avançado:** numa data em que a ficha tem dobras, toda a conta vem da ficha; nas outras, dos dados do aluno.
  Nunca se calcula com dobras das duas fontes.
- **Gordura pela bioimpedância** tem linha própria no gráfico de gordura do Avançado, e o cartão aparece também
  quando ela é o único dado de gordura. Não se mistura com as dobras nem com o campo "Gordura corporal" que o
  aluno digita.
- **Todo valor da ficha tem evolução:** massa muscular, água, gordura visceral, metabolismo basal, massa óssea,
  frequência de repouso e VO2máx aparecem na aba Medidas, num grupo "Avaliação", só quando há dado e só para
  leitura. **(minha decisão)**
- Na visão do personal, a junção só acontece onde o aluno compartilha Medidas. Sem isso o Corpo dele fica como
  hoje (o peso, que sempre é compartilhado, mostra só as pesagens do aluno) e as avaliações são lidas no cartão
  de avaliações.

## Acesso, vínculo e exclusão

- Uma pasta por aluno, `DATA_DIR/assessments/<studentId>/`, com um arquivo por avaliação, nunca na pasta do
  personal nem junto de `forms/`. Só um arquivo ausente se lê como vazio.
- O personal só alcança avaliações com o seu `trainerId`, de um aluno com vínculo ativo que autorize. O resto
  responde 404, como aluno desconhecido; só a lista de um aluno vinculado sem autorização diz que não há
  autorização (como no diário), para o cartão poder avisar.
- **Desvincular:** o personal perde o acesso na hora; o aluno mantém tudo (também nos gráficos). Um novo personal
  não vê as anteriores.
- **Conta do personal apagada ou desativada:** o app já encerra o vínculo nos dois casos, então vale como
  desvincular.
- **Rascunhos:** são apagados quando o vínculo termina (desvincular, ou personal apagado ou desativado), porque
  ninguém mais poderia ler, exportar ou apagar. Com a chave desligada ficam guardados, invisíveis.
  **(minha decisão)**
- **Conta do aluno apagada:** a pasta é apagada, com o modo personal ligado ou não.
- **`TRAINER_MODE` desligado:** as rotas não existem; o que está no disco fica.
- Bloqueio por cobrança e aluno marcado como inativo não mudam nada aqui.

## Sem internet

O aluno lê as avaliações e vê os gráficos sem rede: o app guarda uma cópia das concluídas por conta, fora do
documento sincronizado, como faz com o plano alimentar. A cópia nunca entra no backup nem é enviada de volta, é
conferida antes de ser lida e atualiza-se ao abrir o app e as telas do Corpo ou de avaliações. Um registro apagado
sai dela na hora; sair da conta, trocar de conta ou apagá-la limpa a cópia, como a do plano alimentar.
Desvincular **não** a limpa: as avaliações continuam do aluno. Do lado do personal, tudo fica só na memória.

## Privacidade

Respostas com `no-store`. Valores e observação nunca vão para log, auditoria, notificação, URL ou rota de
administrador. A auditoria registra o ato (criar, concluir, corrigir, apagar, ler pelo personal) com quem e sobre
quem.

## Telas

**Personal**

- Página do aluno, no cartão **Avaliações** que a 10a criou: **Nova avaliação física** e a lista por data, com os
  rascunhos marcados.
- Ficha: seções Dados, Dobras, Circunferências, Diâmetros, Bioimpedância, Coração e aptidão e Observação, com os
  resultados à vista e **Concluir** no fim. Faixa errada é apontada no campo.
- Ficha concluída: leitura, com **Corrigir**, **Apagar** e **PDF**.

**Aluno**

- **Avaliações** (`/forms`): as avaliações físicas entram na lista por data, ao lado dos questionários. Abre em
  leitura, com **PDF** e **Apagar**, também sem personal.
- Meu personal: a chave nova e o cartão de confirmação.
- Corpo: os pontos do personal nos gráficos, com a identificação.

**Notificação:** ao concluir pela primeira vez, o aluno recebe "Seu personal registrou uma avaliação". Correções
não notificam. **(minha decisão)**

## PDF e exportação

- **PDF** de uma avaliação concluída, com valores e resultados, para compartilhar, do jeito que o plano alimentar
  faz. Disponível ao aluno e ao personal; o texto do consentimento avisa. **(minha decisão)**
- **CSV** de todas as avaliações do aluno (data, campo, valor, unidade), junto do que a 10a já exporta, na tela
  Avaliações e na de excluir conta. Como no diário, backup, importação e zerar dados não mexem nelas.

## Servidor

Módulos novos ao lado dos outros (regras puras, armazenamento, rotas), só com `TRAINER_MODE` ligado:

- personal, por aluno: listar, criar, ler, salvar rascunho ou correção, concluir, apagar;
- aluno: listar as concluídas com o conteúdo, apagar. Vale para conta com papel de aluno, com ou sem vínculo.

Também: a chave e a versão 5 do consentimento (convite, Meu personal, `sharesOf`), `openapi.yaml` e a página de
API gerada, lista COPY do `Dockerfile`, textos novos em todos os pacotes de idioma (traduzidos só em pt e pt-BR),
`CLAUDE.md` e o texto de privacidade em `docs/SELF_HOSTING.md`.

## Testes

- Regras: faixas, campos, concluir sem valor, uma por data, frequência máxima e zonas.
- Junção (funções puras): mesma data, apagada, rascunho fora, dobras de uma fonte só, campo desligado, peso não
  digitado, unidade em lb e in, e que quem grava nunca recebe os valores do personal.
- Acesso: outro personal, ex-personal, aluno sem autorização (chave desligada ou texto antigo), outro aluno e
  conta sem papel recebem a recusa; o aluno nunca recebe rascunho.
- Vida: desvincular, apagar conta de aluno e de personal, sair da conta e trocar de conta sem sobrar valor.
- Vazamento: nada de valor ou observação em auditoria e notificação.
- Telas: criar, salvar, concluir, ler, ver no Corpo, exportar, apagar; e uma passada no navegador.

## Fica a cargo de quem implementa

Nomes de rotas, arquivos e componentes; formato exato do JSON; como o PDF reaproveita o do plano alimentar;
aparência da ficha dentro do que o app já usa.
