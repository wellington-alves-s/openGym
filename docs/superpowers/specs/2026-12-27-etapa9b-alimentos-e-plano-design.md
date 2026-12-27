# Etapa 9b: alimentos e plano alimentar

Spec mestra: [2026-11-01-personal-aluno-design.md](2026-11-01-personal-aluno-design.md), seção 6 e linha 9b do
roteiro. Base: [etapa 1](2026-11-05-etapa1-fundacao-design.md) (papéis, vínculo, função de permissão) e a ficha
de treino prescrita (rascunho, versões, modelos e entrega ao aluno). Onde esta spec diverge da mestre sobre
alimentos e plano, vale esta.

## 1. Para quê

O plano alimentar hoje vive fora do app (um PDF ou uma foto). Nesta etapa o personal o monta dentro dele,
com alimentos e quantidades, o app soma calorias e macros, e o aluno consulta o plano no celular e gera o PDF
quando quiser.

## 2. Objetivos

1. O personal monta o plano de um aluno a partir de um banco de alimentos, ou de um modelo seu.
2. Um plano tem cardápios com nome (por exemplo "Dia de treino" e "Descanso"), e cada item pode ter
   substituições.
3. Calorias, proteína, carboidrato e gordura aparecem somados por refeição e por dia.
4. O personal publica em versões; o aluno vê só a publicada, inclusive sem internet.
5. Personal e aluno geram o PDF do plano.

## 3. Fora desta etapa

Diário do que o aluno comeu e marcação do plano (9c); metas, painel e relatórios (9d); escolher o cardápio
automaticamente pelo dia de treino; código de barras e bases externas; sugestão de substituição por
equivalência; esconder calorias do aluno; retirar um plano já publicado; micronutrientes além da fibra;
botão de compartilhar em um toque; notificação push na publicação; edição sem internet pelo personal.

A chave de consentimento "Dieta" trata do que o aluno compartilha (9c). Esta etapa não a lê nem a muda.

## 4. O que não pode acontecer

- Um plano publicado mudar porque o personal editou ou excluiu um alimento ou uma medida.
- O aluno ver um rascunho, ou o plano de outra pessoa.
- Um total parecer completo quando algum item não tem valor.
- O aluno perder o plano do aparelho por falta de internet ou por um erro do servidor.
- Um valor que a tabela ainda não tem entrar como zero nas calorias ou nos macros.
- O plano alimentar passar para quem está bloqueado por atraso quando a ficha não passa.
- Mudar o comportamento de quem não usa o modo personal.

## 5. Abordagens consideradas

**De onde vêm os alimentos.**

| Abordagem | Como é | A favor | Contra |
|---|---|---|---|
| **A (escolhida)** | TACO embutida no app, mais alimentos cadastrados pelo personal | Brasileira, licença clara, sem internet | 597 itens, sem medidas caseiras, poucos industrializados |
| B | A mais a base da USDA (domínio público) | Muito mais itens | Em inglês, teria que ser traduzida; alimentos de outro país |
| C | A mais o Open Food Facts por código de barras | Cobre industrializados | Serviço externo; licença que obriga a compartilhar a base derivada |

A TBCA (USP) foi descartada: o site proíbe reproduzir os dados.

**Como o plano varia.** Escolhido: cardápios com nome. Descartados: um cardápio único (não separa treino de
descanso) e um por dia da semana (trabalhoso de preencher). Quem quiser um só usa um só.

## 6. Alimentos

### 6.1 TACO

- Fonte: planilha da 4ª edição no site do NEPA/UNICAMP
  (`https://nepa.unicamp.br/wp-content/uploads/sites/27/2023/10/Taco-4a-Edicao.xlsx`). A publicação diz: "É
  permitida a reprodução parcial ou total desta obra, desde que citada a fonte."
- Entra no repositório um arquivo de dados compacto, carregado só quando o editor abre. Por alimento: número
  da TACO, nome, categoria, e por 100 g: kcal, proteína, gordura, carboidrato e fibra. A origem e o SHA-256 da
  planilha ficam anotados.
- As abas da planilha se chamam "taco3": antes de usar, conferir os valores de todos os alimentos contra o
  texto do PDF da 4ª edição.
- `Tr`, `NA` e vazio valem 0. Carboidrato levemente negativo vale 0. As calorias são as da tabela, sem
  recalcular pelos macros (bebida alcoólica ficaria errada).
- `*` (análise em reavaliação) em calorias ou macros tira o alimento do banco. São quatro: **leite integral,
  leite desnatado UHT**, coco verde cru e iogurte sabor abacaxi. Ficam 593. O personal os cadastra pelo rótulo.
- A fonte é citada no `NOTICE.md`, na busca de alimentos e no PDF.

### 6.2 Alimentos do personal

- Nome (1 a 80), unidade (`g` ou `ml`), e os valores como estão no rótulo: tamanho da porção, kcal, proteína,
  carboidrato, gordura e, opcional, fibra. O app guarda convertido para 100 g ou 100 ml.
- Criar, editar e excluir. Até 1000 por personal.

### 6.3 Medidas caseiras

- Nome e quantidade em g ou ml ("colher de sopa", 25 g), definidas pelo personal em qualquer alimento, da TACO ou dele, e
  guardadas para os próximos planos. Até 10 por alimento. Excluir um alimento do personal leva as medidas dele.

### 6.4 Busca

Uma busca só sobre TACO e alimentos do personal, sem diferenciar acentos, com as palavras em qualquer ordem
("arroz cozido" acha "Arroz, tipo 1, cozido"). Os do personal aparecem primeiro. Nomes de alimentos são dados,
não textos traduzidos.

## 7. O plano

```
plano     { until: 'AAAA-MM-DD' | null, note, menus: [ cardápio ] }
cardápio  { id, name, meals: [ refeição ] }
refeição  { id, name, time: 'HH:MM' | null, note, items: [ item ] }
item      alimento | texto livre, com subs: [ alimento | texto livre ]
alimento  { food, name, unit, per100: { kcal, p, c, f, fib }, amount, measure?: { name, grams, count } }
texto     { text, kcal?, p?, c?, f? }
```

- **O item é uma cópia** (nome, valores e medida), não uma referência. Plano publicado, rascunho e modelo não
  mudam quando um alimento é editado, e o aparelho do aluno não precisa da TACO nem dos alimentos do personal.
- `amount` é o peso em g ou ml. Com medida caseira, é `count` (aceita fração) vezes o peso dela.
- Limites: 1 a 7 cardápios; 12 refeições por cardápio; 30 itens por refeição; 5 substituições por item; nomes
  de 1 a 40; texto livre de 1 a 120; observação da refeição 500, do plano 2000; `amount` de 0 a 5000, maior que 0; 256 KB por plano.
- `until` é a validade, só informativa: passada a data o plano continua visível, com um aviso.
- **Totais:** por refeição e por cardápio, somando só os itens principais, nunca as substituições. Fibra só no
  total do dia. Calculados sem arredondar e mostrados inteiros. Item principal de texto sem valores marca o
  total como parcial ("não inclui itens sem valor").
- A conta é uma função pura em `frontend/src/lib/`, com teste.

## 8. Rascunho, versões e modelos

Como na ficha de treino:

- O personal edita um rascunho, salvo sozinho, com revisão: mudança feita em outro lugar responde 409 e a
  tela mostra isso em vez de sobrescrever.
- **Publicar** cria uma versão numerada, com nota opcional. Rascunho sem nenhum item é recusado. Até 50
  versões; a mais antiga sai, menos a atual e a congelada por bloqueio.
- **Restaurar** traz uma versão antiga para o rascunho.
- **Modelos:** até 100, separados dos de treino. "Começar de um modelo" substitui o rascunho (com confirmação
  se ele tiver conteúdo) e "Salvar como modelo" faz o caminho inverso. A validade não vai para o modelo.
- **Duplicar cardápio** dentro do plano, para fazer o de descanso a partir do de treino.

## 9. Servidor

### 9.1 Dados

Em `DATA_DIR/trainers/<personal>/`, cada arquivo com revisão própria, gravado com `durable.js`, 0600:

| Arquivo | Conteúdo |
|---|---|
| `diet/<aluno>.json` | `{ _rev, draft: { plan, updated }, versions: [ { v, at, note, plan } ], current }` |
| `diet-models.json` | os modelos |
| `foods.json` | alimentos do personal e medidas caseiras |

Só arquivo inexistente vale como vazio; outra falha de leitura é erro e nada é gravado por cima.

### 9.2 Rotas

| Rota | Quem |
|---|---|
| `GET /api/trainer/students/{id}/diet`, `PUT .../diet/draft`, `POST .../diet/publish`, `POST .../diet/restore`, `GET .../diet/versions/{v}` | personal |
| `GET`, `POST /api/trainer/diet-models`; `GET`, `PUT`, `DELETE /api/trainer/diet-models/{id}` | personal |
| `GET`, `PUT /api/trainer/foods` (documento inteiro, com `_rev`) | personal |
| `GET /api/student/diet/rev`, `GET /api/student/diet` | aluno |

- Permissão igual à da ficha de treino; acesso negado responde como "não encontrado".
- O servidor confere forma, limites e tamanho de tudo que grava; texto é cortado nos limites da seção 7 ou
  recusado, nunca aceito acima deles.
- Publicar entra no registro de atividade, sem conteúdo.
- O servidor não tem tabela de alimentos: recebe cópias prontas.
- Com `TRAINER_MODE` desligado as rotas não existem e os arquivos continuam no disco.

### 9.3 Bloqueio por atraso

O bloqueio congela o plano alimentar junto com a ficha, com um campo próprio (`block.frozenDiet`), porque as
versões são numeradas à parte.

- É capturado no mesmo momento que `block.frozen` e some com ele.
- Bloqueio que já estava em vigor, sem o campo, vale como "nenhum plano".
- Publicar acerta a cobrança antes de mudar a versão atual, e a versão congelada não é podada.
- Versão congelada que não se acha no disco é erro, nunca "sem plano" (o app entenderia como retirada).

### 9.4 Exclusão e vínculo

- Excluir a conta do aluno (por ele ou pelo admin) apaga o plano alimentar dele no armazenamento de todo
  personal, como já acontece com as notas. É dado de saúde.
- Remover um registro de aluno que nunca entrou apaga também o plano dele.
- Excluir o personal apaga a pasta dele, com planos, modelos e alimentos.
- Desvincular: o aluno deixa de ver o plano no app (como a ficha); o arquivo continua com o personal.

## 10. Entrega ao aluno

- O app pergunta a revisão ao abrir, ao voltar para a tela e ao recuperar a internet, e baixa a versão nova.
- O plano fica num cache local por conta, fora do documento sincronizado. É apagado quando o servidor diz que
  não há plano ou que não há vínculo, e ao sair ou trocar de conta. Falta de rede e erro do servidor não o
  apagam.
- Versão nova mostra o aviso "Seu personal atualizou seu plano alimentar".

## 11. Telas

**Aluno**, rota `/diet`, somente leitura. Chega-se por um cartão no Início (só quando há plano) e por um botão
em "Meu personal".

```
Plano alimentar · publicado em 27/12 · válido até 31/01
[ Dia de treino ]  [ Descanso ]
2.150 kcal · proteína 160 g · carboidrato 230 g · gordura 60 g · fibra 28 g

Café da manhã · 07:00                                430 kcal
  Pão francês      1 unidade (50 g)
    ou Tapioca     3 colheres de sopa (45 g)
  Ovo cozido       2 unidades (100 g)
  Obs.: café sem açúcar
                                              [ Gerar PDF ]
```

**Personal**

- Cartão "Plano alimentar" no Resumo do aluno, junto ao da ficha, que abre `/students/:sid/diet`.
- Editor: cardápios, refeições e itens (adicionar, reordenar, remover), busca de alimentos com "Novo
  alimento" e medidas caseiras, totais sempre à vista, publicar, versões, modelo, ver como o aluno vê, PDF.
- A tela não depende dos dados de treino do aluno para abrir.
- Na página de modelos, uma alternância "Treino | Alimentação".
- Com o aluno bloqueado, publicar avisa que a versão nova não chega enquanto o atraso durar.

**PDF:** o da versão publicada, com todos os cardápios, substituições, totais, nome do aluno, datas e a fonte
dos valores. Usa a impressão que a ficha já usa (`printShell` / `printDocument`): na web pela tela de
impressão, no celular pela folha do sistema.

## 12. Limites conhecidos

- Quatro itens sem análise, dois deles leites, precisam ser cadastrados pelo rótulo.
- Editar um alimento não atualiza os planos já montados: é preciso adicioná-lo de novo.
- Não há como retirar um plano publicado, só publicar outro.
- O app não avisa o aluno por push de que há plano novo.
- O plano não entra na exportação de dados do aluno; ele o guarda em PDF.

## 13. Restrições

- Sem dependência nova. Módulos novos do servidor entram no `COPY` do `Dockerfile`, cada rota no
  `openapi.yaml`, com a página gerada atualizada.
- Textos novos nos 19 idiomas; só português e português do Brasil traduzidos, o resto em inglês.
- Atualizar `CLAUDE.md` e `docs/ARCHITECTURE.md` na parte do modo personal.

## 14. Testes que a etapa precisa ter

- Dados da TACO: 593 itens, valores conferidos por amostra, os quatro ausentes, `Tr` e `NA` como 0.
- Totais: substituição não soma; item sem valor marca parcial; medida caseira com fração.
- Conversão do rótulo para 100 g, com vírgula decimal.
- Editar ou excluir um alimento não muda plano, versão nem modelo.
- Matriz de permissões em todas as rotas; aluno nunca recebe rascunho.
- Limites e formas inválidas recusados; arquivo estragado não é sobrescrito.
- Bloqueio: congela, ignora publicação nova, libera; bloqueio antigo sem o campo; versão congelada ausente.
- Entrega: versão nova, retirada, sem vínculo, sem rede, erro do servidor, troca de conta.
- Exclusão de conta apaga o plano em todo personal.
- Telas: aluno sem plano não vê cartão; editor salva sozinho e trata o 409.

## 15. Fica com quem implementa

Nomes de módulos e componentes, se o rascunho reaproveita `lib/draft-session.js` ou tem o seu, o formato do
arquivo da TACO e como foi convertido, o desenho das linhas e da busca, e os textos das mensagens.
