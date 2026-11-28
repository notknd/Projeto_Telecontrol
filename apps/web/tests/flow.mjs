import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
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
  assert.equal(
    await page.getByRole("alert").count(),
    0,
    "Initial API data must load",
  );
  await page.screenshot({ path: `${output}/dashboard.png`, fullPage: true });
  await page
    .getByRole("button", { name: "Emitir Pedido", exact: true })
    .click();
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
  const cancelProduct = productList.products.find((product) => product.name === "Caixa organizadora");
  assert.ok(cancelProduct, "A seeded product is available for the cancellation flow");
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
  await page.getByRole("button", { name: "Confirmar 2", exact: true }).click();
  await page.waitForFunction(
    () => !document.querySelector('main[aria-busy="true"]'),
  );
  await page.reload();
  console.log("Checking persisted collection after reload");
  await page.waitForFunction(
    () => !document.querySelector('main[aria-busy="true"]'),
  );
  await page.getByRole("button", { name: /Execução de Coleta/ }).click();
  await page
    .getByLabel("Pedido", { exact: true })
    .selectOption({ label: `${code} · Em coleta` });
  assert.equal(
    await page
      .getByRole("button", { name: "Confirmar 2", exact: true })
      .count(),
    0,
  );
  await page.getByRole("button", { name: "Confirmar 1", exact: true }).click();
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
  await page.getByRole("button", { name: "Roteirizar Pedidos", exact: true }).click();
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
  await page.getByRole("button", { name: "Roteirizar Pedidos", exact: true }).click();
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
  await page.getByRole("alert").waitFor();
  assert.match(await page.getByRole("alert").innerText(), /API ainda não oferece consulta de distância/i);
  await page.getByRole("button", { name: /STORAGE-A-01:/ }).click();
  assert.match(
    await page.locator(".split-layout > section").last().innerText(),
    /Caixa organizadora/,
  );
  await page
    .getByLabel("Pedido", { exact: true })
    .selectOption({ label: `${code} · Concluído` });
  assert.equal(await page.getByLabel("Convencional", { exact: true }).count(), 0,
    "Conventional route comparison is not returned by the API yet");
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
