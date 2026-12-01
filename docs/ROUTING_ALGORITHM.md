# Algoritmo de roteirização

## Modelo do problema

O armazém é um grafo dirigido e ponderado. Nós representam entradas, saídas, corredores, cruzamentos e posições de armazenamento. Cada aresta declara explicitamente a direção e a distância em metros; uma ligação de volta só existe quando há outra aresta. Coordenadas servem para desenhar a planta e não criam conexões nem determinam o custo do trajeto.

O backend agrupa os itens do pedido por posição de armazenamento. Se mais de um produto estiver na mesma posição, há uma parada com todos esses produtos. O pedido também define uma sequência convencional estável por item. A rota parte da entrada ativa e termina na saída ativa.

## SmartPick: Dijkstra e Vizinho Mais Próximo

O motor repete estes passos até visitar todas as posições:

1. A partir do nó atual, calcula com Dijkstra o menor caminho para cada posição ainda não visitada.
2. Escolhe a posição alcançável com menor distância de caminho.
3. Em empate, escolhe o identificador de nó em ordem lexicográfica para o resultado ser determinístico.
4. Acrescenta o trecho ao percurso e continua a partir dessa posição.
5. Depois da última parada, calcula com Dijkstra o trecho até a saída.

Dijkstra calcula o menor trecho entre dois nós; Vizinho Mais Próximo decide a ordem das paradas. O motor devolve o caminho completo, a sequência das paradas, a distância total e a estratégia. A API valida o resultado e persiste o caminho SmartPick e a referência convencional.

## Referência convencional

Para comparação, a API chama o mesmo motor com `strategy: "input_order"`. O motor visita as paradas na ordem original dos itens do pedido e usa Dijkstra para cada trecho e para chegar à saída. Essa referência é calculada separadamente: se a ordem convencional não puder ser percorrida, a rota SmartPick válida ainda pode ser salva, com os campos convencionais nulos.

## Limitações

Vizinho Mais Próximo é uma heurística gulosa: escolhe o melhor próximo passo, mas não garante o menor percurso global entre todas as ordens possíveis. A comparação com a ordem do pedido mede um cenário específico; não significa que a rota SmartPick sempre será menor que toda alternativa. Os resultados dependem do grafo e das distâncias cadastradas. Alterar o layout ou suas arestas pode mudar os dois percursos.

Com `k` posições de coleta, o motor executa até `k(k+1)/2` buscas de caminho para testar os candidatos a cada escolha, mais a busca final. Cada Dijkstra tem custo usual `O((V + E) log V)` com fila de prioridade; a implementação usa heap. Para o grafo pequeno do MVP, isso é adequado; uma otimização posterior poderia calcular distâncias entre os nós relevantes uma vez.

## Exemplo reproduzível

O pedido semeado `DEMO-CONVENTIONAL` é composto por Caneca térmica (C), Caixa organizadora (A) e Luminária de mesa (B), nesta ordem. No grafo inicial do seed, Vizinho Mais Próximo visita A, B e C e percorre **26 m**. A referência que conserva C, A e B percorre **50 m**: redução de **24 m (48%) neste exemplo**. Consulte [DEMO.md](DEMO.md) para repetir e apresentar a comparação na interface.

Implementação: `services/engine/app/routes.py` e `services/engine/app/main.py`. Integração e persistência: `services/api/src/routes/calculate-route.ts` e `services/api/src/routes/route-data-source.ts`. Contratos: [API.md](API.md).
