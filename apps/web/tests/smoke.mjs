import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";

const node = (id, code, type, x, y = 0) => ({ id, code, type, x, y, label: code, isActive: true });
const nodes = [
  node("entry", "ENTRY-01", "ENTRY", 0),
  node("aisle", "AISLE-A-01", "AISLE", 4),
  node("storage-a", "STORAGE-A-01", "STORAGE", 7),
  node("cross", "CROSS-01", "INTERSECTION", 4, 5),
  node("storage-b", "STORAGE-B-01", "STORAGE", 7, 5),
  node("storage-c", "STORAGE-C-01", "STORAGE", 11, 5),
  node("exit", "EXIT-01", "EXIT", 15, 5),
];
const pairs = [[0, 1, 4], [1, 2, 3], [1, 3, 5], [3, 4, 3], [4, 5, 4], [5, 6, 4]];
const warehouse = { nodes, edges: pairs.flatMap(([a, b, distanceMeters], index) => [
  { id: `edge-${index}`, fromNodeId: nodes[a].id, toNodeId: nodes[b].id, distanceMeters },
  { id: `reverse-${index}`, fromNodeId: nodes[b].id, toNodeId: nodes[a].id, distanceMeters },
]) };
let product = { id: "product-1", sku: "SP-BOX-01", name: "Caixa organizadora", category: "Organização",
  weightKg: 1.5, stockQuantity: 24, warehouseNodeId: "storage-a", isActive: true };
let order = { id: "order-1", code: "PED-TESTE", status: "PENDING", createdAt: "2026-11-28T12:00:00.000Z",
  items: [{ id: "item-1", productId: product.id, productSkuSnapshot: product.sku, productNameSnapshot: product.name,
    requestedQuantity: 2, collectedQuantity: 0 }], routes: [], collections: [] };
const route = { id: "route-1", orderId: order.id, status: "CALCULATED", algorithm: "DIJKSTRA+NEAREST_NEIGHBOR",
  totalDistanceMeters: 26, distanceUnit: "m", pathNodeIds: ["entry", "aisle", "storage-a", "aisle", "cross", "storage-b", "storage-c", "exit"],
  conventionalDistanceMeters: 31, conventionalPathNodeIds: ["entry", "aisle", "storage-a", "aisle", "cross", "storage-b", "storage-c", "exit"],
  stops: [{ nodeId: "storage-a", sequence: 1, productIds: [product.id] }] };
let failAll = false;
let failCalculation = false;
const writes = [];
const pageErrors = [];
const output = process.env.TEST_OUTPUT_DIR ?? "test-results/first-delivery";
mkdirSync(output, { recursive: true });
const server = process.env.WEB_TEST_URL ? null : await createServer({ server: { host: "127.0.0.1", port: 0 } });
await server?.listen();
const base = process.env.WEB_TEST_URL ?? server.resolvedUrls.local[0];
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("smartpick-auth-token", "e2e-test-token");
    localStorage.setItem("smartpick-auth-user", JSON.stringify({ id: "user-1", username: "admin", role: "ADMIN" }));
  });
  await page.route("**/api/v1/**", async (intercepted) => {
    const request = intercepted.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") writes.push(path);
    const send = (body, status = 200) => intercepted.fulfill({ status, json: body });
    if (failAll) return send({ error: { message: "Servidor de teste indisponível." } }, 503);
    if (path === "/api/v1/products") return send({ products: [product] });
    if (path === "/api/v1/products/product-1" && request.method() === "PATCH") {
      product = { ...product, ...request.postDataJSON() };
      return send({ product });
    }
    if (path === "/api/v1/products/product-1") return send({ product });
    if (path === "/api/v1/orders") return send({ orders: [order] });
    if (path === "/api/v1/orders/order-1/cancel" && request.method() === "POST") {
      order = { ...order, status: "CANCELLED", cancelledAt: new Date().toISOString() };
      route.status = "INVALIDATED";
      return send({ order });
    }
    if (path === "/api/v1/collections/history") return send({ collections: [] });
    if (path === "/api/v1/warehouse") return send({ warehouse });
    if (path === "/api/v1/warehouse/distance" && request.method() === "POST") return send({ pathNodeIds: ["entry", "aisle", "storage-a"], distanceMeters: 7, distanceUnit: "m" });
    if (path === "/api/v1/routes/calculate") {
      if (failCalculation) return send({ error: { message: "Motor indisponível. Tente novamente." } }, 503);
      assert.deepEqual(request.postDataJSON(), { orderId: order.id });
      return send({ orderId: order.id, route });
    }
    if (path === "/api/v1/routes/route-1") return send({ route });
    throw new Error(`Endpoint inesperado no teste: ${path}`);
  });
  const idle = () => page.waitForFunction(() => document.querySelector("main")?.getAttribute("aria-busy") === "false");
  await page.goto(base);
  await page.getByRole("button", { name: "Atualizar dados" }).waitFor();
  await idle();
  assert.equal(await page.getByRole("alert").count(), 0, "A carga inicial deve exibir os dados da API");
  await page.screenshot({ path: `${output}/dashboard.png`, fullPage: true });

  await page.getByRole("button", { name: "Roteirização e Coleta", exact: true }).click();
  await page.getByLabel("Pedido", { exact: true }).selectOption(order.id);
  assert.equal(await page.getByRole("button", { name: "Cancelar pedido", exact: true }).isDisabled(), false);
  failCalculation = true;
  await page.getByRole("button", { name: "Calcular rota", exact: true }).click();
  await idle();
  assert.match(await page.getByRole("alert").innerText(), /Motor indisponível/);
  failCalculation = false;
  await page.getByRole("button", { name: "Calcular rota", exact: true }).click();
  await idle();
  assert.equal(await page.getByText("26 m", { exact: true }).count(), 1);
  assert.ok(await page.locator("polyline").count() >= 1, "The calculated route should be drawn on the warehouse map");
  await page.screenshot({ path: `${output}/route.png`, fullPage: true });

  await page.getByRole("button", { name: "Planta do Armazém", exact: true }).click();
  assert.equal(await page.locator(".map-position").count(), nodes.length);
  assert.equal(await page.getByLabel("Rota calculada").isChecked(), true);
  const writesBeforeAnimation = writes.length;
  await page.getByRole("button", { name: "Animar percurso", exact: true }).click();
  await page.locator(".route-traveler").waitFor();
  await page.getByRole("button", { name: "Pausar percurso", exact: true }).click();
  assert.equal(writes.length, writesBeforeAnimation, "A animação do mapa não deve gravar no backend");
  await page.getByRole("button", { name: "Perspectiva", exact: true }).click();
  await page.getByRole("button", { name: "Planta 2D", exact: true }).click();

  await page.getByLabel("Origem", { exact: true }).selectOption("entry");
  await page.getByLabel("Destino", { exact: true }).selectOption("storage-a");
  await page.getByRole("button", { name: "Consultar distância", exact: true }).click();
  assert.match(await page.locator(".distance-result").innerText(), /7 m/);
  await page.screenshot({ path: `${output}/map.png`, fullPage: true });

  await page.getByRole("button", { name: "Roteirização e Coleta", exact: true }).click();
  await page.getByLabel("Pedido", { exact: true }).selectOption(order.id);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cancelar pedido", exact: true }).click();
  await idle();
  assert.equal(order.status, "CANCELLED", "The order cancellation button calls the API");
  assert.equal(route.status, "INVALIDATED", "Cancellation invalidates the displayed route");
  await page.getByRole("button", { name: /Catálogo de Produtos/ }).click();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await page.getByLabel("Nome", { exact: true }).fill("Produto editado pelo teste");
  await page.getByRole("button", { name: "Atualizar produto", exact: true }).click();
  await idle();
  assert.match(await page.getByRole("row").filter({ hasText: product.sku }).innerText(), /Produto editado pelo teste/);
  await page.getByRole("button", { name: /Planta do Armazém/ }).click();

  failAll = true;
  await page.getByRole("button", { name: "Atualizar dados" }).click();
  await idle();
  assert.match(await page.locator("main > .notice.error").innerText(), /indisponível/);
  assert.equal(await page.locator(".map-position").count(), nodes.length, "Falha de API não deve apagar o último estado válido");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "A tela mobile não deve transbordar");
  assert.deepEqual(pageErrors, []);
  console.log("PASS: carga da API, erro e recálculo de rota, comparação, mapa 2D/animação, consulta de distância, cancelamento, edição de produto e viewport mobile.");
} finally {
  await browser.close();
  await server?.close();
}
