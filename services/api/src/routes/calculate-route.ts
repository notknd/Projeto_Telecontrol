import type { FastifyInstance } from 'fastify';
import type { EngineRouteRequest } from '../engine/contracts.js';
import { EngineClientError } from '../engine/errors.js';
import type { PersistedRoute, RouteDataSource, WarehouseForRoute } from './route-data-source.js';

export class RouteCalculationError extends Error {
  constructor(readonly statusCode: 400 | 404 | 409 | 422, readonly code: string, message: string) {
    super(message);
    this.name = 'RouteCalculationError';
  }
}

function parseOrderId(body: unknown): string {
  if (typeof body !== 'object' || body === null || Array.isArray(body) ||
    typeof (body as { orderId?: unknown }).orderId !== 'string' ||
    !(body as { orderId: string }).orderId.trim()) {
    throw new RouteCalculationError(400, 'INVALID_ROUTE_REQUEST', 'A requisição de cálculo é inválida.');
  }
  const orderId = (body as { orderId: string }).orderId.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
    throw new RouteCalculationError(400, 'INVALID_ROUTE_REQUEST', 'A requisição de cálculo é inválida.');
  }
  return orderId;
}

function parseRouteId(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new RouteCalculationError(400, 'INVALID_ROUTE_REQUEST', 'A requisição de cálculo é inválida.');
  }
  return value;
}

function finiteNumber(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function warehouseRequest(warehouse: WarehouseForRoute, order: Awaited<ReturnType<RouteDataSource['findOrder']>>): EngineRouteRequest {
  if (!order || order.items.length === 0) {
    throw new RouteCalculationError(422, 'ORDER_NOT_ROUTABLE', 'O pedido não possui itens disponíveis para coleta.');
  }
  if (order.status !== 'PENDING') {
    throw new RouteCalculationError(422, 'ORDER_NOT_ROUTABLE', 'O pedido não está disponível para cálculo de rota.');
  }
  if (order.items.some((item) => item.requestedQuantity <= 0 || !item.product.isActive || !item.product.warehouseNode.isActive)) {
    throw new RouteCalculationError(422, 'ORDER_NOT_ROUTABLE', 'O pedido possui itens sem posição ativa no armazém.');
  }

  const entries = warehouse.nodes.filter((node) => node.type === 'ENTRY');
  const exits = warehouse.nodes.filter((node) => node.type === 'EXIT');
  if (entries.length !== 1 || exits.length !== 1) {
    throw new RouteCalculationError(422, 'WAREHOUSE_CONFIGURATION_INVALID', 'O armazém precisa ter uma entrada e uma saída ativas.');
  }

  const nodes = warehouse.nodes.map((node) => {
    const x = finiteNumber(node.x);
    const y = finiteNumber(node.y);
    if (x === null || y === null) {
      throw new RouteCalculationError(422, 'WAREHOUSE_CONFIGURATION_INVALID', 'O armazém possui coordenadas inválidas.');
    }
    return { id: node.id, x, y };
  });
  const nodeIds = new Set(nodes.map((node) => node.id));
  if (order.items.some((item) => !nodeIds.has(item.product.warehouseNodeId))) {
    throw new RouteCalculationError(422, 'ORDER_NOT_ROUTABLE', 'O pedido possui itens sem posição ativa no armazém.');
  }
  const edges = warehouse.edges.map((edge) => {
    const distance = finiteNumber(edge.distanceMeters);
    if (distance === null || distance <= 0 || !nodeIds.has(edge.fromNodeId) || !nodeIds.has(edge.toNodeId) ||
      edge.fromNodeId === edge.toNodeId) {
      throw new RouteCalculationError(422, 'WAREHOUSE_CONFIGURATION_INVALID', 'O armazém possui distâncias inválidas.');
    }
    return { from: edge.fromNodeId, to: edge.toNodeId, distance };
  });

  const productsByNode = new Map<string, string[]>();
  for (const item of [...order.items].sort((left, right) => left.sequence - right.sequence)) {
    const productIds = productsByNode.get(item.product.warehouseNodeId) ?? [];
    productIds.push(item.productId);
    productsByNode.set(item.product.warehouseNodeId, productIds);
  }

  return {
    warehouse: { nodes, edges },
    startNodeId: entries[0].id,
    endNodeId: exits[0].id,
    stops: Array.from(productsByNode, ([id, productIds]) => ({ id, productIds })),
    strategy: 'nearest_neighbor',
  };
}

export function registerCalculateRoute(server: FastifyInstance, routeDataSource: RouteDataSource): void {
  server.post<{ Body: unknown }>(
    '/api/v1/routes/calculate',
    async (request): Promise<{ orderId: string; route: PersistedRoute }> => {
      const orderId = parseOrderId(request.body);
      const order = await routeDataSource.findOrder(orderId);
      if (!order) {
        throw new RouteCalculationError(404, 'ORDER_NOT_FOUND', 'O pedido solicitado não foi encontrado.');
      }
      const engineRequest = warehouseRequest(await routeDataSource.findActiveWarehouse(), order);
      const engineRoute = await server.engineClient.calculateRoute(engineRequest);
      let conventionalRoute;
      try {
        conventionalRoute = await server.engineClient.calculateRoute({ ...engineRequest, strategy: 'input_order' });
      } catch (error) {
        if (!(error instanceof EngineClientError) || error.kind !== 'no_route_found') throw error;
      }
      return { orderId, route: await routeDataSource.persistRoute(order, engineRoute, conventionalRoute) };
    },
  );

  server.post<{ Body: unknown }>('/api/v1/warehouse/distance', async (request) => {
    if (typeof request.body !== 'object' || request.body === null || Array.isArray(request.body)) {
      throw new RouteCalculationError(400, 'INVALID_DISTANCE_REQUEST', 'Informe a origem e o destino.');
    }
    const body = request.body as Record<string, unknown>;
    const fromNodeId = typeof body.fromNodeId === 'string' ? body.fromNodeId.trim() : '';
    const toNodeId = typeof body.toNodeId === 'string' ? body.toNodeId.trim() : '';
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuid.test(fromNodeId) || !uuid.test(toNodeId)) throw new RouteCalculationError(400, 'INVALID_DISTANCE_REQUEST', 'A origem ou o destino é inválido.');
    const warehouse = await routeDataSource.findActiveWarehouse();
    const nodes = new Map(warehouse.nodes.map((node) => [node.id, node]));
    if (!nodes.has(fromNodeId) || !nodes.has(toNodeId)) throw new RouteCalculationError(404, 'WAREHOUSE_NODE_NOT_FOUND', 'A origem ou o destino não foi encontrado ou está inativo.');
    const baseRequest: EngineRouteRequest = {
      warehouse: {
        nodes: warehouse.nodes.map((node) => ({ id: node.id, x: Number(node.x), y: Number(node.y) })),
        edges: warehouse.edges.map((edge) => ({ from: edge.fromNodeId, to: edge.toNodeId, distance: Number(edge.distanceMeters) })),
      },
      startNodeId: fromNodeId,
      stops: [{ id: toNodeId, productIds: ['distance-query'] }],
      strategy: 'input_order',
    };
    const result = await server.engineClient.calculateRoute(baseRequest);
    return { fromNodeId, toNodeId, pathNodeIds: result.pathNodeIds, distanceMeters: result.totalDistance, distanceUnit: 'm' };
  });

  server.get<{ Params: { routeId: string } }>('/api/v1/routes/:routeId', async (request) => {
    const route = await routeDataSource.findRoute(parseRouteId(request.params.routeId));
    if (!route) throw new RouteCalculationError(404, 'ROUTE_NOT_FOUND', 'A rota solicitada não foi encontrada.');
    return { route };
  });
}
