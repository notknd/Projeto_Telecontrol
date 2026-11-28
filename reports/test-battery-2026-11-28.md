# Bateria de testes do SmartPick — 28/11/2026

## Escopo e branch

Os testes foram executados na branch local `teste`, partindo do commit de integração `bf31b39`. A branch contém os commits mais recentes observados de `backend` (`b72562e`) e `frontend` (`4734b74`, `6ab3def`), e está **4 commits à frente** de `origin/teste`. As implementações desta rodada estão locais e sem commit/push; `main` não foi alterada.

A alteração local pré-existente em `docs/HTML_INTEGRATION.md` foi preservada sem edição.

## Ambiente isolado

Foi criado [compose.test.yaml](../compose.test.yaml) para rodar o projeto em containers, com portas e volume próprios. O Compose padrão não foi alterado. No momento deste relatório, a instância está ligada e limpa, com a seed inicial:

- Frontend: `http://127.0.0.1:15173`
- API: `http://127.0.0.1:13000`
- Motor: `http://127.0.0.1:18000`
- PostgreSQL: `127.0.0.1:55432`
- Volume exclusivo: `smartpick_teste_data`
- Seed atual: 7 nós, 12 arestas, 3 produtos, 3 pedidos e nenhuma coleta

Subir ou reconstruir o ambiente:

```bash
docker compose -p smartpick-teste -f compose.yaml -f compose.test.yaml up --build -d
```

Rodar os testes de interface e integração:

```bash
npm --prefix apps/web run test:e2e
WEB_TEST_URL=http://127.0.0.1:15173 npm --prefix apps/web run test:integration
```

Para parar sem apagar os dados de teste:

```bash
docker compose -p smartpick-teste -f compose.yaml -f compose.test.yaml down
```

Para recriar somente o banco isolado de teste a partir da seed:

```bash
docker compose -p smartpick-teste -f compose.yaml -f compose.test.yaml down -v
docker compose -p smartpick-teste -f compose.yaml -f compose.test.yaml up -d
```

O Playwright Chromium foi instalado no cache local para executar os testes de navegador.

## Resultado das verificações

| Camada | Verificação | Resultado |
| --- | --- | --- |
| API | `npm --prefix services/api test` | **25 passaram, 0 falharam** |
| API | Typecheck | **Passou** |
| Motor Python | `pytest -q tests` em `services/engine` | **19 passaram** |
| Frontend | Build de produção e typecheck | **Passou** |
| Frontend | `test:e2e` com respostas simuladas | **Passou**: dashboard, erro e recálculo de rota, mapa/animação, cancelamento, edição de produto, erro de distância, falha de API e viewport móvel |
| Integração real | `test:integration` contra Compose | **Passou**: cancelar pedidos roteados e em coleta parcial, preservar baixa de estoque e histórico, invalidar rotas, criar/editar produto, fluxo de pedido/coleta, CSV, mapa e API indisponível |
| Compose | Build e saúde dos serviços | **API, motor e PostgreSQL saudáveis; frontend respondeu HTTP 200** |
| Banco | Prisma migrate status | **2 migrações encontradas; schema atualizado** |
| Repositório | `git diff --check` | **Passou** |

O fluxo com banco foi executado por UI e por chamadas HTTP à API. A coleta atualiza o estoque na mesma operação; o último item confirmado conclui o pedido e o registra no histórico.

### Funções percorridas

| Ação na interface | Caminho validado | Resultado |
| --- | --- | --- |
| Criar pedido | `POST /api/v1/orders` → PostgreSQL (`Order`, `OrderItem`) | Criado e persistido |
| Calcular rota | `POST /api/v1/routes/calculate` → API busca grafo e itens → motor `POST /internal/v1/routes/calculate` → grava rota/passos/paradas | Rota de 26 m calculada e persistida |
| Iniciar coleta | `POST /api/v1/collections` | Coleta criada e associada ao pedido/rota |
| Confirmar item | `PATCH /api/v1/collections/:id/items/:itemId` → transação atualiza coleta, item, pedido e estoque | Confirmado; estoque decrementado |
| Concluir | O último PATCH conclui automaticamente; `POST /api/v1/collections/:id/complete` também foi exercitado diretamente e respondeu de forma idempotente | Pedido `COMPLETED` |
| Histórico/CSV | `GET /api/v1/collections/history` e exportação no frontend | Registro persistido e CSV validado |
| Mapa 2D | `GET /api/v1/warehouse` fornece nós/arestas; a interface desenha o caminho persistido | Funcionou com os 7 nós da seed |
| Animação do mapa | Ação local sobre o caminho carregado; pausa, avanço, modo reduzido e perspectiva foram exercitados | Funcionou; não faz escrita na API |
| Criar produto | `POST /api/v1/products` | Produto criado e exibido |
| Endereço do produto | UUID retornado pela API associado ao nó do grafo pelo frontend | Corrigido: interface agora mostra o código/endereço, como `STORAGE-A-01` |

### Cancelamento e edição implementados nesta rodada

| Ação na interface | Caminho validado | Resultado |
| --- | --- | --- |
| Cancelar pedido roteado | `POST /api/v1/orders/:orderId/cancel` → transação em PostgreSQL altera pedido, coleta ativa e rota | Pedido `CANCELLED`; rota `INVALIDATED`; timestamp persistido |
| Cancelar pedido durante coleta parcial | Mesmo endpoint → cancela coleta `IN_PROGRESS`; mantém `OrderItem`/`CollectionItem.collectedQuantity` e não repõe estoque | Confirmado com uma unidade coletada: histórico manteve `1` e estoque permaneceu reduzido em `1` |
| Editar produto | `PATCH /api/v1/products/:productId` → Prisma atualiza campos permitidos | SKU normalizado/único; categoria opcional pode ser limpa; estoque/peso/posição validados |
| Editar produto usado em rota calculada | Atualização Prisma e invalidação de rotas `CALCULATED` associadas ao pedido | Rota ficou `INVALIDATED` e não pode iniciar coleta |
| Editar produto durante coleta ativa | Endpoint rejeita alteração com `409 PRODUCT_IN_ACTIVE_COLLECTION` | Validado nos testes de contrato |

Também foi confirmado que uma tentativa de concluir coleta antes da confirmação dos itens recebe `422 COLLECTION_NOT_READY`.

## Latência observada

Medições feitas localmente no Compose, com 20 leituras sequenciais por endpoint. São tempos de desenvolvimento, sem concorrência ou carga artificial.

| Endpoint de leitura | p50 | p95 | Máximo |
| --- | ---: | ---: | ---: |
| `/health` | 2,6 ms | 3,9 ms | 6,6 ms |
| `/api/v1/products` | 5,3 ms | 6,4 ms | 6,7 ms |
| `/api/v1/orders` | 9,8 ms | 10,8 ms | 11,9 ms |
| `/api/v1/warehouse` | 10,5 ms | 11,8 ms | 12,1 ms |
| `/api/v1/collections/history` | 9,4 ms | 11,6 ms | 13,0 ms |

| Ação real, uma amostra | Tempo | HTTP |
| --- | ---: | ---: |
| Criar pedido | 21,7 ms | 201 |
| Calcular rota (API → motor → banco) | 60,2 ms | 200 |
| Iniciar coleta | 28,7 ms | 201 |
| Confirmar item e atualizar estoque | 49,6 ms | 200 |
| Ler histórico após conclusão | 12,3 ms | 200 |

Não apareceu lentidão relevante no ambiente local. O cálculo de rota foi a ação válida mais lenta, com cerca de 60 ms nessa amostra. Isso não substitui um teste de carga nem prevê latência de produção.

## Lacunas e divergências encontradas

| Prioridade | Situação atual | Evidência e próximo passo |
| --- | --- | --- |
| Alta | Consultar distância entre endereços não funciona | O mapa mostra a falha explícita: `api.distance()` ainda lança erro; chamada a `/api/v1/warehouse/distance` retorna 404. O PRD RF07 pede essa função. |
| Alta | Comparar rota convencional com SmartPick não funciona | A rota da API contém apenas o percurso otimizado; não há cálculo/campo convencional no schema ou resposta. O PRD RF19 continua pendente. |
| Média | Gerenciar posições do armazém pela aplicação não está disponível | A API expõe o grafo ativo para leitura; nós e arestas vêm da seed/migração. O PRD RF04 pede gerenciamento, então é preciso decidir se CRUD entra no MVP ou fica explicitamente fora do escopo. |
| Média | Existe teste de integração antigo incompatível com o modelo atual | `services/api/src/warehouses.integration.test.ts` está fora da suíte padrão e só roda com `INTEGRATION_DATABASE_URL`; espera `/warehouses` e três armazéns, mas o modelo atual usa um layout ativo. Atualizar ou remover esse teste para não induzir a equipe a reintroduzir o contrato antigo. |
| Baixa | “Concluir coleta” não é um passo manual visível no fluxo normal | A confirmação do último item já conclui a coleta e leva ao histórico. O endpoint `POST /complete` foi exercitado diretamente; alinhar a expectativa do botão/documentação com a conclusão automática atual. |

O modelo de dados também contém estados `CANCELLED`, mas isso não significa que a operação esteja implementada: hoje não existe rota pública para cancelar pedido ou coleta.

## Alterações feitas nesta rodada

- Integrei `origin/backend` e `origin/frontend` localmente em `teste`; não fiz push.
- Adicionei [compose.test.yaml](../compose.test.yaml), isolando volume, portas e credenciais locais de teste.
- Corrigi a associação de `Product.warehouseNodeId` aos nós do grafo em [SmartPickApp.vue](../apps/web/src/SmartPickApp.vue), para mostrar o código de endereço recebido pelo grafo.
- Substituí o E2E antigo, que esperava uma tela de boas-vindas já removida, por um smoke test compatível com o app atual. Adicionei o comando `test:integration` em [package.json](../apps/web/package.json) e ajustei o roteiro real de [flow.mjs](../apps/web/tests/flow.mjs) para os contratos/status atuais.
- Implementei `POST /api/v1/orders/:orderId/cancel` e `PATCH /api/v1/products/:productId`, conectei as ações do catálogo/roteirização e validei cancelamento com rota e coleta ativa, baixa de estoque preservada e invalidação de rota após edição.
- Não editei arquivos de `docs/` nesta rodada. A alteração local anterior em `docs/HTML_INTEGRATION.md` continua preservada.
