# Desenvolvimento local

## Atualização para a integração HTML

Para esta branch, use primeiro o [README](../README.md) atualizado. A interface é funcional e consome somente `/api/v1`; configure `API_PROXY_TARGET` no processo Vite se o Node não estiver em `127.0.0.1:3000`. O comando `npm run dev` da API carrega `.env` da raiz. Prepare migrações/seed antes de iniciar. No Compose, o motor deixou de publicar porta no host: verifique-o com `docker compose exec engine python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/health').read())"`. As referências abaixo a abrir `/docs`/porta 8000 no host aplicam-se somente à execução nativa. A suíte de seed preserva dados operacionais, mesmo quando houver mais registros que os da demonstração inicial.

Esta página define o fluxo oficial do SmartPick enquanto o MVP estiver em construção: tudo deve funcionar no computador local, sem Cloudflare, túnel ou serviço externo. A branch de integração é `main`; toda nova branch de tarefa deve partir dela. Docker Compose é o caminho recomendado para iniciar os quatro serviços juntos; a execução nativa existe para depuração.

## Pré-requisitos

| Ferramenta | Uso | Versão recomendada |
| --- | --- | --- |
| Git | Obter e compartilhar o código | versão atual |
| Node.js | API e frontend | 22 LTS |
| Python | Motor de rotas | 3.13+ |
| Docker Desktop | Executar a composição local completa | versão atual |
| PostgreSQL | Banco local para a execução nativa (opcional ao usar Docker) | 17+ |

Confirme as ferramentas instaladas:

```powershell
git --version
node --version
npm.cmd --version
python --version
psql --version
docker --version
```

> Cloudflare não é pré-requisito desta fase. Docker Desktop é recomendado para a execução local completa.

## Executar tudo com Docker

Na raiz do repositório, execute:

```powershell
docker compose up --build -d
```

A composição aguarda o PostgreSQL, aplica a migração Prisma, roda a seed idempotente e inicia motor, API e frontend. Verifique:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/health
Start-Process http://127.0.0.1:5173
docker compose ps
```

Para parar, preserve os dados locais e execute `docker compose down`. Use `docker compose down -v` somente quando quiser apagar deliberadamente o banco de demonstração.

## Primeiro acesso

```powershell
git clone https://github.com/notknd/Projeto_Telecontrol.git
cd Projeto_Telecontrol
git switch main
Copy-Item .env.example .env
```

O `.env` é exclusivamente local. Não inclua senhas, tokens ou o seu conteúdo em commits, PRs ou conversas.

## Atualizar a base antes de desenvolver

Toda tarefa nova deve partir da integração mais recente, não de uma branch histórica:

```powershell
git switch main
git pull --ff-only origin main
git switch -c feature/issue-N-descricao
```

Para avaliar uma entrega em outra branch, compare-a com `main` antes de reutilizar o código. Uma issue fechada não comprova, por si só, que o trabalho está integrado:

```powershell
git fetch --all --prune
git merge-base main origin/NOME-DA-BRANCH
git diff --stat main...origin/NOME-DA-BRANCH
```

Se não houver ancestral comum, não faça merge direto. Reaplique a mudança sobre `main`, valide os testes e abra uma PR de integração.

## Banco de dados local

O schema Prisma, a migração inicial e o seed foram entregues nas issues #6 e #7. Instale PostgreSQL localmente e crie o usuário e banco com os mesmos valores do `.env`:

```powershell
psql -U postgres -c "CREATE ROLE smartpick LOGIN PASSWORD 'change-this-local-password';"
psql -U postgres -c "CREATE DATABASE smartpick OWNER smartpick;"
```

Se já existirem, não repita esses comandos. Em seguida, na raiz do projeto, instale as dependências e aplique os dados de demonstração:

```powershell
Set-Location services/api
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
```

`db:migrate` é o comando de desenvolvimento e aplica a migração inicial em um banco vazio. Em ambientes que só devem aplicar migrações já versionadas, use `npm run db:deploy`. Execute `npm run db:seed` uma segunda vez para confirmar que a seed não cria duplicações. Veja [DATABASE.md](DATABASE.md) para os cenários carregados e as restrições do schema.

## Iniciar todos os serviços

Na raiz do projeto:

```powershell
.\scripts\start-local.ps1
```

Na primeira vez, o script instala dependências Node, cria o ambiente virtual Python e instala os requisitos do motor. Depois abre três janelas de PowerShell, uma para cada serviço. Essas janelas não carregam o perfil do PowerShell e usam `Bypass` apenas durante a sessão, sem alterar a política de execução do computador. Para reiniciar sem reinstalar dependências, use:

```powershell
.\scripts\start-local.ps1 -SkipInstall
```

| Serviço | Endereço |
| --- | --- |
| Frontend Vue | http://127.0.0.1:5173 |
| API Fastify | http://127.0.0.1:3000/health |
| Motor FastAPI | http://127.0.0.1:8000/health |
| PostgreSQL | `127.0.0.1:5432` |

Confirme a saúde dos serviços antes de desenvolver:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/health
Invoke-RestMethod http://127.0.0.1:8000/health
```

Para parar, pressione `Ctrl+C` em cada uma das três janelas abertas pelo script.

## Execução manual

Se precisar depurar somente um serviço, use terminais separados.

```powershell
# API
Set-Location services/api
npm.cmd install
npm.cmd run dev

# Motor
Set-Location services/engine
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Frontend
Set-Location apps/web
npm.cmd install
npm.cmd run dev
```

## Testes obrigatórios antes do pull request

Instale o Chromium do Playwright uma vez:

```powershell
Set-Location apps/web
npx playwright install chromium
Set-Location ../..
```

Na raiz do repositório, execute:

```powershell
.\scripts\test-local.ps1
```

O script valida typecheck, testes e build da API; testes do motor; typecheck, build e smoke test de navegador do frontend; e `git diff --check`. O smoke test usa respostas de API simuladas.

Para construir e testar a integração real com PostgreSQL, API, motor e frontend, execute:

```powershell
\.\scripts\test-integration.ps1
```

Esse comando usa a composição isolada `smartpick-teste`, com portas e volume próprios, confirma os health checks do banco, API e motor e roda `test:integration` pelo navegador contra os serviços locais. A instância permanece ativa para inspeção; encerre-a com `docker compose -f compose.yaml -f compose.test.yaml -p smartpick-teste down`. Isso mantém o volume de teste. Não use `down -v` se quiser preservar os dados.

O script `scripts/test-compose.ps1` valida separadamente a composição padrão e a idempotência da seed; ele opera sobre o banco padrão do Compose. Os critérios automatizados, os resultados observados e as limitações estão detalhados em [TESTING.md](TESTING.md).

## Roteiro para apresentação local

Use este roteiro antes e durante a demonstração ao professor:

```powershell
# 1. Iniciar todo o ambiente e aplicar migração/seed automaticamente.
docker compose up --build -d

# 2. Executar a prova automatizada de integração local.
.\scripts\test-compose.ps1

# 3. Exibir que os serviços continuam ativos.
docker compose ps
```

O teste deve terminar com `Suíte da composição local concluída com sucesso.` e informar `7|12|3|3`, que significa, respectivamente, 7 nós, 12 arestas, 3 produtos e 3 pedidos após rodar a seed novamente. Isso demonstra que os dados de teste são repetíveis, sem duplicação.

Abra os seguintes endereços durante a apresentação:

| Endereço | O que comprova |
| --- | --- |
| `http://127.0.0.1:5173` | O frontend Vue é servido localmente. |
| `http://127.0.0.1:3000/health` | A API Fastify responde com `status: ok`. |
| `http://127.0.0.1:8000/health` | O motor FastAPI responde com `status: ok`. |
| `http://127.0.0.1:8000/docs` | Os contratos HTTP disponíveis no motor podem ser inspecionados e testados. |

Também é possível mostrar as respostas de saúde no terminal:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/health
Invoke-RestMethod http://127.0.0.1:8000/health
```

Explique o limite com precisão: o fluxo automatizado de pedido, cálculo de rota e coleta está coberto por testes locais. Isso comprova o comportamento no ambiente de teste, mas não substitui uma demonstração manual do MVP.

O teste integrado de navegador cobre a criação do pedido, cálculo de rota, coleta, persistência do histórico, operações de produto e cenários extremos de roteirização. Consulte [TESTING.md](TESTING.md) para ver o escopo exato e as limitações.

## Desenvolvimento por issue

1. Atualize a branch de integração: `git switch main` e `git pull origin main`.
2. Crie sua branch a partir dela, por exemplo `feature/issue-15-dijkstra`.
3. Identifique os arquivos envolvidos e os critérios de aceite da issue.
4. Implemente alterações restritas ao escopo da issue e revise o diff antes de commitar.
5. Execute `.\scripts\test-local.ps1`, valide também `npm run db:validate` quando alterar o schema, envie sua branch e abra um PR para `main`.
6. Use `Closes #NUMERO` somente quando o trabalho realmente cumprir os critérios de aceite.

## Cloudflare e implantação

Cloudflare e qualquer publicação externa são posteriores ao MVP. O `compose.yaml` é exclusivamente a composição reproduzível para execução local e não publica serviços na internet.

## Problemas comuns

| Sintoma | Ação |
| --- | --- |
| `psql` não é reconhecido | Instale PostgreSQL e abra um novo PowerShell. |
| Porta 3000, 5173 ou 8000 ocupada | Feche o processo local que a usa antes de iniciar o script. |
| O ambiente Python não inicia | Execute `Set-ExecutionPolicy -Scope Process Bypass` e tente novamente no mesmo terminal. |
| Dependências Node inconsistentes | Apague somente o `node_modules` do serviço afetado e execute `npm.cmd install` novamente. |
| O frontend não abre | Confirme que o terminal do Vite está ativo e acesse `http://127.0.0.1:5173`. |
