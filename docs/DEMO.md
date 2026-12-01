# Demonstração do MVP

## Cenário

Um operador recebe o pedido fictício `DEMO-CONVENTIONAL` para separar três itens de escritório, uma unidade de cada:

| Ordem do pedido | Item | Posição no armazém |
| ---: | --- | --- |
| 1 | Caneca térmica | C-01 |
| 2 | Caixa organizadora | A-01 |
| 3 | Luminária de mesa | B-01 |

A ordem do pedido representa a referência convencional. SmartPick reordena as posições usando o caminho alcançável mais próximo a cada etapa.

## Preparar a aplicação

1. Na raiz do repositório, copie `.env.example` para `.env` e preencha as variáveis locais necessárias. Não compartilhe o arquivo `.env`.
2. Inicie o conjunto: `docker compose up --build -d`.
3. Aguarde os serviços ficarem saudáveis. Verifique `http://127.0.0.1:3000/health` (API), `http://127.0.0.1:8000/health` (motor) e abra `http://127.0.0.1:5173` (interface). Os comandos de ambiente e a seed estão descritos em [DEVELOPMENT.md](DEVELOPMENT.md) e [DATABASE.md](DATABASE.md).
4. Entre com o usuário seed `operador` e senha `operador123` no ambiente local. São credenciais de demonstração apenas; não as reutilize fora do ambiente local.
5. Abra **Roteirização e Coleta** e selecione `DEMO-CONVENTIONAL`. Em uma base recém-semeada, o pedido começa pendente.
6. Clique em **Calcular rota** e aguarde o painel de comparação e a planta do armazém.
7. Na planta, marque **Referência convencional** para sobrepor visualmente esse percurso ao SmartPick.

Se o pedido já estiver calculado, use **Recalcular rota** apenas quando ainda estiver no estado que permite cálculo. Em um ambiente de demonstração descartável, uma nova instalação/seed limpa permite repetir o fluxo completo. A seed existente é idempotente e preserva os estados dos registros existentes; não presuma que executá-la redefinirá o pedido.

## Resultado esperado

| Percurso | Ordem das paradas | Distância no seed inicial |
| --- | --- | ---: |
| SmartPick (`DIJKSTRA+NEAREST_NEIGHBOR`) | A-01 → B-01 → C-01 | 26 m |
| Referência (`input_order`) | C-01 → A-01 → B-01 | 50 m |

SmartPick reduz 24 m (48%) neste pedido e neste layout. O painel também apresenta o percurso total e a economia calculada. O mapa mostra as posições sobre as arestas cadastradas; a caixa **Referência convencional** permite comparar os caminhos.

### Caminhos no grafo do seed

- SmartPick: `ENTRY-01 → AISLE-A-01 → STORAGE-A-01 → AISLE-A-01 → CROSS-01 → STORAGE-B-01 → STORAGE-C-01 → EXIT-01`.
- Convencional: `ENTRY-01 → AISLE-A-01 → CROSS-01 → STORAGE-B-01 → STORAGE-C-01 → STORAGE-B-01 → CROSS-01 → AISLE-A-01 → STORAGE-A-01 → AISLE-A-01 → CROSS-01 → STORAGE-B-01 → STORAGE-C-01 → EXIT-01`.

## Roteiro de fala (2–3 minutos)

1. **Contexto (20 s):** “Este pedido pede três itens em posições diferentes; a ordem de lançamento é C, A, B.”
2. **Rota comum (30 s):** mostre 50 m e a sequência que preserva a ordem do pedido.
3. **SmartPick (40 s):** mostre 26 m e as paradas A, B, C que o algoritmo selecionou.
4. **Mapa (30 s):** ative **Referência convencional** para mostrar visualmente os dois caminhos sobre o mesmo grafo.
5. **Conclusão (20 s):** “Neste exemplo, são 24 m a menos, ou 48%. É um resultado deste pedido e deste layout; Vizinho Mais Próximo é uma heurística e não promete o menor percurso global para todos os pedidos.”

## Validação rápida antes de apresentar

- Confirme que as três rotas de saúde respondem e que a interface terminou de carregar.
- Confirme que o pedido é `DEMO-CONVENTIONAL` e contém uma unidade de cada item.
- Confirme os valores 26 m e 50 m e que ambos os caminhos terminam em `EXIT-01`.
- Confirme que o controle **Referência convencional** alterna a camada do caminho no mapa.
- Se os valores diferirem, confira o estado do grafo e dos dados seed: a documentação registra os números do layout seed atual.
