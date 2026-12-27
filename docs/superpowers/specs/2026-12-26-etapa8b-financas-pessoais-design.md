# Etapa 8b: finanças do personal (meu caixa)

Spec mestra: [2026-11-01-personal-aluno-design.md](2026-11-01-personal-aluno-design.md), linha 8b do roteiro.
Base: [etapa 8](2026-12-26-etapa8-financeiro-design.md) (planos e faturas).

## 1. Para quê

O personal já vê o que os alunos pagaram, mas não o que gastou nem quanto sobrou. Nesta etapa ele anota as
próprias receitas e despesas, por categoria, e vê o saldo do mês sem uma planilha à parte.

## 2. Objetivos

1. Lançar, editar e excluir receitas e despesas.
2. Somar sozinho, como receita, as faturas que os alunos pagaram.
3. Mostrar receitas, despesas e saldo do mês.
4. Categorias prontas e categorias criadas pelo personal.

## 3. Fora desta etapa

Total por categoria, despesa que se repete sozinha, gráficos, total do ano, exportação, anexo de
comprovante, data de pagamento editável na fatura, outras moedas, uso offline.

## 4. O que não pode acontecer

- Uma entrada sumir, duplicar ou mudar de valor sozinha.
- O mesmo pagamento de aluno contar duas vezes, ou o caixa divergir de "Recebido no mês".
- Um saldo parecer completo quando falta parte dos dados.
- Um valor em dinheiro passar por número com casas decimais (tudo em centavos inteiros).
- Um personal ver o caixa de outro, um aluno ver o caixa, ou o painel de administrador ver algo dele.
- Mudar o comportamento de quem não usa o modo personal, ou das faturas e cobranças.

## 5. Abordagens consideradas

| Abordagem | Como é | A favor | Contra |
|---|---|---|---|
| **A (escolhida)** | O app junta as faturas pagas (que o Financeiro já carrega) com as entradas manuais (arquivo próprio) | Um só registro de cada pagamento; um erro no caixa não afeta a cobrança | A soma é feita no aparelho |
| B | O servidor junta tudo numa rota e devolve o caixa pronto | Tela mais simples | Repete o que a rota de cobrança já devolve, e uma falha derruba os dois lados |
| C | Cada fatura paga é copiada para o arquivo do caixa | Leitura única | Segundo registro, que diverge ao desfazer, editar ou se a gravação falhar no meio |

A A foi a mostrada e aprovada em desenho de tela. A escolha interna entre A, B e C é minha.

## 6. Dados

`DATA_DIR/trainers/<trainerId>/cashbook.json`:

- `categories[]`: só as criadas pelo personal: `id`, `type` (`in` ou `out`), `name` (1 a 40).
- `entries[]`: `id`, `type`, `amount` (centavos, 1 a 99999999; o sinal vem do tipo), `date`
  (`AAAA-MM-DD`), `category` (id de uma categoria do mesmo tipo), `description` (até 100, opcional).

Até 5000 entradas e 30 categorias próprias por tipo.

- O app gera o `id` da entrada e da categoria. Gravar de novo o mesmo `id` atualiza, não cria outra: repetir
  depois de uma resposta perdida não duplica.
- Cada gravação mexe numa entrada ou categoria por vez; o servidor valida e não há `await` entre ler e gravar.
- Gravação com `atomicWrite` (modo 0600). Só arquivo inexistente vale como vazio; qualquer outra falha de
  leitura é erro, e nada é gravado por cima.
- A data pode ser passada ou futura, e a entrada conta no mês da data.

## 7. Receita das faturas

- Entra toda fatura com situação `paga`, na data do pagamento, pela mesma regra de "Recebido no mês". A soma
  das faturas no caixa é sempre igual a esse número.
- Nada é copiado para o `cashbook.json`. Desfazer um pagamento tira a receita na hora.
- Na lista: nome do aluno, categoria **Mensalidades** e a descrição da fatura. Não se edita nem exclui ali;
  tocar abre a página do aluno.
- "Mensalidades" é reservada às faturas e não aparece para escolha numa entrada manual.

## 8. Tela

A aba Financeiro ganha um seletor no topo. **Alunos** é a tela atual, sem mudança. O mês escolhido vale para
as duas.

```
Financeiro
[ Alunos ]  [ Meu caixa ]

        ‹ dezembro 2026 ›
 Receitas          R$ 2.400,00
 Despesas          R$   650,00
 Saldo             R$ 1.750,00

 [Tudo] [Receitas] [Despesas]
 05/12  Ana · Mensalidades       + R$ 150,00
 03/12  Aluguel de academia      − R$ 600,00

 [+ Nova entrada]   [Categorias]
```

- Os três totais são sempre do mês inteiro; o filtro só muda a lista, da mais nova para a mais antiga.
- Saldo negativo aparece em vermelho, com o sinal.
- **Nova entrada:** tipo, valor, data (hoje), categoria, descrição. Em receita, um aviso: as faturas pagas
  dos alunos já entram sozinhas.
- Excluir pede confirmação.

## 9. Categorias

- Prontas, traduzidas e fixas. Receita: Aulas avulsas, Outros. Despesa: Aluguel de academia, Transporte,
  Equipamentos, Impostos e taxas, Divulgação, Cursos, Outros.
- As do personal podem ser criadas, renomeadas (vale para as entradas antigas) e excluídas.
- Excluir uma categoria em uso passa as entradas dela para **Outros** do mesmo tipo, depois de um aviso com a
  quantidade.

## 10. Falhas e dados incompletos

- Se o caixa não carregar, **Meu caixa** mostra o erro e "tentar de novo"; **Alunos** continua funcionando.
- Se o financeiro (as faturas) não carregar, **Meu caixa** também mostra o erro: sem as faturas o saldo
  estaria errado.
- Se o financeiro de algum aluno não puder ser lido, a tela diz de quem e mostra "—" em Receitas e Saldo;
  Despesas continua valendo.
- Gravação recusada mostra o motivo no idioma da tela. Toda recusa do servidor tem um código e tradução.

## 11. Acesso, privacidade e exclusões

- Rotas só com `TRAINER_MODE` ligado, pela mesma guarda das demais do personal (acesso negado é 404),
  respostas `no-store`.
- Nada do caixa vai para `useStore`, `localStorage`, IndexedDB ou cache.
- **Não gera evento de auditoria.** O caixa não aparece no painel de administrador nem no registro de
  atividade. Quem tem acesso a `data/` ou aos backups consegue ler o arquivo, como o resto.
- Excluir a conta do personal apaga o caixa junto com a pasta dele; o aviso de exclusão passa a dizer isso.
- O que acontece com alunos (excluir conta, desvincular) não muda o caixa: as faturas pagas ficam, como na
  etapa 8.

## 12. Limites conhecidos

- A receita de uma fatura fica na data em que o personal **confirmou** ou marcou como paga, não no dia em que
  o dinheiro caiu.
- Para corrigir o valor de uma fatura já paga é preciso desfazer, editar e marcar como paga de novo, o que
  grava a data de hoje e pode mudar a receita de mês.
- Editar num aparelho uma entrada já excluída em outro recria a entrada.

## 13. Restrições

- Nenhuma dependência nova.
- Rotas novas no `openapi.yaml`; arquivos novos da API no `Dockerfile`.
- Textos novos: inglês e português (pt e pt-BR); os outros idiomas ficam com o texto em inglês.
- Valores em R$, no formato do idioma da tela.
- Atualizar o guia de instalação (o que há em `data/`) e os mapas do código.

## 14. Testes que a etapa precisa ter

- Soma do mês: igual a "Recebido no mês", virada de mês, saldo negativo, data futura.
- Aluno ilegível: sem saldo.
- Gravar duas vezes o mesmo `id` não duplica.
- Arquivo do caixa ilegível: a rota falha e nada é sobrescrito.
- Permissões: outro personal, aluno, administrador, modo desligado.
- Excluir categoria em uso.
- Telas: os dois lados do seletor, filtros, formulário, falhas.

## 15. Fica com quem implementa

Nomes e formato das rotas, como o seletor é lembrado, ícones e textos exatos, no estilo do app.
