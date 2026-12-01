# Testes e verificações locais

Esta página descreve os comandos que o repositório usa para verificar os serviços, o que cada teste cobre e os resultados executados em 1º de dezembro de 2026.

## Requisitos

- Node.js 22 e npm;
- Python 3.13 com os pacotes de `services/engine/requirements-dev.txt`;
- Docker Desktop com Docker Compose v2;
- Chromium instalado pelo Playwright para os testes de navegador.

Instale o Chromium em `apps/web` uma vez:

```powershell
Set-Location apps/web
npx playwright install chromium
Set-Location ../..
```

## Suíte local por serviço

Na raiz do repositório, execute:

```powershell
.\scripts\test-local.ps1
```

O script interrompe a execução no primeiro comando que falhar e roda:

- API: typecheck, testes Node e build TypeScript;
- motor Python: suíte `pytest`;
- frontend: typecheck, build de produção e `test:e2e`;
- validação de whitespace do diff com `git diff --check`.

O `test:e2e` inicia um Vite temporário e simula as respostas da API. Ele valida as interações da interface sem depender do banco.

## Integração real com Docker

Execute:

```powershell
.\scripts\test-integration.ps1
```

O comando constrói e inicia a composição isolada `smartpick-teste` a partir de `compose.yaml` e `compose.test.yaml`. Ela aplica migrações e seed no banco separado e usa estas portas locais:

| Serviço | Endereço |
| --- | --- |
| Frontend | `http://127.0.0.1:15173` |
| API | `http://127.0.0.1:13000` |
| Motor | `http://127.0.0.1:18000` |
| PostgreSQL | `127.0.0.1:55432` |

O script valida PostgreSQL, API, motor e frontend e executa `npm run test:integration` contra o frontend. Esse teste usa o navegador real, a API, o motor e o banco. Ele cobre pedido e rota normais, cancelamento, persistência de coleta/histórico e produtos, além de pedidos com 1 produto, 15 produtos, produtos em posições vizinhas e produtos em zonas distantes.

A instância isolada permanece ativa após o teste para inspeção. Para pará-la sem apagar os dados:

```powershell
docker compose -f compose.yaml -f compose.test.yaml -p smartpick-teste down
```

Não use `down -v` se quiser preservar o volume local de teste.

O script existente `scripts/test-compose.ps1` cobre separadamente a composição padrão e a idempotência da seed. Ele usa o banco padrão definido em `compose.yaml`; prefira o script isolado acima para testes descartáveis.

## Verificação automatizada

O workflow [.github/workflows/quality.yml](../.github/workflows/quality.yml) executa em cada push e pull request:

1. typecheck, testes e build da API;
2. testes Python do motor;
3. typecheck, build e smoke test do frontend;
4. construção da composição isolada, health checks e teste ponta a ponta integrado.

Qualquer comando não zero interrompe o job. O workflow remove os containers da composição isolada ao final, inclusive quando uma etapa falha. A execução remota do workflow ocorre quando as alterações forem enviadas ao GitHub; ainda não há resultado de Actions para estas alterações locais.

## Resultados executados nesta revisão

| Área | Comando/validação | Resultado |
| --- | --- | --- |
| API | `npm run typecheck` | Passou |
| API | `npm test` | 32 passaram, 0 falharam, 1 ignorado por depender de `INTEGRATION_DATABASE_URL` |
| API | `npm run build` | Passou |
| Motor | `python -m pytest` | 20 passaram; um aviso de descontinuação de dependência |
| Frontend | `npm run typecheck` e `npm run build` | Passaram |
| Frontend | `npm run test:e2e` | Passou com API simulada |
| Integração | `npm run test:integration` contra o Compose isolado | Passou, incluindo os quatro casos da issue #37 |
| Compose | Estado dos serviços de teste | PostgreSQL, API e motor saudáveis; frontend respondeu e foi acessado pelo Playwright |
| Diff | `git diff --check` | Passou |

O teste de API marcado como ignorado é `services/api/src/warehouses.integration.test.ts`; sua configuração depende de `INTEGRATION_DATABASE_URL` e espera um contrato de múltiplos armazéns diferente da seed ativa desta branch. A integração ponta a ponta exercita o contrato atual com a base migrada e seedada. A suíte padrão não mascara falhas: a contagem do teste ignorado é reportada pelo Node, e o workflow também executa o fluxo integrado real.
