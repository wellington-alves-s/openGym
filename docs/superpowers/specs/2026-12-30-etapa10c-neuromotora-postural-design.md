# Etapa 10c: testes físicos e postura na avaliação do personal

Data: 2026-12-30. Spec mestre: `2026-11-01-personal-aluno-design.md` (seção 6, "Avaliações"). Estende a 10b
(`2026-12-29-etapa10b-avaliacao-fisica-design.md`): vale tudo o que está lá, salvo o que esta spec muda.

Os itens marcados **(minha decisão)** não foram discutidos um a um; valem se ninguém os mudar na revisão.

## Objetivo

O personal registra, na avaliação presencial, o resultado de testes físicos e o que observou na postura do aluno.
O aluno lê, exporta e apaga, e os dois acompanham a evolução.

## Fora do escopo

- Fotos na avaliação, de postura ou de corpo. O aluno já tem as fotos de progresso, que o personal vê quando
  compartilhadas. Isso substitui o "listas com notas e fotos" da spec mestre.
- Classificar os testes que não sejam o banco de Wells, até haver tabela completa conferida na fonte.
- PAR-Q como questionário pronto (etapa à parte, conferindo antes a licença do texto).
- Outras fórmulas de dobras (etapa própria depois).
- O aluno preencher a avaliação, modelos personalizados de avaliação, lixeira de excluídas e campo de objetivo.
- Potência calculada do salto vertical.
- Os testes de 1RM não entram em progressão, recordes nem estatísticas de treino.
- Uma biblioteca de testes do personal guardada à parte.

## Abordagens consideradas

**Onde ficam os testes e a postura** (o usuário escolheu a primeira):

- **A. Duas seções novas na avaliação física da 10b (escolhida).** Uma ficha por data; reaproveita rascunho,
  concluir, corrigir, PDF, exportação, cópia sem internet e os dados de sexo, idade e peso.
- **B. Fichas separadas para neuromotora e postural.** Listas por tipo, mas todo o ciclo se repete.
- **C. Cada teste salvo sozinho, com a sua data.** Rápido para um teste, mas gera muitos registros.

## A ficha

Entram duas seções, **Testes** e **Postura**, e dois campos soltos. Tudo é opcional.

- **Próxima avaliação:** uma data igual ou posterior à da ficha, que os dois veem. Sem notificação.
- **Meta de gordura:** percentual de 2 a 60.

**Concluir** passa a exigir ao menos um valor medido, um teste preenchido ou uma região de postura avaliada.
Data, meta, observação e dados das contas não contam. A conta é feita sobre a ficha **como vai ficar gravada**,
com as partes que o pedido não mandou.

### Testes

Cada resultado, inclusive cada 1RM e cada teste do personal, tem a sua **análise** (texto, até 300 caracteres)
**(minha decisão)**. Cada teste tem um "Como fazer" que abre no próprio teste, escrito
com palavras nossas. Um teste conta como preenchido quando tem o resultado.

| Teste | O que se registra | Faixa aceita |
|---|---|---|
| Flexibilidade (banco de Wells) | alcance em cm e o zero do banco: 23 ou 26 cm, sem escolha prévia e obrigatório com o alcance | 0 a 100 |
| Abdominal em 1 minuto | repetições | 0 a 200 |
| Flexão de braços | máximo de repetições corretas, sem tempo, e se foi com apoio nos joelhos | 0 a 300 |
| Impulsão horizontal | melhor salto, cm | 0 a 400 |
| Impulsão vertical | melhor salto, cm | 0 a 150 |
| 1RM (até 10 por ficha) | exercício, carga (kg) e repetições | carga 0,5 a 1000; 1 a 30 repetições |
| Teste do personal (até 10 por ficha) | nome (até 60), unidade (texto, até 12), valor | -100000 a 100000 |

As faixas, os limites e o "até 10" são **(minha decisão)**.

**1RM.** O exercício é escolhido no catálogo ou nos exercícios do personal, entre os que usam carga levantada
(fora cardio, por tempo e máquinas assistidas). A ficha guarda o **id e o nome**: a evolução é por id; um
exercício do catálogo aparece no idioma de quem lê, e o próprio do personal, que o aluno não tem, pelo nome
guardado. Um exercício só entra uma vez na mesma ficha. A estimativa usa a fórmula do perfil de quem registra e é
**guardada** com o nome da fórmula, para os dois verem o mesmo número. Com 1 repetição guarda-se a própria carga,
sem arredondar. Acima do limite que a fórmula aceita (`estimate1RM` devolve nada), aparecem só carga e
repetições. Com estimativa, a ficha mostra também as cargas de 50, 60, 70, 80 e 90%.

**Testes do personal.** Os nomes e unidades das fichas anteriores **deste personal** com o aluno aparecem para
adicionar com um toque. Mesmo nome e unidade formam a mesma evolução e não se repetem na mesma ficha. **(minha
decisão)**

### Classificação (só o banco de Wells)

Fonte: *CSEP-Health & Fitness Program's Health-Related Appraisal and Counseling*, 3ª ed., 2003, tabela 4-15 na
reprodução do ACSM. A tela e o PDF citam a fonte.

Valores para o **zero em 26 cm**; para o zero em 23 cm, subtrair 3 de cada limite. A categoria é a mais alta cujo
limite o valor alcança; abaixo de "Regular" é "Precisa melhorar".

| Sexo | Idade | Regular | Bom | Muito bom | Excelente |
|---|---|---|---|---|---|
| M | 20 a 29 | 25 | 30 | 34 | 40 |
| M | 30 a 39 | 23 | 28 | 33 | 38 |
| M | 40 a 49 | 18 | 24 | 29 | 35 |
| M | 50 a 59 | 16 | 24 | 28 | 35 |
| M | 60 a 69 | 15 | 20 | 25 | 33 |
| F | 20 a 29 | 28 | 33 | 37 | 41 |
| F | 30 a 39 | 27 | 32 | 36 | 41 |
| F | 40 a 49 | 25 | 30 | 34 | 38 |
| F | 50 a 59 | 25 | 30 | 33 | 39 |
| F | 60 a 69 | 23 | 27 | 31 | 35 |

A reprodução consultada repete um número na fronteira entre "Regular" e "Bom" (29 nas duas, para homens de 20 a
29). "Bom" começa um acima do fim de "Regular", como nas outras fronteiras da mesma tabela.

Sem sexo, sem data de nascimento ou fora de 20 a 69 anos, aparece só o valor, com o motivo. A idade é a da data
da ficha. A classificação é calculada na leitura e não é guardada.

No teste, aparece a linha da tabela para o sexo e a idade do aluno, e a tabela completa abre com um toque. Os
outros testes não mostram tabela.

### Postura

É **observação, não diagnóstico**, e a seção diz isso. Cada região tem três estados: **não avaliada** (começa
assim), **sem desvio** ou **com desvios** marcados, e uma nota (até 500 caracteres). Os desvios com lado pedem
esquerdo, direito ou ambos. **(minha decisão: a lista)**

| Região | Desvios (com lado, marcados com *) |
|---|---|
| Cabeça e pescoço | anteriorizada; inclinada*; rodada* |
| Ombros e escápulas | protusos; ombro elevado*; escápula alada* |
| Coluna | hiperlordose cervical; retificação cervical; hipercifose torácica; retificação torácica; hiperlordose lombar; retificação lombar; desvio lateral* (lado da convexidade) |
| Quadril | anteversão; retroversão; inclinação lateral* (lado mais alto); rotação* |
| Joelhos | valgo*; varo*; hiperestendido*; semiflexionado* |
| Pés | plano*; cavo*; pronado*; supinado*; abduzido*; aduzido* |

Não convivem: "sem desvio" com qualquer desvio; no mesmo segmento, retificação com hiperlordose ou hipercifose;
anteversão com retroversão; e, **no mesmo lado**, valgo com varo, hiperestendido com semiflexionado, plano com
cavo, pronado com supinado e abduzido com aduzido ("ambos" conta nos dois lados; valgo à esquerda com varo à
direita vale). **(minha decisão)**

## Autorização

- O texto de consentimento passa à **versão 6**. A chave continua a mesma, **Avaliação física**, e o texto dela
  passa a citar testes físicos (flexibilidade, resistência, salto, força) e observações de postura.
- Testes e Postura exigem a chave ligada **e** o texto 6. Com o texto 5, tudo da 10b segue igual; as duas seções
  aparecem avisando que o aluno ainda não aceitou o texto novo, o app **não as manda no pedido** (ausente mantém,
  vazio apagaria) e o servidor recusa conteúdo nelas.
- Um app antigo do aluno pode regravar o consentimento como texto 5 depois do 6. Sem o texto 6, **nenhuma resposta
  ao personal traz testes nem postura**, inclusive a de conflito (409). O que está guardado fica, e o aluno continua
  vendo.
- Próxima avaliação e meta de gordura não exigem o texto novo. **(minha decisão)**
- Meu personal cita a novidade a quem ainda não aceitou.

## App e servidor de versões diferentes

**Servidor antigo com app novo:** ele ignoraria as partes novas e responderia que salvou. A lista de avaliações do
personal passa a dizer que o servidor as aceita; sem isso, o app não mostra Testes, Postura, próxima avaliação nem
meta.

Um app antigo que salva ou corrige uma ficha não manda as partes novas. **Parte nova ausente no pedido mantém o
que está guardado; presente e vazia apaga.** Vale para testes, postura, próxima avaliação e meta. Por isso elas
ficam em campos próprios da ficha, fora de `values`. Um app antigo do aluno mostra a ficha sem as partes novas.
Se um app antigo muda a data da ficha para depois da próxima avaliação guardada, ela é apagada; uma data inválida
enviada de propósito é recusada no campo. **(minha decisão)**

## Evolução, leitura, PDF e exportação

- No Corpo, aba Medidas, grupo **Avaliação**: cada teste com valor, o 1RM estimado de cada exercício e cada teste
  do personal ganham o seu gráfico, só com fichas concluídas, só para leitura, nas mesmas condições de
  compartilhamento da 10b. Postura não vira gráfico. O gráfico do Wells é todo no **zero em 26 cm** (soma 3 aos
  medidos no de 23) e diz isso; a ficha mostra o valor como foi medido. Flexões com e sem apoio nos joelhos são duas
  evoluções. **(minha decisão)**
- A ficha concluída mostra as seções preenchidas; a lista mostra a próxima avaliação da mais recente.
- PDF e CSV ganham testes (com análise e classificação), postura, próxima avaliação e meta.
- A cópia do aluno sem internet inclui as partes novas, no mesmo lugar de hoje; o limite curto das análises é o
  que a mantém pequena. **(minha decisão)**

## Privacidade e exclusão

Como na 10b: a ficha inteira fica na pasta do aluno, nada dela vai para log, auditoria, notificação ou URL, e
apagar a ficha, desvincular (rascunhos) e apagar a conta já a alcançam. O texto de privacidade de
`docs/SELF_HOSTING.md` passa a citar testes e postura.

## Testes

- Regras, iguais no servidor e no app: faixas, limites, três estados da postura, combinações proibidas, concluir
  só com teste ou só com postura.
- Classificação: cada linha da tabela nas fronteiras, zero em 23 cm, decimais, idade e sexo fora.
- 1RM: uma repetição, acima do limite, fórmula guardada diferente da do perfil de quem lê.
- App antigo: salvar e corrigir sem as partes novas as mantém; enviar vazio apaga.
- Autorização: texto 5 não perde nada da 10b e não aceita testes nem postura.
- Telas: preencher, concluir, corrigir, ler como aluno, ver no Corpo, PDF, CSV; e uma passada no navegador.

## Fica a cargo de quem implementa

Formato exato do JSON dentro das regras acima, nomes de arquivos e componentes, a redação dos "Como fazer" e a
aparência das seções dentro do que o app já usa. Textos novos em todos os pacotes de idioma, traduzidos só em pt
e pt-BR.
