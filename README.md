# SmartPick — Projeto Telecontrol

Aplicação para organizar pedidos e apoiar a coleta em armazéns. O frontend Vue conversa com a API Fastify; a API acessa PostgreSQL via Prisma e chama o motor FastAPI para calcular rotas com Dijkstra e `nearest_neighbor`.

## O que já dá para testar

A interface conectada consulta produtos e pedidos, calcula e persiste uma rota, inicia a coleta, registra a quantidade total de cada item e atualiza o histórico. A API também tem endpoints para cadastro de produtos e pedidos.

O frontend consulta a API para exibir o armazém, calcular rotas, acompanhar coletas e consultar o histórico. O fluxo integrado de pedidos e coleta é coberto por testes de navegador contra a API e o banco locais.

## Executar com Docker Compose

```bash
docker compose up --build -d
docker compose ps
```

Abra o endereço definido em `WEB_PORT` no `.env`. A API e o motor usam as portas internas 3000 e 8000; o Compose encaminha o tráfego do navegador à API.

Para parar sem apagar o banco:

```bash
docker compose down
```

## Execução nativa

Copie `.env.example` para `.env`, inicie PostgreSQL e rode:

```bash
npm --prefix services/api ci
npm --prefix services/api run db:generate
npm --prefix services/api run db:deploy
npm --prefix services/api run db:seed
npm --prefix apps/web ci
```

Inicie o motor, a API e o frontend em terminais separados:

```bash
cd services/engine && python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
npm --prefix services/api run dev
npm --prefix apps/web run dev
```

## Verificações

Instale o navegador do Playwright uma vez antes de executar os testes de interface:

```bash
cd apps/web
npx playwright install chromium
cd ../..
```

Na raiz do repositório, rode as verificações de cada serviço e o smoke test do frontend:

```powershell
.\scripts\test-local.ps1
```

Para subir a composição isolada, verificar a saúde dos serviços e executar o fluxo real de ponta a ponta:

```powershell
.\scripts\test-integration.ps1
```

O ambiente de integração usa portas próprias (`15173` frontend, `13000` API, `18000` motor, `55432` banco) e o projeto Compose `smartpick-teste`. Para encerrá-lo sem apagar os dados de teste:

```powershell
docker compose -f compose.yaml -f compose.test.yaml -p smartpick-teste down
```

As mesmas verificações são executadas automaticamente em pushes e pull requests pelo [workflow de qualidade](.github/workflows/quality.yml). Os comandos e resultados validados estão em [TESTING.md](docs/TESTING.md). Consulte também [contratos da API](docs/API.md), [modelo de dados](docs/DATA_MODEL.md) e [desenvolvimento local](docs/DEVELOPMENT.md).
