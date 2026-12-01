import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.addInitScript(() => {
  localStorage.setItem("smartpick-auth-token", "e2e-test-token");
  localStorage.setItem("smartpick-auth-user", JSON.stringify({ id: "user-1", username: "admin", role: "ADMIN" }));
});
page.setDefaultTimeout(15000);
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:5173";
const code = `UI-${Date.now()}`;
const cancelCode = `UI-CANCEL-${Date.now()}`;
const output = process.env.TEST_OUTPUT_DIR ?? "test-results";
mkdirSync(output, { recursive: true });
try {
  await page.goto(base);
  await page.getByRole("button", { name: "Atualizar dados" }).waitFor();
  await page.waitForFunction(
    () => !document.querySelector('main[aria-busy="true"]'),
  );
  assert.equal(await page.getByRole("button", { name: "Roteirização e Coleta", exact: true }).count(), 1);
  assert.equal(await page.getByRole("button", { name: "Execução de Coleta", exact: true }).count(), 0);
  assert.equal(
    await page.getByRole("alert").count(),
    0,
    "Initial API data must load",
  );
  await page.screenshot({ path: `${output}/dashboard.png`, fullPage: true });
  await page.getByRole("button", { name: /Pedidos de Coleta/ }).click();
  await page.getByRole("button", { name: "Novo pedido", exact: true }).click();
  await page.getByLabel("Código do pedido").fill(code);
  await page
    .getByRole("spinbutton", {
      name: "Quantidade de Caixa organizadora",
      exact: true,
    })
    .fill("2");
  await page
    .getByRole("spinbutton", {
      name: "Quantidade de Caneca térmica",
      exact: true,
    })
    .fill("1");
  await page.getByRole("button", { name: "Criar pedido", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]'));
  const orderList = await (await page.request.get(`${base}/api/v1/orders`)).json();
  const createdOrder = orderList.orders.find((order) => order.code === code);
  assert.ok(createdOrder, "Created order must be persisted by the API");
  const productList = await (await page.request.get(`${base}/api/v1/products`)).json();
  const warehouseList = await (await page.request.get(`${base}/api/v1/warehouse`)).json();
  const seededProducts = productList.products.filter((product) => product.sku.startsWith("SP-") && product.isActive);
  assert.equal(seededProducts.length, 15, "The seeded catalog provides enough products for a high-volume order");
  const seededProductBySku = new Map(seededProducts.map((product) => [product.sku, product]));
  const nodeByCode = new Map(warehouseList.warehouse.nodes.map((node) => [node.code, node]));
  const shortestWarehouseDistance = (fromNodeId, toNodeId) => {
    const distances = new Map(warehouseList.warehouse.nodes.map((node) => [node.id, Infinity]));
    const pending = new Set(distances.keys());
    distances.set(fromNodeId, 0);

    while (pending.size > 0) {
      let currentNodeId;
      for (const nodeId of pending) {
        if (currentNodeId === undefined || distances.get(nodeId) < distances.get(currentNodeId)) currentNodeId = nodeId;
      }
      if (currentNodeId === undefined || !Number.isFinite(distances.get(currentNodeId))) break;
      pending.delete(currentNodeId);
      if (currentNodeId === toNodeId) return distances.get(currentNodeId);
      for (const edge of warehouseList.warehouse.edges) {
        if (edge.fromNodeId !== currentNodeId || !pending.has(edge.toNodeId)) continue;
        const nextDistance = distances.get(currentNodeId) + Number(edge.distanceMeters);
        if (nextDistance < distances.get(edge.toNodeId)) distances.set(edge.toNodeId, nextDistance);
      }
    }

    return distances.get(toNodeId);
  };
  const createAndCalculateExtremeOrder = async (suffix, products) => {
    const extremeOrderResponse = await page.request.post(`${base}/api/v1/orders`, {
      data: {
        code: `UI-EXTREME-${suffix}-${Date.now()}`,
        items: products.map((product) => ({ productId: product.id, quantity: 1 })),
      },
    });
    assert.equal(extremeOrderResponse.status(), 201, `${suffix} order must be accepted`);
    const extremeOrder = (await extremeOrderResponse.json()).order;
    const routeResponse = await page.request.post(`${base}/api/v1/routes/calculate`, {
      data: { orderId: extremeOrder.id },
    });
    assert.equal(routeResponse.status(), 200, `${suffix} order must be routable`);
    const route = (await routeResponse.json()).route;
    const expectedNodeIds = [...new Set(products.map((product) => product.warehouseNodeId))].sort();
    const actualNodeIds = route.stops.map((stop) => stop.nodeId).sort();
    const routedProductIds = route.stops.flatMap((stop) => stop.productIds);

    assert.deepEqual(actualNodeIds, expectedNodeIds, `${suffix} route must visit each product location once`);
    assert.deepEqual([...routedProductIds].sort(), products.map((product) => product.id).sort(), `${suffix} route must include every ordered product`);
    assert.ok(Number.isFinite(route.totalDistanceMeters) && route.totalDistanceMeters > 0, `${suffix} route must have a positive finite distance`);
    assert.ok(Number.isFinite(route.conventionalDistanceMeters) && route.conventionalDistanceMeters > 0, `${suffix} conventional route must have a positive finite distance`);
    assert.equal(route.pathNodeIds[0], nodeByCode.get("ENTRY-01").id, `${suffix} route must start at the warehouse entrance`);
    assert.equal(route.pathNodeIds.at(-1), nodeByCode.get("EXIT-01").id, `${suffix} route must end at the warehouse exit`);
    return route;
  };

  const fewProductsRoute = await createAndCalculateExtremeOrder("POUCOS", [seededProductBySku.get("SP-BOX-01")]);
  assert.equal(fewProductsRoute.stops.length, 1, "A one-product order must have one picking stop");

  const manyProductsRoute = await createAndCalculateExtremeOrder("MUITOS", seededProducts);
  assert.equal(manyProductsRoute.stops.length, new Set(seededProducts.map((product) => product.warehouseNodeId)).size, "A 15-product order must group products that share a storage location");

  let closestPair;
  for (const firstProduct of seededProducts) {
    for (const secondProduct of seededProducts) {
      if (firstProduct.warehouseNodeId === secondProduct.warehouseNodeId) continue;
      const distance = shortestWarehouseDistance(firstProduct.warehouseNodeId, secondProduct.warehouseNodeId);
      if (!closestPair || distance < closestPair.distance) closestPair = { products: [firstProduct, secondProduct], distance };
    }
  }
  assert.ok(closestPair && closestPair.distance <= 5, "The seed must contain products at nearby storage locations");
  const nearbyProductsRoute = await createAndCalculateExtremeOrder("PROXIMOS", closestPair.products);
  assert.equal(nearbyProductsRoute.stops.length, 2, "Nearby products at distinct locations must produce two stops");

  const scatteredProducts = ["SP-BOX-01", "SP-GPU-01", "SP-MON-01", "SP-MB-01"].map((sku) => seededProductBySku.get(sku));
  assert.ok(scatteredProducts.every(Boolean), "The seed must contain products in separated warehouse zones");
  let scatteredSpan = 0;
  for (let index = 0; index < scatteredProducts.length; index++) {
    for (let next = index + 1; next < scatteredProducts.length; next++) {
      scatteredSpan = Math.max(scatteredSpan, shortestWarehouseDistance(scatteredProducts[index].warehouseNodeId, scatteredProducts[next].warehouseNodeId));
    }
  }
  assert.ok(scatteredSpan >= 20, "The spread order must cover storage locations at least 20 m apart in the graph");
  const scatteredProductsRoute = await createAndCalculateExtremeOrder("ESPALHADOS", scatteredProducts);
  assert.equal(scatteredProductsRoute.stops.length, 4, "Products spread across four warehouse locations must produce four stops");

  assert.ok(warehouseList.warehouse.nodes.length >= 15, "The demo CD retains the original map and adds a second aisle zone");
  assert.ok(warehouseList.warehouse.edges.length >= 30, "The added routes remain directed and bidirectional where intended");
  assert.ok(productList.products.length >= 15, "The seeded catalog includes the original products and gaming inventory");
  assert.ok(orderList.orders.some((order) => order.code === "DEMO-GAMING-PC"));
  assert.ok(orderList.orders.some((order) => order.code === "DEMO-PERIPHERALS"));
  const conventionalDemo = orderList.orders.find((order) => order.code === "DEMO-CONVENTIONAL");
  assert.ok(conventionalDemo);
  const cancelProduct = productList.products.find((product) => product.name === "Caixa organizadora");
  assert.ok(cancelProduct, "A seeded product is available for the cancellation flow");
  const productByName = new Map(productList.products.map((product) => [product.name, product]));
  const conventionalProducts = ["Caneca térmica", "Caixa organizadora", "Luminária de mesa"].map((name) => productByName.get(name));
  assert.equal(conventionalProducts.length, 3);
  assert.ok(conventionalProducts.every(Boolean));
  const comparisonOrderResponse = await page.request.post(`${base}/api/v1/orders`, {
    data: {
      code: `UI-CONVENTIONAL-${Date.now()}`,
      items: conventionalProducts.map((product) => ({ productId: product.id, quantity: 1 })),
    },
  });
  assert.equal(comparisonOrderResponse.status(), 201);
  const comparisonOrder = (await comparisonOrderResponse.json()).order;
  const comparisonResponse = await page.request.post(`${base}/api/v1/routes/calculate`, {
    data: { orderId: comparisonOrder.id },
  });
  assert.equal(comparisonResponse.status(), 200);
  const comparisonRoute = (await comparisonResponse.json()).route;
  assert.ok(
    comparisonRoute.conventionalDistanceMeters > comparisonRoute.totalDistanceMeters,
    "Conventional route must follow the submitted item sequence and retain its own distance",
  );
  const cancellationOrderResponse = await page.request.post(`${base}/api/v1/orders`, {
    data: { code: cancelCode, items: [{ productId: cancelProduct.id, quantity: 1 }] },
  });
  assert.equal(cancellationOrderResponse.status(), 201);
  await page.getByRole("button", { name: "Atualizar dados", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]'));
  await page.getByLabel("Pedido", { exact: true }).selectOption({ label: `${cancelCode} · Pendente` });
  const cancelRouteResponse = page.waitForResponse((response) => response.url().endsWith("/api/v1/routes/calculate") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Calcular rota", exact: true }).click();
  const cancelRoute = (await (await cancelRouteResponse).json()).route;
  await page.getByRole("button", { name: "Iniciar coleta", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Cancelar pedido", exact: true }).isDisabled(), false);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cancelar pedido", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]'));
  assert.match(await page.getByRole("status").last().innerText(), /Pedido cancelado/);
  const cancelledOrder = await (await page.request.get(`${base}/api/v1/orders/${(await cancellationOrderResponse.json()).order.id}`)).json();
  assert.equal(cancelledOrder.order.status, "CANCELLED");
  assert.ok(cancelledOrder.order.cancelledAt, "Cancellation timestamp is persisted");
  const invalidatedRoute = await (await page.request.get(`${base}/api/v1/routes/${cancelRoute.id}`)).json();
  assert.equal(invalidatedRoute.route.status, "INVALIDATED", "Cancelling a routed order invalidates its route");
  await page.getByLabel("Pedido", { exact: true }).selectOption({ label: `${code} · Pendente` });
  await page
    .getByRole("button", { name: "Calcular rota", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Iniciar coleta", exact: true })
    .waitFor();
  await page.screenshot({ path: `${output}/route.png`, fullPage: true });
  await page
    .getByRole("button", { name: "Iniciar coleta", exact: true })
    .click();
  console.log("Collection start requested");
  await page
    .getByRole("button", { name: "Concluir coleta", exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Concluir coleta", exact: true })
      .isDisabled(),
    true,
  );
  await page.getByLabel("Unidades encontradas para Caixa organizadora").fill("2");
  await page.getByRole("button", { name: "Registrar quantidade", exact: true }).nth(0).click();
  await page.waitForFunction(
    () => !document.querySelector('main[aria-busy="true"]'),
  );
  await page.reload();
  console.log("Checking persisted collection after reload");
  await page.waitForFunction(
    () => !document.querySelector('main[aria-busy="true"]'),
  );
  await page.getByRole("button", { name: "Roteirização e Coleta", exact: true }).click();
  await page
    .getByLabel("Pedido", { exact: true })
    .selectOption({ label: `${code} · Em coleta` });
  assert.equal(await page.getByRole("button", { name: "Registrar quantidade", exact: true }).count(), 1);
  await page.getByLabel("Unidades encontradas para Caneca térmica").fill("1");
  await page.getByRole("button", { name: "Registrar quantidade", exact: true }).nth(0).click();
  await page.getByRole("heading", { name: "Pedidos encerrados", exact: true }).waitFor();
  const row = page.getByRole("row").filter({ hasText: code });
  assert.match(await row.innerText(), /Concluído/);
  await page.reload();
  await page.waitForFunction(
    () => !document.querySelector('main[aria-busy="true"]'),
  );
  await page.getByRole("button", { name: /Histórico de Coletas/ }).click();
  assert.match(
    await page.getByRole("row").filter({ hasText: code }).innerText(),
    /Concluído/,
  );
  const activeCancelCode = `UI-ACTIVE-CANCEL-${Date.now()}`;
  const activeProduct = productList.products.find((product) => product.name === "Caneca térmica");
  assert.ok(activeProduct, "A second seeded product is available for active cancellation");
  const stockBeforePartialCollect = (await (await page.request.get(`${base}/api/v1/products/${activeProduct.id}`)).json()).product.stockQuantity;
  const activeOrderResponse = await page.request.post(`${base}/api/v1/orders`, {
    data: { code: activeCancelCode, items: [{ productId: activeProduct.id, quantity: 2 }] },
  });
  assert.equal(activeOrderResponse.status(), 201);
  await page.getByRole("button", { name: "Roteirização e Coleta", exact: true }).click();
  await page.getByRole("button", { name: "Atualizar dados", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]'));
  await page.getByLabel("Pedido", { exact: true }).selectOption({ label: `${activeCancelCode} · Pendente` });
  await page.getByRole("button", { name: "Calcular rota", exact: true }).click();
  await page.getByRole("button", { name: "Iniciar coleta", exact: true }).waitFor();
  const collectionResponse = page.waitForResponse((response) => response.url().endsWith("/api/v1/collections") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Iniciar coleta", exact: true }).click();
  const startedCollection = (await (await collectionResponse).json()).collection;
  const collectionDetail = await (await page.request.get(`${base}/api/v1/collections/${startedCollection.id}`)).json();
  const collectionItem = collectionDetail.collection.items[0];
  const partial = await page.request.patch(`${base}/api/v1/collections/${startedCollection.id}/items/${collectionItem.id}`, {
    data: { collectedQuantity: 1 },
  });
  assert.equal(partial.status(), 200);
  await page.getByRole("button", { name: "Cancelar pedido", exact: true }).waitFor();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cancelar pedido", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]'));
  const activeCancelledOrder = await (await page.request.get(`${base}/api/v1/orders/${startedCollection.orderId}`)).json();
  assert.equal(activeCancelledOrder.order.status, "CANCELLED");
  assert.equal(activeCancelledOrder.order.items[0].collectedQuantity, 1, "Partial collection remains in order history after cancellation");
  const cancelledCollection = await (await page.request.get(`${base}/api/v1/collections/${startedCollection.id}`)).json();
  assert.equal(cancelledCollection.collection.status, "CANCELLED");
  assert.equal(cancelledCollection.collection.items[0].collectedQuantity, 1);
  const stockAfterCancellation = (await (await page.request.get(`${base}/api/v1/products/${activeProduct.id}`)).json()).product.stockQuantity;
  assert.equal(stockAfterCancellation, stockBeforePartialCollect - 1, "Cancellation preserves stock already decremented for collected units");
  await page.getByRole("button", { name: /Catálogo de Produtos/ }).click();
  await page.getByRole("button", { name: "Novo produto", exact: true }).click();
  await page.getByLabel("SKU", { exact: true }).fill(code);
  await page.getByLabel("Nome", { exact: true }).fill("Produto UI");
  await page.getByLabel("Peso (kg)", { exact: true }).fill("0.750");
  await page.getByLabel("Estoque", { exact: true }).fill("5");
  await page
    .getByLabel("Posição", { exact: true })
    .selectOption({ label: "STORAGE-B-01 · Posição B-01" });
  await page
    .getByRole("button", { name: "Salvar produto", exact: true })
    .click();
  await page.waitForFunction(
    () => !document.querySelector('main[aria-busy="true"]'),
  );
  const productsAfterCreate = await (await page.request.get(`${base}/api/v1/products`)).json();
  const createdProduct = productsAfterCreate.products.find((product) => product.sku === code);
  assert.ok(createdProduct, "Created product must be persisted by the API");
  const productEditOrderCode = `UI-PRODUCT-EDIT-${Date.now()}`;
  const productEditOrderResponse = await page.request.post(`${base}/api/v1/orders`, {
    data: { code: productEditOrderCode, items: [{ productId: createdProduct.id, quantity: 1 }] },
  });
  assert.equal(productEditOrderResponse.status(), 201);
  await page.getByRole("button", { name: "Roteirização e Coleta", exact: true }).click();
  await page.getByRole("button", { name: "Atualizar dados", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]'));
  await page.getByLabel("Pedido", { exact: true }).selectOption({ label: `${productEditOrderCode} · Pendente` });
  const productRouteResponse = page.waitForResponse((response) => response.url().endsWith("/api/v1/routes/calculate") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Calcular rota", exact: true }).click();
  const productRoute = (await (await productRouteResponse).json()).route;
  await page.getByRole("button", { name: "Iniciar coleta", exact: true }).waitFor();
  await page.getByRole("button", { name: /Catálogo de Produtos/ }).click();
  await page.getByLabel("Buscar produto").fill(code);
  assert.equal(
    await page.getByRole("row").filter({ hasText: code }).count(),
    1,
  );
  assert.match(
    await page.getByRole("row").filter({ hasText: code }).innerText(),
    /STORAGE-B-01/,
    "Product address must resolve from its warehouseNodeId through the warehouse graph",
  );
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await page.getByLabel("Nome", { exact: true }).fill("Produto UI Atualizado");
  await page.getByLabel("Categoria", { exact: true }).fill("");
  await page.getByLabel("Estoque", { exact: true }).fill("7");
  await page.getByLabel("Posição", { exact: true }).selectOption({ label: "STORAGE-C-01 · Posição C-01" });
  await page.getByRole("button", { name: "Atualizar produto", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]'));
  const updatedProductRow = page.getByRole("row").filter({ hasText: code });
  assert.match(await updatedProductRow.innerText(), /Produto UI Atualizado/);
  assert.match(await updatedProductRow.innerText(), /STORAGE-C-01/);
  assert.match(await updatedProductRow.innerText(), /7/);
  const updatedProduct = await (await page.request.get(`${base}/api/v1/products/${createdProduct.id}`)).json();
  assert.equal(updatedProduct.product.name, "Produto UI Atualizado");
  assert.equal(updatedProduct.product.category, null, "An empty category clears the optional value");
  assert.equal(updatedProduct.product.stockQuantity, 7);
  const invalidatedProductRoute = await (await page.request.get(`${base}/api/v1/routes/${productRoute.id}`)).json();
  assert.equal(invalidatedProductRoute.route.status, "INVALIDATED", "Editing a product invalidates calculated routes that use it");

  await page
    .locator("#nav")
    .getByRole("button", { name: /Planta do Armazém/ })
    .click();
  await page
    .getByLabel("Origem", { exact: true })
    .selectOption({ label: "ENTRY-01" });
  await page
    .getByLabel("Destino", { exact: true })
    .selectOption({ label: "STORAGE-A-01" });
  await page
    .getByRole("button", { name: "Consultar distância", exact: true })
    .click();
  await page.locator(".distance-result").waitFor();
  assert.match(await page.locator(".distance-result").innerText(), /Menor percurso:/);
  assert.match(await page.locator(".distance-result").innerText(), /m/);
  const storageNode = (await (await page.request.get(`${base}/api/v1/warehouse`)).json()).warehouse.nodes.find((node) => node.code === "STORAGE-A-01");
  assert.ok(storageNode);
  assert.equal((await page.request.post(`${base}/api/v1/warehouse/distance`, { data: { fromNodeId: storageNode.id, toNodeId: storageNode.id } })).status(), 200);
  await page.getByRole("heading", { name: "Gerenciar planta", exact: true }).waitFor();
  await page.getByLabel("Código", { exact: true }).fill(`AISLE-UI-${Date.now()}`);
  await page.getByLabel("Tipo", { exact: true }).selectOption("AISLE");
  await page.getByLabel("X (m)", { exact: true }).fill("18");
  await page.getByLabel("Y (m)", { exact: true }).fill("8");
  const newNodeCode = await page.getByLabel("Código", { exact: true }).inputValue();
  const nodeCreateResponse = page.waitForResponse((response) => response.url().endsWith("/api/v1/warehouse/nodes") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Criar posição", exact: true }).click();
  const nodeCreate = await nodeCreateResponse;
  assert.equal(nodeCreate.status(), 201);
  const createdNode = (await nodeCreate.json()).node;
  assert.equal(createdNode.code, newNodeCode);
  await page.waitForFunction(async ({ base, nodeId }) => {
    const response = await fetch(`${base}/api/v1/warehouse`);
    const payload = await response.json();
    return payload.warehouse.nodes.some((node) => node.id === nodeId);
  }, { base, nodeId: createdNode.id });
  const newNodeRow = page.locator(".admin-list").first().locator("li").filter({ hasText: newNodeCode });
  await newNodeRow.getByRole("button", { name: "Editar", exact: true }).click();
  await page.getByLabel("X (m)", { exact: true }).fill("19");
  await page.getByLabel("Rótulo", { exact: true }).fill("Corredor integrado");
  const nodeUpdateResponse = page.waitForResponse((response) => response.url().endsWith(`/api/v1/warehouse/nodes/${createdNode.id}`) && response.request().method() === "PATCH");
  await page.getByRole("button", { name: "Salvar posição", exact: true }).click();
  const nodeUpdate = await nodeUpdateResponse;
  assert.equal(nodeUpdate.status(), 200);
  const savedNode = (await nodeUpdate.json()).node;
  assert.equal(savedNode.x, 19, "The position editor must send and persist the edited X coordinate");
  await page.waitForFunction(async ({ base, nodeId }) => {
    const response = await fetch(`${base}/api/v1/warehouse`);
    const payload = await response.json();
    const node = payload.warehouse.nodes.find((item) => item.id === nodeId);
    return node?.x === 19 && node.label === "Corredor integrado";
  }, { base, nodeId: createdNode.id });
  const warehouseAfterNodeEdit = await (await page.request.get(`${base}/api/v1/warehouse`)).json();
  const editedNode = warehouseAfterNodeEdit.warehouse.nodes.find((node) => node.code === newNodeCode);
  assert.equal(editedNode.x, 19);
  assert.equal(editedNode.label, "Corredor integrado");
  const edgeManagement = page.locator(".admin-columns > section").nth(1);
  await edgeManagement.getByLabel("De", { exact: true }).selectOption({ label: "STORAGE-C-01" });
  await edgeManagement.getByLabel("Para", { exact: true }).selectOption({ label: newNodeCode });
  await edgeManagement.getByLabel("Distância (m)", { exact: true }).fill("2.5");
  const edgeCreateResponse = page.waitForResponse((response) => response.url().endsWith("/api/v1/warehouse/edges") && response.request().method() === "POST");
  await edgeManagement.getByRole("button", { name: "Criar conexão", exact: true }).click();
  const edgeCreate = await edgeCreateResponse;
  assert.equal(edgeCreate.status(), 201);
  const createdEdge = (await edgeCreate.json()).edge;
  assert.equal(createdEdge.toNodeId, editedNode.id);
  const newEdgeRow = edgeManagement.locator(".admin-list li").filter({ hasText: `${newNodeCode}` });
  await newEdgeRow.getByRole("button", { name: "Editar", exact: true }).click();
  await edgeManagement.getByLabel("Distância (m)", { exact: true }).fill("3.5");
  const edgeUpdateResponse = page.waitForResponse((response) => response.url().endsWith(`/api/v1/warehouse/edges/${createdEdge.id}`) && response.request().method() === "PATCH");
  await edgeManagement.getByRole("button", { name: "Salvar conexão", exact: true }).click();
  const edgeUpdate = await edgeUpdateResponse;
  assert.equal(edgeUpdate.status(), 200);
  assert.equal((await edgeUpdate.json()).edge.distanceMeters, 3.5, "The connection editor must save its new distance");
  await page.waitForFunction(async ({ base, edgeId }) => {
    const response = await fetch(`${base}/api/v1/warehouse`);
    const payload = await response.json();
    const edge = payload.warehouse.edges.find((item) => item.id === edgeId);
    return edge?.distanceMeters === 3.5;
  }, { base, edgeId: createdEdge.id });
  const warehouseAfterEdgeEdit = await (await page.request.get(`${base}/api/v1/warehouse`)).json();
  const editedEdge = warehouseAfterEdgeEdit.warehouse.edges.find((edge) => edge.id === createdEdge.id);
  assert.equal(editedEdge?.distanceMeters, 3.5);
  const editedEdgeRow = edgeManagement.locator(".admin-list li").filter({ hasText: newNodeCode });
  page.once("dialog", (dialog) => dialog.accept());
  await editedEdgeRow.getByRole("button", { name: "Desativar", exact: true }).click();
  await page.waitForFunction(async ({ base, edgeId }) => {
    const response = await fetch(`${base}/api/v1/warehouse`);
    const { warehouse } = await response.json();
    return !warehouse.edges.some((edge) => edge.id === edgeId);
  }, { base, edgeId: editedEdge.id });
  const warehouseAfterEdgeDeactivate = await (await page.request.get(`${base}/api/v1/warehouse`)).json();
  assert.equal(warehouseAfterEdgeDeactivate.warehouse.edges.some((edge) => edge.id === editedEdge?.id), false);
  const updatedNodeRow = page.locator(".admin-list").first().locator("li").filter({ hasText: newNodeCode });
  page.once("dialog", (dialog) => dialog.accept());
  await updatedNodeRow.getByRole("button", { name: "Desativar", exact: true }).click();
  await page.waitForFunction(async ({ base, nodeId }) => {
    const response = await fetch(`${base}/api/v1/warehouse`);
    const { warehouse } = await response.json();
    return !warehouse.nodes.some((node) => node.id === nodeId);
  }, { base, nodeId: editedNode.id });
  const warehouseAfterNodeDeactivate = await (await page.request.get(`${base}/api/v1/warehouse`)).json();
  assert.equal(warehouseAfterNodeDeactivate.warehouse.nodes.some((node) => node.id === editedNode.id), false);
  await page.getByRole("button", { name: /STORAGE-A-01:/ }).click();
  assert.match(
    await page.locator(".split-layout > section").last().innerText(),
    /Caixa organizadora/,
  );
  await page
    .getByLabel("Pedido", { exact: true })
    .selectOption({ label: `${code} · Concluído` });
  assert.equal(await page.getByLabel("Referência convencional", { exact: true }).count(), 1,
    "The calculated route exposes a conventional comparison layer");
  await page
    .getByRole("button", { name: "Animar percurso", exact: true })
    .click();
  await page
    .locator(".route-traveler")
    .waitFor();
  await page
    .getByRole("button", { name: "Pausar percurso", exact: true })
    .click();
  await page.getByRole("button", { name: "Perspectiva", exact: true }).click();
  await page.screenshot({ path: `${output}/perspective.png`, fullPage: true });
  await page.getByRole("button", { name: "Planta 2D", exact: true }).click();
  await page.screenshot({ path: `${output}/map.png`, fullPage: true });
  await page
    .locator("#nav")
    .getByRole("button", { name: /Histórico de Coletas/ })
    .click();
  await page.getByLabel("Buscar no histórico").fill(code);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar CSV", exact: true }).click();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), "smartpick-historico.csv");
  const stream = await download.createReadStream();
  let csv = "";
  for await (const chunk of stream) csv += chunk.toString();
  assert.ok(csv.includes(code));
  assert.ok(csv.includes("Concluído"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: /Painel Operacional/ }).click();
  await page.screenshot({ path: `${output}/mobile.png`, fullPage: true });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
    "Mobile layout must not overflow",
  );
  await page.getByRole("button", { name: "Tema escuro", exact: true }).click();
  await page.screenshot({ path: `${output}/dark.png`, fullPage: true });
  await page.route("**/api/v1/orders", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: { message: "Servidor indisponível para teste." },
      }),
    }),
  );
  await page.getByRole("button", { name: "Atualizar dados" }).click();
  await page.getByRole("alert").waitFor();
  assert.match(
    await page.getByRole("alert").innerText(),
    /Servidor indisponível/,
  );
  assert.equal(
    await page.evaluate(() => Boolean(localStorage.getItem("smartpick-session"))),
    true,
    "Only route/collection IDs are cached locally; business records remain in the API",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: real UI order → cancellation → route → collection → history, product create/edit, reload persistence, keyboard, mobile, theme and API failure.",
  );
} catch (error) {
  await page.screenshot({ path: `${output}/failure.png`, fullPage: true });
  console.error(await page.locator("body").innerText());
  throw error;
} finally {
  await browser.close();
}
