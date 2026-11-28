import type { FastifyInstance } from 'fastify';
import { RouteCalculationError } from './calculate-route.js';
import type { WarehouseDataSource } from './warehouse-data-source.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const nodeTypes = new Set(['AISLE', 'INTERSECTION', 'STORAGE']);
function bodyObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new RouteCalculationError(400, 'INVALID_WAREHOUSE_REQUEST', 'A requisição do armazém é inválida.');
  return body as Record<string, unknown>;
}
function finishMutation<T extends { kind: string; value?: unknown }>(result: T) {
  if (result.kind === 'not_found') throw new RouteCalculationError(404, 'WAREHOUSE_RESOURCE_NOT_FOUND', 'A posição ou conexão não foi encontrada ou está inativa.');
  if (result.kind === 'in_use') throw new RouteCalculationError(409, 'WAREHOUSE_NODE_IN_USE', 'A posição é uma entrada/saída obrigatória ou possui produto ativo.');
  return result.value;
}

export function registerWarehouseRoutes(
  server: FastifyInstance,
  dataSource: WarehouseDataSource,
): void {
  server.get('/api/v1/warehouse', async () => ({
    warehouse: await dataSource.findActiveWarehouse(),
  }));

  server.post<{ Body: unknown }>('/api/v1/warehouse/nodes', async (request, reply) => {
    const input = bodyObject(request.body);
    if (typeof input.code !== 'string' || !input.code.trim() || input.code.trim().length > 80 ||
      typeof input.type !== 'string' || !nodeTypes.has(input.type) ||
      typeof input.x !== 'number' || !Number.isFinite(input.x) || typeof input.y !== 'number' || !Number.isFinite(input.y) ||
      (input.label !== undefined && input.label !== null && (typeof input.label !== 'string' || input.label.length > 120))) {
      throw new RouteCalculationError(400, 'INVALID_WAREHOUSE_REQUEST', 'Informe código, tipo, coordenadas e rótulo válidos.');
    }
    const node = finishMutation(await dataSource.createNode({ code: input.code.trim().toUpperCase(), type: input.type, x: input.x, y: input.y, label: typeof input.label === 'string' && input.label.trim() ? input.label.trim() : null }));
    return reply.status(201).send({ node });
  });

  server.patch<{ Params: { nodeId: string }; Body: unknown }>('/api/v1/warehouse/nodes/:nodeId', async (request) => {
    if (!uuid.test(request.params.nodeId)) throw new RouteCalculationError(400, 'INVALID_WAREHOUSE_REQUEST', 'O identificador da posição é inválido.');
    const input = bodyObject(request.body);
    const keys = Object.keys(input);
    if (!keys.length || keys.some((key) => !['code', 'x', 'y', 'label', 'isActive'].includes(key)) ||
      (input.code !== undefined && (typeof input.code !== 'string' || !input.code.trim() || input.code.trim().length > 80)) ||
      (input.x !== undefined && (typeof input.x !== 'number' || !Number.isFinite(input.x))) ||
      (input.y !== undefined && (typeof input.y !== 'number' || !Number.isFinite(input.y))) ||
      (input.label !== undefined && input.label !== null && (typeof input.label !== 'string' || input.label.length > 120)) ||
      (input.isActive !== undefined && typeof input.isActive !== 'boolean')) {
      throw new RouteCalculationError(400, 'INVALID_WAREHOUSE_REQUEST', 'Os campos de posição são inválidos.');
    }
    const update = { ...input, ...(typeof input.code === 'string' ? { code: input.code.trim().toUpperCase() } : {}), ...(typeof input.label === 'string' ? { label: input.label.trim() || null } : {}) };
    return { node: finishMutation(await dataSource.updateNode(request.params.nodeId, update)) };
  });

  server.post<{ Body: unknown }>('/api/v1/warehouse/edges', async (request, reply) => {
    const input = bodyObject(request.body);
    if (typeof input.fromNodeId !== 'string' || !uuid.test(input.fromNodeId) || typeof input.toNodeId !== 'string' || !uuid.test(input.toNodeId) ||
      input.fromNodeId === input.toNodeId || typeof input.distanceMeters !== 'number' || !Number.isFinite(input.distanceMeters) || input.distanceMeters <= 0) {
      throw new RouteCalculationError(400, 'INVALID_WAREHOUSE_REQUEST', 'Informe origem, destino distintos e distância positiva em metros.');
    }
    const edge = finishMutation(await dataSource.createEdge({ fromNodeId: input.fromNodeId, toNodeId: input.toNodeId, distanceMeters: input.distanceMeters }));
    return reply.status(201).send({ edge });
  });

  server.patch<{ Params: { edgeId: string }; Body: unknown }>('/api/v1/warehouse/edges/:edgeId', async (request) => {
    if (!uuid.test(request.params.edgeId)) throw new RouteCalculationError(400, 'INVALID_WAREHOUSE_REQUEST', 'O identificador da conexão é inválido.');
    const input = bodyObject(request.body);
    const keys = Object.keys(input);
    if (!keys.length || keys.some((key) => !['distanceMeters', 'isActive'].includes(key)) ||
      (input.distanceMeters !== undefined && (typeof input.distanceMeters !== 'number' || !Number.isFinite(input.distanceMeters) || input.distanceMeters <= 0)) ||
      (input.isActive !== undefined && typeof input.isActive !== 'boolean')) {
      throw new RouteCalculationError(400, 'INVALID_WAREHOUSE_REQUEST', 'Os campos da conexão são inválidos.');
    }
    return { edge: finishMutation(await dataSource.updateEdge(request.params.edgeId, input)) };
  });
}
