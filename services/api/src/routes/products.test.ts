import assert from 'node:assert/strict';
import test from 'node:test';
import { buildServer } from '../server.js';
import type { ProductDataSource, ProductRecord } from './product-data-source.js';

const nodeId = '11111111-1111-4111-8111-111111111111';
const productId = '22222222-2222-4222-8222-222222222222';
const createdAt = new Date('2026-11-08T12:00:00.000Z');

function product(overrides: Partial<ProductRecord> = {}): ProductRecord {
  return {
    id: productId, sku: 'SP-BOX-01', name: 'Caixa organizadora', category: 'Organização',
    weightKg: 1.5, stockQuantity: 12, warehouseNodeId: nodeId, isActive: true, createdAt, updatedAt: createdAt,
    ...overrides,
  };
}

function productsDataSource(overrides: Partial<ProductDataSource> = {}): ProductDataSource {
  return {
    async findWarehouseNode() { return { id: nodeId, isActive: true, type: 'STORAGE' }; },
    async findProductBySku() { return null; },
    async findProduct(requestedId) { return requestedId === productId ? product() : null; },
    async listProducts() { return [product()]; },
    async createProduct(input) { return product(input); },
    async updateProduct(requestedId, input) { return { kind: 'updated', product: product({ ...input, id: requestedId }) }; },
    ...overrides,
  };
}

test('POST /api/v1/products creates a normalized product at an active warehouse position', async () => {
  let created: unknown;
  const server = buildServer(undefined, undefined, productsDataSource({
    async createProduct(input) { created = input; return product(input); },
  }));
  const response = await server.inject({
    method: 'POST', url: '/api/v1/products',
    payload: { sku: ' sp-box-01 ', name: ' Caixa organizadora ', category: ' Organização ', weightKg: 1.5, stockQuantity: 12, warehouseNodeId: nodeId },
  });

  assert.equal(response.statusCode, 201);
  assert.deepEqual(created, {
    sku: 'SP-BOX-01', name: 'Caixa organizadora', category: 'Organização', weightKg: 1.5,
    stockQuantity: 12, warehouseNodeId: nodeId, isActive: true,
  });
  assert.equal(response.json().product.createdAt, createdAt.toISOString());
  await server.close();
});

test('POST /api/v1/products rejects a duplicate SKU and inactive positions', async () => {
  const duplicateServer = buildServer(undefined, undefined, productsDataSource({ async findProductBySku() { return product(); } }));
  const duplicate = await duplicateServer.inject({
    method: 'POST', url: '/api/v1/products',
    payload: { sku: 'SP-BOX-01', name: 'Caixa', weightKg: 1, stockQuantity: 0, warehouseNodeId: nodeId },
  });
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.json().error.code, 'PRODUCT_SKU_ALREADY_EXISTS');
  await duplicateServer.close();

  const inactiveServer = buildServer(undefined, undefined, productsDataSource({ async findWarehouseNode() { return { id: nodeId, isActive: false, type: 'STORAGE' }; } }));
  const inactive = await inactiveServer.inject({
    method: 'POST', url: '/api/v1/products',
    payload: { sku: 'SP-NEW-01', name: 'Produto', weightKg: 1, stockQuantity: 0, warehouseNodeId: nodeId },
  });
  assert.equal(inactive.statusCode, 422);
  assert.equal(inactive.json().error.code, 'WAREHOUSE_NODE_INACTIVE');
  await inactiveServer.close();

  const invalidNodeServer = buildServer(undefined, undefined, productsDataSource({ async findWarehouseNode() { return { id: nodeId, isActive: true, type: 'AISLE' }; } }));
  const invalidNode = await invalidNodeServer.inject({
    method: 'POST', url: '/api/v1/products',
    payload: { sku: 'SP-NEW-02', name: 'Produto', weightKg: 1, stockQuantity: 0, warehouseNodeId: nodeId },
  });
  assert.equal(invalidNode.statusCode, 422);
  assert.equal(invalidNode.json().error.code, 'WAREHOUSE_NODE_NOT_STORAGE');
  await invalidNodeServer.close();
});

test('product routes validate input and expose list and detail queries', async () => {
  const server = buildServer(undefined, undefined, productsDataSource());
  const invalid = await server.inject({
    method: 'POST', url: '/api/v1/products',
    payload: { sku: 'SP-NEW-01', name: 'Produto', weightKg: 0, stockQuantity: -1, warehouseNodeId: nodeId },
  });
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.json().error.code, 'INVALID_PRODUCT_REQUEST');

  const list = await server.inject({ method: 'GET', url: '/api/v1/products' });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().products[0].id, productId);

  const detail = await server.inject({ method: 'GET', url: `/api/v1/products/${productId}` });
  assert.equal(detail.statusCode, 200);
  assert.equal(detail.json().product.sku, 'SP-BOX-01');

  const missing = await server.inject({ method: 'GET', url: '/api/v1/products/33333333-3333-4333-8333-333333333333' });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().error.code, 'PRODUCT_NOT_FOUND');
  await server.close();
});

test('PATCH /api/v1/products/:productId validates and persists partial updates', async () => {
  let updated: unknown;
  const server = buildServer(undefined, undefined, productsDataSource({
    async updateProduct(requestedId, input) {
      updated = { requestedId, ...input };
      return { kind: 'updated', product: product({ ...input, id: requestedId }) };
    },
  }));
  const response = await server.inject({
    method: 'PATCH', url: `/api/v1/products/${productId}`,
    payload: { sku: ' sp-box-new ', name: ' Produto atualizado ', category: null, stockQuantity: 8 },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(updated, { requestedId: productId, sku: 'SP-BOX-NEW', name: 'Produto atualizado', category: null, stockQuantity: 8 });
  assert.equal(response.json().product.sku, 'SP-BOX-NEW');
  assert.equal(response.json().product.category, null);
  await server.close();
});

test('PATCH /api/v1/products/:productId rejects duplicate SKU, invalid fields and active collection edits', async () => {
  const duplicateServer = buildServer(undefined, undefined, productsDataSource({
    async findProductBySku() { return product({ id: '33333333-3333-4333-8333-333333333333' }); },
  }));
  const duplicate = await duplicateServer.inject({ method: 'PATCH', url: `/api/v1/products/${productId}`, payload: { sku: 'OTHER-SKU' } });
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.json().error.code, 'PRODUCT_SKU_ALREADY_EXISTS');
  await duplicateServer.close();

  const invalidServer = buildServer(undefined, undefined, productsDataSource({ async findWarehouseNode() { return null; } }));
  for (const payload of [{}, { unknown: true }, { weightKg: 0 }, { stockQuantity: -1 }, { isActive: 'yes' }]) {
    const invalid = await invalidServer.inject({ method: 'PATCH', url: `/api/v1/products/${productId}`, payload });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error.code, 'INVALID_PRODUCT_REQUEST');
  }
  const invalidNode = await invalidServer.inject({ method: 'PATCH', url: `/api/v1/products/${productId}`, payload: { warehouseNodeId: '44444444-4444-4444-8444-444444444444' } });
  assert.equal(invalidNode.statusCode, 404);
  assert.equal(invalidNode.json().error.code, 'WAREHOUSE_NODE_NOT_FOUND');
  await invalidServer.close();

  const activeCollectionServer = buildServer(undefined, undefined, productsDataSource({
    async updateProduct() { return { kind: 'active_collection' }; },
  }));
  const activeCollection = await activeCollectionServer.inject({ method: 'PATCH', url: `/api/v1/products/${productId}`, payload: { name: 'Alteração bloqueada' } });
  assert.equal(activeCollection.statusCode, 409);
  assert.equal(activeCollection.json().error.code, 'PRODUCT_IN_ACTIVE_COLLECTION');
  await activeCollectionServer.close();
});
