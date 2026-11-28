import assert from 'node:assert/strict';
import test from 'node:test';
import { buildServer } from '../server.js';
import type { WarehouseDataSource, WarehouseLayout } from './warehouse-data-source.js';

const entryId = '11111111-1111-4111-8111-111111111111';
const storeId = '22222222-2222-4222-8222-222222222222';
const exitId = '33333333-3333-4333-8333-333333333333';
const edgeId = '55555555-5555-4555-8555-555555555555';
function warehouseSource(): WarehouseDataSource {
  const layout: WarehouseLayout = {
    nodes: [
      { id: entryId, code: 'ENTRY-01', type: 'ENTRY', x: 0, y: 0, label: null, isActive: true },
      { id: storeId, code: 'STORAGE-A-01', type: 'STORAGE', x: 5, y: 0, label: null, isActive: true },
      { id: exitId, code: 'EXIT-01', type: 'EXIT', x: 10, y: 0, label: null, isActive: true },
    ],
    edges: [{ id: 'edge-1', fromNodeId: entryId, toNodeId: storeId, distanceMeters: 5 }],
  };
  return {
    async findActiveWarehouse() { return layout; },
    async createNode(input) {
      const node = { id: '44444444-4444-4444-8444-444444444444', ...input, isActive: true };
      layout.nodes.push(node);
      return { kind: 'updated', value: node };
    },
    async updateNode(id, input) {
      if (id === entryId) return { kind: 'in_use' };
      const node = layout.nodes.find((item) => item.id === id);
      if (!node) return { kind: 'not_found' };
      Object.assign(node, input);
      return { kind: 'updated', value: node };
    },
    async createEdge(input) {
      const edge = { id: edgeId, ...input };
      layout.edges.push(edge);
      return { kind: 'updated', value: edge };
    },
    async updateEdge(id, input) {
      const edge = layout.edges.find((item) => item.id === id);
      if (!edge) return { kind: 'not_found' };
      Object.assign(edge, input);
      return { kind: 'updated', value: edge };
    },
  };
}

test('warehouse API creates and edits nodes and directed edges with validation', async () => {
  const server = buildServer(undefined, undefined, undefined, undefined, undefined, warehouseSource());
  const createdNode = await server.inject({ method: 'POST', url: '/api/v1/warehouse/nodes', payload: { code: 'aisle-new', type: 'AISLE', x: 3, y: 4 } });
  assert.equal(createdNode.statusCode, 201);
  assert.equal(createdNode.json().node.code, 'AISLE-NEW');
  const editedNode = await server.inject({ method: 'PATCH', url: `/api/v1/warehouse/nodes/${storeId}`, payload: { x: 6, label: 'Novo endereço' } });
  assert.equal(editedNode.statusCode, 200);
  assert.equal(editedNode.json().node.x, 6);
  const protectedNode = await server.inject({ method: 'PATCH', url: `/api/v1/warehouse/nodes/${entryId}`, payload: { isActive: false } });
  assert.equal(protectedNode.statusCode, 409);

  const edge = await server.inject({ method: 'POST', url: '/api/v1/warehouse/edges', payload: { fromNodeId: storeId, toNodeId: exitId, distanceMeters: 4 } });
  assert.equal(edge.statusCode, 201);
  const editedEdge = await server.inject({ method: 'PATCH', url: `/api/v1/warehouse/edges/${edgeId}`, payload: { distanceMeters: 8 } });
  assert.equal(editedEdge.statusCode, 200);
  assert.equal(editedEdge.json().edge.distanceMeters, 8);
  const invalidEdge = await server.inject({ method: 'POST', url: '/api/v1/warehouse/edges', payload: { fromNodeId: storeId, toNodeId: storeId, distanceMeters: -1 } });
  assert.equal(invalidEdge.statusCode, 400);
  await server.close();
});
