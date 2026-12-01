# Arquitetura do SmartPick

## Componentes e responsabilidades

```mermaid
flowchart LR
  operador[Operador / gestor] -->|navegador| web[apps/web · Vue 3 + TypeScript]
  web -->|REST /api/v1| api[services/api · Fastify + TypeScript]
  api -->|Prisma| db[(PostgreSQL)]
  api -->|REST interno · grafo + paradas| engine[services/engine · FastAPI + Python]
  engine -->|rota, paradas e distância| api
  api -->|JSON de negócio| web
```

| Componente | Responsabilidade |
| --- | --- |
| `apps/web` | Interface para pedidos, catálogo, planta do armazém, rotas, coleta e histórico. Não acessa o banco nem calcula a rota oficial. |
| `services/api` | API de negócio, validação de estados e dados, leitura/escrita via Prisma e integração com o motor. |
| `services/engine` | Validação do grafo recebido e cálculo de caminhos/ordem das paradas. Não conhece pedidos, produtos ou PostgreSQL. |
| `db` | PostgreSQL, persistência do catálogo, grafo, pedidos, rotas e coletas. |

## Cálculo e persistência de uma rota

```mermaid
sequenceDiagram
  actor operador as Operador
  participant web as Vue / navegador
  participant api as API Fastify
  participant db as PostgreSQL / Prisma
  participant engine as Motor FastAPI
  operador->>web: Seleciona pedido e calcula rota
  web->>api: POST /api/v1/routes/calculate {orderId}
  api->>db: Busca pedido, produtos e grafo ativo
  db-->>api: Itens ordenados e arestas dirigidas
  api->>engine: Calcula rota nearest_neighbor
  engine-->>api: Caminho otimizado e distância
  api->>engine: Calcula referência input_order
  engine-->>api: Caminho convencional e distância
  api->>db: Persiste rota, passos, paradas e itens; muda pedido para ROUTED
  db-->>api: Rota persistida
  api-->>web: Duas distâncias e os caminhos
  web-->>operador: Mapa e comparação de percursos
```

A API só persiste a rota se a resposta do motor passar pelas validações de contrato. Rotas e passos ficam associados ao pedido para que o histórico continue consultável. Mudanças relevantes no grafo ou nos produtos podem invalidar rotas ainda não iniciadas.

## Coleta e atualização do estoque

```mermaid
sequenceDiagram
  actor operador as Operador
  participant web as Vue / navegador
  participant api as API Fastify
  participant db as PostgreSQL / Prisma
  operador->>web: Inicia coleta da rota calculada
  web->>api: POST /api/v1/collections
  api->>db: Cria coleta e itens; pedido COLLECTING; rota IN_USE
  operador->>web: Registra a quantidade coletada
  web->>api: PATCH /api/v1/collections/{id}/items/{itemId}
  api->>db: Atualiza item e estoque na mesma transação
  db-->>api: Estado atualizado
  api-->>web: Progresso da coleta
  Note over api,db: Ao completar todos os itens, coleta, pedido e rota passam a COMPLETED
```

## Execução local

Docker Compose é a configuração recomendada para executar o sistema integrado. O serviço da API acessa `db:5432` e `engine:8000` pela rede interna do Compose; o navegador acessa o frontend e a API pelo proxy do Vite. O Compose aplica as migrações Prisma e executa a seed ao iniciar a API.

| Serviço | Porta padrão no host | Checagem |
| --- | ---: | --- |
| Web/Vite | `5173` | Página inicial HTTP 200 |
| API | `3000` | `GET /health` |
| Motor | `8000` | `GET /health` |
| PostgreSQL | `5433` no Compose; `5432` no modo nativo | `pg_isready` |

Para a composição isolada de testes, consulte [TESTING.md](TESTING.md): ela usa as portas 15173, 13000, 18000 e 55432 e o projeto Compose `smartpick-teste`.

## Persistência e limites

O banco usa um único layout ativo do armazém. `WarehouseNode` representa entrada, saída, corredores, cruzamentos e posições de armazenamento; `WarehouseEdge` representa conexões dirigidas com peso em metros. Arestas de ida e volta são registros separados. Cada produto aponta para uma posição `STORAGE` ativa.

O MVP não faz reserva de estoque ao criar um pedido: a baixa acontece quando a quantidade coletada é confirmada. O motor não guarda dados entre chamadas e recebe do backend apenas uma cópia dos nós, arestas, paradas e estratégia da rota.

## Referências técnicas

- [Contrato da API](API.md)
- [Algoritmo de roteirização](ROUTING_ALGORITHM.md)
- [Modelo de dados](DATA_MODEL.md)
- [Modelo do armazém](WAREHOUSE_MODEL.md)
- [Execução e testes locais](TESTING.md)
