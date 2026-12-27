# Etapa 9c: diário alimentar do aluno

Data: 2026-12-27. Parte da spec mestre `2026-11-01-personal-aluno-design.md`; depende da 9b (`2026-12-27-etapa9b-alimentos-e-plano-design.md`).

## 1. Intenção

O aluno segue o plano alimentar que o personal publicou e registra o que comeu de verdade. O aluno acompanha o próprio dia; o personal vê o que foi comido e ajusta o plano.

## 2. O que entra

- Diário por dia, para o aluno: marcar refeições do plano, registrar alimentos fora dele, pular.
- Alimentos próprios do aluno e recentes.
- Totais do dia comparados com o cardápio.
- Copiar uma refeição de outro dia.
- Funciona sem internet.
- Consentimento "Dieta" passa a valer para o diário; o personal vê cada refeição com os alimentos.
- Exportação em CSV e exclusão junto com a conta.

## 3. Fora desta etapa

Código de barras e bases externas; micronutrientes além de fibra; açúcar, sódio e colesterol; receitas e refeições salvas; passos e calorias de exercício; foto por refeição; recado ao personal pelo diário; lembretes e notificações; o personal editar o diário; diário para quem nunca foi aluno; cardápio por dia da semana.

Metas próprias, água, gráficos e relatórios ficam para a 9d.

## 4. Restrições

- Sem dependência nova, na API ou no app.
- Dado de saúde (LGPD): consentimento explícito, exportação, exclusão. Nunca em log, auditoria, notificação, URL ou rota de administrador.
- Texto novo traduzido em pt e pt-BR; os outros idiomas ficam em inglês.
- Só com `TRAINER_MODE` ligado. Com ele desligado, as rotas não existem e os dados continuam no disco.

## 5. Abordagens

**A. Dentro do documento que sincroniza** (o que a spec mestre previa). Reaproveita offline, backup e exclusão. Mas o documento tem teto de 5 MB, dividido com os treinos: um item ocupa cerca de 195 bytes, 20 por dia dão 1,4 MB por ano. Ao estourar, os treinos também param de sincronizar.

**B. Guardado à parte, um arquivo por mês por aluno.** Mais código novo (sincronização, cache, exportação, exclusão), sem teto que afete os treinos.

**C. Meses recentes no documento, o resto arquivado.** Soma o trabalho das duas. Descartada.

**Escolhida: B** (decisão do usuário). Substitui, para o diário, o "check-in no documento do aluno" da spec mestre §6.

## 6. Desenho

### 6.1 A tela do aluno

A tela do plano alimentar (`/diet`) ganha duas abas, **Diário** e **Plano**; abre no Diário. O Plano é a tela de hoje, sem mudança, e é o que o botão "Plano alimentar" de Meu personal abre. Na Home, um cartão com o dia (refeições registradas e calorias, com a meta do cardápio quando houver) **substitui o aviso de plano atual** e abre o diário, mesmo sem plano publicado. Aparece para o aluno vinculado e para o desvinculado que já tem diário.

O Diário mostra um dia, com setas para dias anteriores e o próximo (até amanhã):

```
‹        Hoje        ›
[Dia de treino] [Descanso]          <- cardápio do dia
1.240 de 2.000 kcal
P 98/150  C 110/200  G 40/60  Fibra 18/30

Café da manhã · 07:00          420 kcal
  Ovo, 2 unidades
  Pão integral, 50 g
  [como no plano]

Almoço · 12:00                  plano: 650 kcal
  [Comi como no plano]  [Editar]  [Pulei]

+ Outra refeição
```

Em cada refeição do plano ainda não registrada:

- **Comi como no plano:** um toque copia os itens do plano.
- **Editar:** abre a refeição já preenchida com o plano; o aluno troca um item por uma substituição prevista, muda a quantidade, tira ou acrescenta.
- **Pulei.**

Uma refeição registrada pode ser editada, ter uma anotação (só do aluno) ou ser desmarcada. Em qualquer refeição há "Copiar de outro dia" (escolhe a data; copia os itens daquela refeição).

Uma refeição conta como **como no plano** quando foi registrada pelo botão, ou pelo Editar só trocando itens por substituições previstas. Mudar quantidade, tirar, acrescentar ou copiar de outro dia faz dela **com mudanças**. Salvar o Editar sem nenhum item é desmarcar.

Sem plano publicado, o diário mostra Café da manhã, Lanche da manhã, Almoço, Lanche da tarde e Jantar, com totais sem comparação.

Itens de texto livre do plano sem valores entram na refeição, e o total avisa que não os inclui, como na tela do plano.

### 6.2 Cardápio do dia e histórico

Publicar um plano novo não pode reescrever o passado. No primeiro registro de um dia, o diário guarda junto dele uma cópia do cardápio escolhido (nomes, horários, itens e substituições; sem as notas do personal). Um dia **com registro** é aquele com ao menos uma refeição não apagada.

- **Dia sem registro:** mostra o plano atual, no cardápio usado no último dia registrado (senão, o primeiro).
- **Hoje** segue o plano atual, mesmo já tendo registro: se o personal publica ao meio-dia, a tela passa a mostrar o plano novo, casando as refeições registradas pelo nome, e a cópia é trocada no próximo registro. O cardápio é o de mesmo nome (senão, o primeiro).
- **Dia passado** fica com a sua cópia para sempre, inclusive para "comi como no plano" numa refeição ainda em branco. Nele só dá para trocar de cardápio enquanto a cópia é da publicação que ainda está valendo. Dia passado registrado sem plano continua sem plano.
- **Trocar o cardápio** mantém o que foi registrado. A refeição registrada ocupa a do novo cardápio de mesmo nome; sem par, aparece como refeição extra. "Como no plano" é recalculado contra o cardápio novo (quando o personal republica, fica como estava).

### 6.3 Alimentos

A busca oferece, nesta ordem: recentes (os últimos 30 usados, tirados dos meses no aparelho), os alimentos do plano atual, os do aluno e a tabela TACO. O banco de alimentos do personal não fica exposto.

O aluno cria alimentos próprios (valores por 100 g ou 100 ml, com o cálculo a partir do rótulo) e medidas caseiras, com os mesmos formulários e regras da 9b. Até 200 alimentos e 10 medidas por alimento.

### 6.4 Dados e sincronização

No servidor, numa pasta do próprio aluno (como os arquivos da 9a, nunca sob o personal):

```
DATA_DIR/diary/<studentId>/2026-12.json   { days, plans }
DATA_DIR/diary/<studentId>/foods.json     { foods, measures }
```

```
days['2026-12-27'] = { plan: { at, ref } | null, meals: { <slot>: entry } }
plans[<ref>]       = cópia do cardápio
entry              = { at, gone: true }
                   | { at, name, time, skipped, asPlanned, items: [...], note }
```

- `slot` é o nome da refeição normalizado, com `#2`, `#3` se o cardápio repetir o nome; refeição extra do aluno recebe um id aleatório.
- `items` têm o mesmo formato dos itens do plano (cópias, nunca referências).
- `ref` identifica a publicação (versão, data de publicação e cardápio), para duas versões de mesmo número nunca se misturarem.

A unidade de gravação é **uma refeição de um dia** (também: o cardápio de um dia, um alimento, as medidas de um alimento). Em cada uma vale a edição com o `at` mais recente; apagar deixa a marca `gone`, para não voltar. Não há conflito de revisão.

- Uma edição nova usa `max(agora, at conhecido + 1)`, para um aparelho com relógio atrasado não perder a própria edição.
- O servidor limita `at` a no máximo 5 minutos no futuro e devolve o `at` que gravou; o aparelho passa a usar esse.
- A cópia do cardápio viaja uma vez, na mudança de cardápio do dia, nunca junto de cada refeição. O servidor descarta cópias que nenhum dia usa.

Rotas do aluno (qualquer conta com papel de aluno, **mesmo desvinculada**):

- `GET /api/student/diary` → meses que existem e os alimentos.
- `GET /api/student/diary/{YYYY-MM}` → o mês.
- `PUT /api/student/diary` → lista de mudanças; responde quais foram recusadas e por quê.

No aparelho, por conta, fora do documento sincronizado: o mês atual, o anterior, os alimentos e a **fila** do que não foi enviado. Ficam no IndexedDB, num banco próprio, e não no `localStorage`, cujo espaço pequeno é dos treinos: **gravar o diário nunca pode fazer um treino deixar de ser salvo.** A fila é um mapa pela mesma chave da unidade de gravação (a edição nova substitui a anterior). O envio acontece a cada mudança, ao abrir o app, ao voltar ao primeiro plano e quando a rede volta. Um item só sai da fila se o que foi **enviado** ainda é o que está nela (compara com o enviado, não com o `at` ajustado pelo servidor).

Nos apps de celular a fila também é gravada em arquivo, porque o armazenamento do WebView pode ser apagado pelo sistema.

Sem internet dá para registrar e editar o mês atual e o anterior. Meses mais antigos pedem conexão e não ficam guardados.

### 6.5 O que o personal vê

Na página do aluno, junto do cartão do plano, a entrada **Diário alimentar** (`/students/:sid/diary`), só leitura:

- o dia: cada refeição com alimentos, quantidades e totais, comparado com o cardápio daquele dia; puladas e sem registro aparecem como tais;
- o mês: dias registrados; refeições do plano feitas sobre previstas (a **adesão**); quantas como no plano, com mudanças, puladas e sem registro.

Adesão = refeições previstas registradas e não puladas ÷ refeições previstas (as do cardápio que têm ao menos um item), contando só dias **antes de hoje** que têm cardápio e ao menos um registro. Dias sem nada registrado não entram na conta e aparecem no "registrados X de N". Refeições extras são mostradas à parte.

`GET /api/trainer/students/{id}/diary/{YYYY-MM}` passa pela mesma verificação de acesso das outras rotas do personal (negado = "não encontrado") e responde `no-store`:

- sem consentimento: `{ shared: false }`, e a tela diz que o aluno não compartilha a dieta;
- com consentimento: os dias **a partir do dia do vínculo**, montados campo a campo a partir de uma lista do que pode sair. A anotação do aluno nunca sai.

No app do personal os dados ficam só na memória.

### 6.6 Consentimento

A chave "Dieta" já existe, sem descrição e sem efeito. Ela ganha a descrição "o que você registra no diário: refeições, alimentos e quantidades; as anotações não vão".

O texto de consentimento passa à versão 3. Cada compartilhamento passa a ter a sua versão mínima: sexo, nascimento, altura e mídias continuam valendo com 2; o diário exige `diet: true` e texto 3 ou mais. Subir a versão **não** pode retirar o que já foi aceito com a 2.

Quem aceitou antes vê de novo o cartão de confirmação em Meu personal, com o texto citando o diário. Um app antigo manda a versão 2 e o diário continua fechado. Desligar a chave fecha o acesso na hora.

### 6.7 Vida dos dados

- **Desvínculo:** o diário é do aluno e continua com ele, na tela e nas rotas. O plano sai (como hoje); os dias já registrados mantêm a cópia do cardápio. Um novo personal só vê a partir do novo vínculo.
- **Bloqueio por cobrança:** o diário continua funcionando, sobre a versão congelada do plano.
- **Exportar:** botão na tela do diário gera um CSV com uma linha por item (data, refeição, situação, alimento, quantidade, unidade, kcal, proteína, carboidrato, gordura, fibra, anotação), de todos os meses (precisa de conexão). A mesma opção aparece na tela de excluir conta quando há diário. O backup de treinos não muda, e importar ou zerar dados não mexe no diário.
- **Excluir a conta:** apaga a pasta do diário, com `TRAINER_MODE` ligado ou não, e no aparelho os meses, a fila e o arquivo da fila.
- **Sair ou trocar de conta:** tenta enviar a fila; se não der, avisa como já avisa sobre treinos não enviados. A fila fica guardada no aparelho só para aquela conta e sobe no próximo acesso dela; os meses em cache são apagados.

### 6.8 Limites e erros

- Datas aceitas: de 2 anos atrás até amanhã.
- Por refeição: 30 itens, anotação de 500 caracteres. Por dia: 20 refeições. Por envio: 100 mudanças e 1 MB (bem acima dos 256 KB de um plano inteiro). Por arquivo de mês: 4 MB.
- Item e cardápio são validados no servidor com as mesmas regras do plano (9b).
- Mudança recusada continua no aparelho, marcada como não salva, até o aluno editar. Falta de rede, 5xx ou modo desligado nunca descartam a fila.
- Se o aparelho não consegue gravar (armazenamento cheio), a tela avisa; nunca finge que salvou.
- Arquivo ilegível no servidor é erro, nunca "vazio" (só arquivo inexistente é vazio).
- A leitura e a gravação de um arquivo acontecem sem `await` entre elas.

## 7. Provas esperadas

- Juntar mudanças: duas refeições do mesmo dia em aparelhos diferentes sobrevivem; a mais nova vence na mesma; apagada não volta.
- Publicar plano novo não muda dias já registrados.
- Personal sem consentimento, com texto 2, de outro aluno ou antes do vínculo não recebe nada; anotação nunca sai.
- Subir o texto para 3 não altera o que quem aceitou a 2 já compartilhava.
- Fila: sobrevive a erro de rede e a recusa; não perde a edição feita enquanto o envio estava em curso.
- Republicar no meio do dia muda hoje e não muda ontem; trocar de cardápio num dia anterior à versão nova não é oferecido.
- O maior cardápio possível sobe numa única mudança.
- Relógio atrasado não perde edição; relógio adiantado esvazia a fila.
- Excluir a conta remove a pasta no servidor e o diário no aparelho.

## 8. Decisões que tomei (o usuário pode mudar)

1. Hoje segue o plano novo assim que ele é publicado; dias passados ficam como estavam.
2. Adesão conta refeição feita, mesmo com mudanças; "como no plano" aparece ao lado.
3. O personal vê o diário só a partir do dia do vínculo.
4. Offline alcança o mês atual e o anterior.
5. Exportação é um CSV próprio, sem importação, fora do backup de treinos.
6. Apagar o diário inteiro de uma vez é excluindo a conta; fora isso, refeição a refeição.
7. Quem deixou de ter personal mantém o diário.

## 9. Fica a cargo de quem implementar

Nomes de módulos, desenho fino das telas dentro do esboço, como reaproveitar os seletores e formulários de alimento da 9b (hoje presos ao banco do personal), e a documentação (`openapi.yaml`, `CLAUDE.md`, lista de cópia do `Dockerfile`).
