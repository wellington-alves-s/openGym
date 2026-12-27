# Etapa 9a: arquivos entre personal e aluno

Spec mestra: [2026-11-01-personal-aluno-design.md](2026-11-01-personal-aluno-design.md), seção 6 e linha 9a do
roteiro. Base: [etapa 1](2026-11-05-etapa1-fundacao-design.md) (papéis, vínculo, função de permissão).

## 1. Para quê

Personal e aluno trocam PDFs e fotos (plano alimentar, exames, planners) por fora do app. Nesta etapa a troca
acontece dentro dele, e cada arquivo fica junto do aluno a que pertence.

## 2. Objetivos

1. O personal envia arquivos ao aluno, e o aluno ao personal.
2. Os dois veem a lista por categoria, abrem, baixam e excluem.
3. Quem recebe é avisado.
4. O aluno nunca perde os arquivos quando o vínculo acaba.

## 3. Fora desta etapa

Renomear ou recategorizar depois do envio, pastas, comentários, marca de "lido", envio de um arquivo para vários
alunos, vídeo e outros formatos, uso offline, arquivos na exportação do app, cifragem no disco.

## 4. O que não pode acontecer

- Um arquivo sumir sem alguém excluir, inclusive quando o personal sai, é desativado ou excluído.
- Alguém ver, baixar ou apagar arquivo de um vínculo que não é o seu.
- O personal continuar acessando depois do fim do vínculo.
- O nome de um arquivo aparecer em log, registro de atividade, notificação, endereço (URL) ou tela de admin.
- Um envio interrompido ou repetido deixar arquivo pela metade ou duplicado.
- Um envio grande estourar a memória do servidor (o contêiner tem 128 MB).
- Mudar o comportamento de quem não usa o modo personal, ou das fotos e vídeos de exercícios.

## 5. Abordagens consideradas

| Abordagem | Como é | A favor | Contra |
|---|---|---|---|
| **A (escolhida)** | Depósito próprio de arquivos, um por aluno, fora da pasta do personal | Sobrevive ao fim do vínculo e à exclusão do personal; regras próprias de tipo e tamanho | Um módulo novo no servidor |
| B | Reaproveitar o depósito de fotos e vídeos de exercício | Nada novo para guardar | Ele apaga o que o documento do próprio usuário não cita, não aceita PDF e é de um dono só |
| C | Guardar dentro da pasta do personal (como a spec mestre previa) | Segue o padrão das outras etapas | Excluir a conta do personal apaga a pasta inteira, e o aluno perde tudo |

A A foi aprovada em desenho. Dentro dela, o que puder ser reaproveitado do depósito atual (receber em fluxo,
reconhecer o tipo pelos primeiros bytes, limite de disco) é reaproveitado.

## 6. Dados

`DATA_DIR/files/<idDoAluno>/`, pastas 0700 e arquivos 0600:

- `index.json`: a lista. Cada item: `id`, `name` (1 a 120, sem extensão, sem caracteres de controle nem
  barras), `category`
  (`diet`, `exam`, `planner`, `other`), `by` (`trainer` ou `student`), `trainerId`, `type` (PDF, JPG, PNG ou
  WebP), `size`, `at`.
- Um arquivo por item, nomeado pelo `id`, nunca pelo nome que a pessoa digitou.

Regras:

- O tipo vem dos primeiros bytes, nunca do nome nem do tipo declarado. A extensão na tela, no download e no
  compartilhamento é sempre a desse tipo.
- O `id` (e o do aluno) passa pela regra `validId` antes de qualquer caminho ser montado.
- Até 10 MB por arquivo e 200 MB por aluno, somando os dois lados (MB = 1024 × 1024).
- Até 300 arquivos por aluno e 60 envios por hora por conta (números meus).
- O piso de disco livre do servidor é o mesmo das fotos (`MEDIA_MIN_FREE_MB`).
- Só `index.json` inexistente vale como vazio; qualquer outra falha de leitura é erro, e nada é gravado por cima.
- Ler e regravar o índice acontece sem `await` no meio.

## 7. Envio e leitura

As rotas ficam em `/api/media/files/...`, prefixo para o qual o servidor web já aceita corpo grande e sem buffer.
A configuração dele não muda.

| Rota | O que faz |
|---|---|
| `GET /api/media/files/{aluno}` | Lista e espaço usado |
| `POST /api/media/files/{aluno}` | Anuncia um arquivo: `id` (gerado no app), `name`, `category` |
| `PUT /api/media/files/{aluno}/{id}` | Envia os bytes |
| `GET /api/media/files/{aluno}/{id}` | Baixa, sempre como anexo, sem cache, com os mesmos cabeçalhos de proteção das fotos |
| `DELETE /api/media/files/{aluno}/{id}` | Exclui |

- O nome e a categoria vão no corpo do `POST`, nunca no endereço, que aparece em log do servidor web.
- O arquivo só aparece na lista depois que os bytes chegam inteiros. Anúncio sem bytes expira em 1 hora.
- Repetir depois de uma resposta perdida não duplica. `PUT` num `id` já completo, do mesmo remetente, devolve o
  item guardado, sem gravar nem notificar de novo. `POST` com um `id` que já existe e outro remetente, nome ou
  categoria é recusado.
- A permissão e o limite são conferidos de novo quando o envio termina: o vínculo pode ter acabado no meio.
- Os bytes vão direto para um arquivo temporário; temporários que sobraram são apagados na partida.

## 8. Quem pode o quê

| | Aluno (o dono) | Personal com vínculo ativo | Personal sem vínculo, outro personal, admin |
|---|---|---|---|
| Ver e baixar | todos | os trocados com ele (`trainerId`) | nada |
| Enviar | só com personal | sim | não |
| Excluir | todos | só os que ele enviou | não |

- Excluir pede confirmação e vale para os dois: o arquivo some dos dois lados e do disco.
- Acesso negado responde igual a "não encontrado".
- "Vínculo ativo" é a regra já usada no resto do app (`canAccessStudent`).
- Aluno marcado como inativo ou com bloqueio de cobrança continua com os arquivos normalmente: o bloqueio
  congela só a ficha (minha decisão).
- Não há chave de consentimento nova: enviar é o ato de compartilhar, e a tela de envio diz quem vai ver. A
  chave "Dieta" que o aluno já tem não vale para arquivos, nem para a categoria plano alimentar.

## 9. Telas

Uma tela de arquivos, a mesma para os dois lados, agrupada por categoria (só aparecem as que têm arquivo):

```
Arquivos                          [ + Adicionar ]
  Plano alimentar
    Plano outubro.pdf      do personal · 12/10 · 340 KB     [excluir]
  Exames
    Hemograma.pdf          enviado por você · 03/10         [excluir]
```

- **Aluno:** `/files`, com uma linha "Arquivos" em Configurações para toda conta de aluno, com ou sem personal, e
  um botão na página "Meu personal". Sem personal, o botão de adicionar não aparece.
- **Personal:** um cartão "Arquivos" no Resumo da página do aluno ativo, que abre `/students/:sid/files`. Não
  vira uma quinta aba.
- **Adicionar:** escolher o arquivo, a categoria e o nome (já preenchido com o nome do arquivo, sem a
  extensão), com progresso.
- **Fotos** são recodificadas no aparelho antes de subir, o que remove a localização, com até 2400 px no lado
  maior para um exame fotografado continuar legível. PDF vai como está.
- **Abrir:** imagem abre dentro do app, na web e no celular, com um botão para baixar. PDF é baixado na web; no
  app do celular abre a folha de compartilhamento do sistema, onde a pessoa escolhe o leitor. O botão de baixar
  da imagem, no celular, usa a mesma folha. A cópia temporária é apagada na próxima abertura e ao sair da conta.
- A lista fica só na memória, fora do estado sincronizado e do `localStorage`.
- Sem internet a tela avisa e oferece tentar de novo.

## 10. Avisos

Quando os bytes chegam, o outro lado recebe uma notificação sem o nome do arquivo ("Seu personal enviou um
arquivo" ou "Novo arquivo de Ana"), que abre a tela de arquivos. Várias seguidas se substituem. A notificação é
a mesma do resto do app (Web Push), então **não chega nos apps de celular**, só no navegador e no PWA.

## 11. Exclusão, privacidade e operação

- Excluir a conta do aluno (por ele ou pelo admin) apaga a pasta de arquivos, mesmo com o modo personal
  desligado. Excluir ou desativar o personal não apaga nada.
- O registro de atividade anota envio, exclusão e download pelo personal, com quem e de quem, sem o nome.
- Com `TRAINER_MODE` desligado as rotas não existem e os arquivos continuam no disco. `MEDIA_UPLOADS=0` não
  afeta esta função.
- O backup de `data/` passa a incluir exames, sem cifragem: quem tem acesso ao PC do servidor consegue lê-los.
  Vai para o guia de hospedagem.
- A exportação do app não inclui estes arquivos; o aluno os baixa pela tela.
- O limite `MEDIA_UPLOAD_MAX` do servidor web passa a valer também para estes envios: o guia diz para mantê-lo
  em 10 MB ou mais.

## 12. Limites conhecidos

- Aluno sem vínculo não envia nem recebe.
- Sem aviso nos apps de celular (seção 10).
- No celular não há leitor de PDF dentro do app; é a folha de compartilhamento.
- PDF não é examinado além dos primeiros bytes: é um arquivo de terceiro, aberto por fora do app.

## 13. Restrições

- Sem dependência nova, no front-end ou no servidor.
- Módulo novo do servidor entra na lista `COPY` do `Dockerfile`, e cada rota no `openapi.yaml`.
- Textos novos entram nos 19 idiomas; só português e português do Brasil são traduzidos, o resto fica em inglês.
- Atualizar `CLAUDE.md`/`docs/ARCHITECTURE.md` na parte do modo personal e `docs/SELF_HOSTING.md` (backup).

## 14. Testes que a etapa precisa ter

- Matriz de permissões em todas as rotas: outro aluno, outro personal, personal desvinculado, admin, sem sessão.
- Vínculo encerrado durante o envio: nada é gravado.
- Excluir o personal mantém os arquivos; excluir o aluno apaga.
- Tipo falso (nome `.pdf`, conteúdo outro) recusado; acima de 10 MB, de 200 MB e de 300 itens recusados.
- `id` hostil (`..`, barras, vazio, longo demais) recusado sem tocar o disco.
- A extensão mostrada e baixada segue o tipo detectado, mesmo que o nome diga outra coisa.
- Repetir `POST` e `PUT` não duplica; anúncio sem bytes não aparece e expira.
- Índice estragado não é sobrescrito.
- Notificação e registro de atividade sem o nome do arquivo.
- Telas: aluno com e sem personal, botão de excluir conforme quem enviou, cartão só em aluno ativo.

## 15. Fica com quem implementa

Nomes dos módulos e componentes, o quanto extrair de `api/media.js`, o desenho exato das linhas e da tela de
envio, e os textos das notificações.
