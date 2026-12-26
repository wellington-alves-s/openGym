# Etapa 8: financeiro (cobrança dos alunos)

Spec mestra: [2026-11-01-personal-aluno-design.md](2026-11-01-personal-aluno-design.md), secções 5 e 10.
Onde esta spec diz algo diferente da mestra (armazenamento, endereço da página de pagamento, bloqueio), vale esta.

## 1. Para quê

O personal cobra a mensalidade fora do app e controla na memória quem pagou. Nesta etapa ele cria planos,
emite faturas, manda o link de Pix, confirma o pagamento e vê quanto entrou, quanto falta e quem está
atrasado. O aluno vê o que deve e paga pelo Pix sem instalar nada.

## 2. Objetivos

1. Planos de cobrança e faturas, com a fatura do plano recorrente gerada sozinha.
2. Cada fatura tem um link que funciona sem login, com o Pix copia e cola, o QR code e "Já paguei".
3. O personal confirma, desfaz, marca como paga por fora do link ou cancela.
4. Painel do mês e situação de cada aluno.
5. Aviso ao aluno (fatura nova, vencimento) e ao personal ("Já paguei").
6. Bloqueio opcional por aluno em atraso, que nunca apaga nem esconde o que o aluno registrou.

## 3. Fora desta etapa

Receitas e despesas do próprio personal (**etapa 8b**), pagamento automático, confirmação por webhook ou
provedor de cobrança, recibo ou nota fiscal, outras moedas, pagamento parcial, multa, juros e desconto,
envio de comprovante (arquivos são a etapa 9), uso offline, faturas na exportação de dados do aluno.

A interface de provedor da spec mestra não é criada agora: com um só provedor ela não teria o que separar.

## 4. O que não pode acontecer

- Uma fatura sumir, duplicar ou mudar de valor sozinha.
- Um valor em dinheiro passar por número com casas decimais (tudo em centavos inteiros).
- O Pix sair com valor, chave ou CRC errado.
- Um aluno ver fatura de outro, um personal ver as de outro, ou o painel de administrador ver alguma.
- O bloqueio tirar do aluno a ficha que ele já tem ou qualquer registro dele.
- Mudar o comportamento de quem não usa o modo personal.
- Dado de cartão ou de conta bancária do aluno entrar no sistema.
- Marca, imagem ou ilustração das referências no projeto.

## 5. Abordagens consideradas

Escolhas de quem escreveu a spec; o escopo foi aprovado, o desenho interno não foi discutido em separado.

**Onde guardar**

| Abordagem | Como é | A favor | Contra |
|---|---|---|---|
| **A (escolhida)** | Um arquivo financeiro por aluno e um de ajustes; cada mudança é uma ação que o servidor valida | Personal, aluno e a geração automática escrevem sem se atropelar | Mais rotas |
| B | Dentro do cadastro do aluno | Nada novo | Um erro de leitura do cadastro volta como "não existe", e a gravação seguinte apagaria o dinheiro |
| C | Um documento com revisão que o app grava inteiro, como as anotações | Padrão já usado | Três autores dariam conflito o tempo todo, e o app poderia inventar um estado |

**Página de pagamento**

| Abordagem | Como é | A favor | Contra |
|---|---|---|---|
| **A (escolhida)** | Uma tela do app, sem login, aberta por `?pay=CÓDIGO`, como o convite (`?join=`) | Reaproveita QR, idiomas e tema, e funciona em subcaminho | Carrega o app inteiro |
| B | Página `/pay/<código>` montada pela API, como diz a spec mestra | Mais leve | Exige gerar QR na API (dependência ou cópia) e mexer no nginx |

## 6. Dados

Em `DATA_DIR/trainers/<trainerId>/`:

- `billing-settings.json`: `pix` (`keyType`, `key`, `name`, `city`), `tz`, `advanceDays`, `blockDays`,
  `plans[]`.
- `billing/<studentId>.json`: `subscription` (ou nenhuma), `block` (ligado ou não, e a versão congelada) e `invoices[]`.

Gravação com `atomicWrite` (modo 0600). Só arquivo inexistente vale como vazio; qualquer outra falha de
leitura é erro, como nas anotações, para a gravação seguinte não apagar nada.

**Plano:** `id`, `name` (até 40), `amount` (centavos, 1 a 99999999), `cycle` (`monthly`, `quarterly`,
`once`). Até 50. Mudar o valor vale só para faturas geradas depois. Plano com aluno ligado não é excluído.

**Assinatura** (só planos `monthly` e `quarterly`): `planId`, `day` (dia de vencimento, 1 a 31) e `next`
(data do próximo vencimento a gerar). O personal informa a data do **primeiro vencimento**, de hoje em
diante; o `day` sai dela. Plano `once` apenas preenche uma fatura avulsa.

**Fatura:** `id` (20 letras e números), `code` (o do link, 128 bits aleatórios), `amount`, `due`
(`AAAA-MM-DD`), `description` (até 100), `planId`, `status`, e as datas `created`, `reported`, `paid`
(`AAAA-MM-DD`), `cancelled`; `method` (`pix`, `cash`, `other`) quando paga; e `notified`, com os avisos já enviados. O código fica legível para o
mesmo link poder ser reenviado.

`status`: `open`, `review` (o aluno disse que pagou), `paid`, `cancelled`. **Vencida não é gravada:** é
`open` com `due` anterior a hoje.

"Hoje" é sempre a data no fuso `tz`, que o app do personal envia em toda gravação financeira (ajustes,
plano, fatura, assinatura), para quem cobra sem configurar o Pix não ficar em UTC.

## 7. Estados

| De | Para | Quem | Na tela |
|---|---|---|---|
| open | review | aluno (link ou app) | Já paguei |
| review | paid | personal | Confirmar pagamento |
| review | open | personal | Não recebi |
| open | paid | personal | Marcar como paga (escolhe a forma) |
| paid | open | personal | Desfazer |
| open, review | cancelled | personal | Cancelar |

- Repetir uma ação já feita responde bem e não muda nada. Qualquer outra passagem responde 409 com a
  fatura atual.
- Editar (valor, vencimento, descrição) só em `open`; o link continua o mesmo.
- **Não existe excluir fatura.** Cancelada sai dos totais e só aparece no filtro Canceladas.

## 8. Geração automática

Uma verificação de hora em hora, e uma ao subir o servidor, só com o modo personal ligado. Para cada
assinatura: enquanto `next` menos `advanceDays` (padrão 5, de 0 a 30) for hoje ou antes, cria a fatura
com vencimento `next` e avança `next` um ciclo, **na mesma gravação**. Assim reiniciar não duplica, e um
servidor desligado por semanas gera as que faltaram quando volta.

- Ligar um plano, trocar ou reativar o aluno roda a geração dele na hora. Trocar de plano pede um novo
  primeiro vencimento; desligar o plano não mexe nas faturas já geradas.
- Dia 29, 30 ou 31 em mês mais curto vence no último dia, e volta ao dia escolhido no mês seguinte.
- Aluno **inativo**: `next` avança sem criar fatura. Reativar não cobra o período parado.
- Aluno **desvinculado**, pelo personal ou por ele mesmo: a assinatura termina. As faturas em aberto
  continuam até serem pagas ou canceladas.
- Personal desativado ou não aprovado: nada é gerado.
- Uma falha em um aluno vai para o log e não impede os outros.

## 9. Pix

A chave do personal pode ser CPF, CNPJ, e-mail, telefone ou aleatória, validada e gravada no formato do
Pix (11 dígitos; 14 caracteres; e-mail minúsculo de até 77; `+55` com DDD; UUID com hífens). A tela
recomenda a chave aleatória, porque quem tiver um link vê a chave.

`frontend/src/lib/pix.js`, função pura, monta o código estático no padrão BR Code, cada campo como
identificador, tamanho e valor:

| Campo | Conteúdo |
|---|---|
| 00 | `01` |
| 26 | 00 `br.gov.bcb.pix`, 01 chave (até 99 no total) |
| 52, 53, 58 | `0000`, `986`, `BR` |
| 54 | valor com ponto e duas casas (`100.00`), montado a partir dos centavos sem conta decimal |
| 59, 60 | nome (até 25) e cidade (até 15), sem acentos e só com ASCII visível |
| 62 | 05: o `id` da fatura (até 25) |
| 63 | CRC16 (polinômio 0x1021, inicial 0xFFFF) de tudo, incluindo `6304` |

Sem valor, o campo 54 não sai; sem identificador, o 05 é `***`. As faturas sempre têm os dois.

Vetor de teste, do manual do Banco Central (sem valor, identificador `***`):

```
00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D
```

Antes de dar a etapa por pronta, um código gerado é lido por um app de banco de verdade, sem pagar.

Sem Pix configurado, as faturas funcionam (criar, marcar como paga) e a página de pagamento pede para
combinar com o personal, sem QR e sem "Já paguei". A aba Financeiro avisa e leva aos ajustes.

## 10. Página de pagamento

`?pay=CÓDIGO` abre a tela com ou sem sessão. Mostra nome do personal, descrição, valor, vencimento,
situação, QR code, "Copiar código Pix" e "Já paguei". Não mostra o nome do aluno.

| Situação | O que aparece |
|---|---|
| open | QR, copiar e "Já paguei"; vencida continua pagável, com o aviso "venceu em" |
| review | "Aguardando o personal confirmar" |
| paid | "Paga em" e a data |
| cancelled, código desconhecido, personal desativado, modo desligado | "Este link não vale mais" (404) |

Rotas sem login `GET /api/pay/{code}` e `POST /api/pay/{code}/reported`, com limite por endereço (código
errado conta como tentativa, como no convite), `Cache-Control: no-store`, e o código fora dos logs da API.

**Endereço dos links.** No app de celular pareado o link usa o endereço do servidor, não o do aparelho.
Hoje o convite de aluno sai com o endereço interno do app; a mesma função passa a montar os dois links.

## 11. Telas do personal

A barra ganha **Financeiro**, entre Modelos e Perfil. Os cinco rótulos cabem em 375 px em pt-BR.

```
Financeiro            ‹ dezembro 2026 ›
 Recebido no mês      R$ 800,00        (no ano: R$ 9.600,00)
 Em aberto no mês     R$ 300,00
 Vencido (todos)      R$ 100,00
 A confirmar (1)      Ana · R$ 100,00   [Confirmar] [Não recebi]
 [Abertas] [Pagas] [Vencidas] [Canceladas]
 ...                                    Planos · Ajustes do Pix
```

- **Recebido:** pagas com data de pagamento no mês (e no ano do mês mostrado).
- **Em aberto:** `open` e `review` com vencimento no mês e ainda não vencidas.
- **Vencido:** todas as vencidas de hoje, de qualquer mês. "A confirmar" também independe do mês.

Na página do aluno, a aba Opções ganha **Financeiro**: situação, plano e próximo vencimento, faturas,
"+ Fatura", ligar e desligar plano e o bloqueio. O Resumo avisa quando há fatura vencida, e a lista de
alunos e o Início marcam quem está em atraso ou a confirmar. Vale para aluno que ainda não entrou no app.

A página de quem se desvinculou (hoje só as anotações) também ganha **Financeiro**, para cobrar ou cancelar
o que ficou. Fatura avulsa pode ser criada para qualquer cadastro; só a geração automática para.

**Situação do aluno**, nesta ordem: **vencida** (alguma vencida), **a vencer** (alguma em aberto que vence
em até `advanceDays`), **em dia** (tem assinatura ou fatura), **sem plano**.

**Mandar a fatura:** "Enviar" abre o WhatsApp no número do aluno com a mensagem pronta ("Olá, {nome}. Sua
fatura de R$ 100,00 vence em 05/01: {link}"). Sem número, o botão copia o link.

## 12. Telas do aluno

- Início: aviso "Sua fatura está atrasada" (ou "vence em {data}", dentro de `advanceDays`), que abre
  Faturas. Com o bloqueio em vigor, o aviso diz também que as fichas novas estão pausadas.
- Faturas (também no cartão do personal, em Opções): abertas e pagas; tocar numa aberta abre a mesma tela
  de pagamento.
- `GET /api/student/invoices` devolve só as do próprio aluno. Sem internet a tela diz que não conseguiu
  carregar; nada é guardado no aparelho nem entra no documento sincronizado.
- Quem se desvincula deixa de ver a lista; os links já enviados continuam valendo.

## 13. Avisos

Por Web Push, para quem ativou notificações, em inglês e pt-BR como os demais:

- Aluno: fatura nova; no dia do vencimento a partir das 9h (fuso `tz`), se ainda `open`.
- Personal: "{nome} disse que pagou".

Cada aviso sai uma vez, mesmo com o servidor reiniciado (marca em `notified`). Falha de envio não muda a
fatura.

## 14. Bloqueio

Desligado por padrão, ligado aluno a aluno. Entra em vigor quando há fatura `open` vencida há mais de
`blockDays` (padrão 7, de 1 a 90).

Enquanto vale, as rotas de ficha do aluno entregam a **versão congelada**: a que estava publicada no
momento em que o bloqueio entrou em vigor, guardada no arquivo financeiro (`block.frozen`; vazia se não
havia nenhuma, e o aluno continua sem ficha). Quando o bloqueio termina, a marca é apagada; se voltar,
congela de novo na versão daquele momento. Assim o aluno **nunca recebe uma versão anterior à que já pode
ter baixado**, nem quando o "Não recebi" desfaz um "Já paguei", nem quando o personal liga o bloqueio de
quem já está muito atrasado.

O bloqueio é avaliado na verificação de hora em hora e ao subir o servidor, em cada ação financeira, nas
rotas de ficha do aluno e ao publicar ou restaurar uma ficha, **antes** de a versão atual mudar. O limite
de versões guardadas nunca descarta a congelada. O app do aluno não muda: a ficha que ele tem continua, a
virada de mês continua, e um aparelho novo recebe essa mesma versão.

Nada mais é afetado: treinar, registrar, sincronizar, ver histórico e o recado ao personal seguem iguais.
"Já paguei", confirmar, marcar como paga ou cancelar encerra o bloqueio na hora. A tela de publicar do
personal avisa que o aluno está com as fichas novas pausadas.

Limite conhecido: o "Já paguei" encerra o bloqueio antes de o personal conferir o banco. Ele volta quando o
personal toca em "Não recebi".

## 15. Exclusões

- **Aluno exclui a conta:** as faturas ficam com o personal (nome do cadastro, valores, datas,
  descrição), a assinatura termina e os links continuam valendo. O aviso de exclusão do aluno passa a dizer
  isso, e o personal continua abrindo o Financeiro desse cadastro para confirmar ou cancelar o que ficou
  (as anotações seguem recusadas, como hoje). É o controle financeiro do personal;
  quanto tempo guardar é decisão dele (isto não é orientação jurídica nem fiscal).
- **Personal remove um cadastro:** só se não houver fatura ou se todas estiverem canceladas; aí o arquivo
  financeiro vai junto. Com alguma aberta, a confirmar ou paga, o servidor recusa e sugere cancelar ou
  inativar.
- **Personal exclui a própria conta:** as faturas vão junto, e o aviso de exclusão passa a dizer isso.

## 16. Restrições

- Nenhuma dependência nova (o QR usa o `lean-qr`, que o app já tem).
- Rotas novas do personal passam pela mesma guarda das demais (acesso negado é 404) e entram no
  `openapi.yaml`; arquivos novos da API entram no `Dockerfile`.
- Criar, editar, pagar, desfazer, cancelar e "Já paguei" vão para a auditoria, sem o código do link.
- O painel de administrador não recebe nada financeiro.
- Textos novos: inglês e português (pt e pt-BR); os outros idiomas ficam com o texto em inglês.
- Valores aparecem em R$, no formato do idioma da tela.
- O guia de instalação diz que `data/` passa a ter dados financeiros e deve entrar no backup.
- **Licença das animações:** a spec mestra parte de uso não comercial, e a licença das animações dos
  exercícios restringe produtos comerciais. Cobrar alunos por um serviço que usa o app pode mudar isso;
  confirmar com a Gym visual antes de cobrar de verdade. Não muda o que se constrói aqui.

## 17. Testes que a etapa precisa ter

- Pix: o vetor do manual, valor, acentos, limites de tamanho e cada tipo de chave.
- Estados: cada passagem da tabela, repetição, passagem proibida (409).
- Geração: não duplica ao rodar duas vezes, recupera atraso, dia 31, inativo, desvinculado, fuso.
- Totais do painel e situação do aluno (funções puras), incluindo a virada de mês.
- Permissões: outro personal, aluno em outro aluno, administrador, modo desligado; link cancelado e
  código errado respondem igual; limite de tentativas.
- Bloqueio: antes e depois do prazo, versão congelada, sem versão publicada, fim do bloqueio; "Já paguei",
  baixar a versão nova e "Não recebi" não volta a ficha; ligar o bloqueio em quem já está muito atrasado
  também não; publicar e restaurar durante o bloqueio.
- Arquivo ilegível: a rota falha e nada é sobrescrito.
- Exclusões da secção 15.
- Telas: painel, página de pagamento em cada situação, aviso no Início, link no app pareado.

## 18. Fica com quem implementa

Nomes e formato das rotas do personal; como achar a fatura pelo código; onde cada botão fica dentro das
telas descritas; o texto exato dos avisos e das telas, no estilo do app.
