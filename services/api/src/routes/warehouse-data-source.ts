import { PrismaClient } from '@prisma/client';

export interface WarehouseLayout {
  nodes: Array<{
    id: string;
    code: string;
    type: string;
    x: number;
    y: number;
    label: string | null;
    isActive: boolean;
  }>;
  edges: Array<{
    id: string;
    fromNodeId: string;
    toNodeId: string;
    distanceMeters: number;
  }>;
}

export interface WarehouseDataSource {
  findActiveWarehouse(): Promise<WarehouseLayout>;
  createNode(input: { code: string; type: string; x: number; y: number; label: string | null }): Promise<WarehouseMutationResult<WarehouseLayout['nodes'][number]>>;
  updateNode(nodeId: string, input: { code?: string; x?: number; y?: number; label?: string | null; isActive?: boolean }): Promise<WarehouseMutationResult<WarehouseLayout['nodes'][number]>>;
  createEdge(input: { fromNodeId: string; toNodeId: string; distanceMeters: number }): Promise<WarehouseMutationResult<WarehouseLayout['edges'][number]>>;
  updateEdge(edgeId: string, input: { distanceMeters?: number; isActive?: boolean }): Promise<WarehouseMutationResult<WarehouseLayout['edges'][number]>>;
}

export type WarehouseMutationResult<T> = { kind: 'updated'; value: T } | { kind: 'not_found' } | { kind: 'in_use' };

export function createPrismaWarehouseDataSource(
  prisma: PrismaClient = new PrismaClient(),
): WarehouseDataSource {
  return {
    async findActiveWarehouse() {
      const nodes = await prisma.warehouseNode.findMany({
        where: { isActive: true },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, type: true, x: true, y: true, label: true, isActive: true },
      });
      const nodeIds = new Set(nodes.map((node) => node.id));
      const edges = await prisma.warehouseEdge.findMany({
        where: { isActive: true },
        orderBy: [{ fromNodeId: 'asc' }, { toNodeId: 'asc' }],
        select: { id: true, fromNodeId: true, toNodeId: true, distanceMeters: true },
      });

      return {
        nodes: nodes.map((node) => ({ ...node, x: Number(node.x), y: Number(node.y) })),
        edges: edges
          .filter((edge) => nodeIds.has(edge.fromNodeId) && nodeIds.has(edge.toNodeId))
          .map((edge) => ({ ...edge, distanceMeters: Number(edge.distanceMeters) })),
      };
    },
    async createNode(input) {
      const node = await prisma.warehouseNode.create({ data: { ...input, type: input.type as never } });
      return { kind: 'updated', value: { ...node, x: Number(node.x), y: Number(node.y) } };
    },
    async updateNode(nodeId, input) {
      return prisma.$transaction(async (tx) => {
        const node = await tx.warehouseNode.findUnique({ where: { id: nodeId }, select: { id: true, type: true } });
        if (!node) return { kind: 'not_found' };
        if (input.isActive === false) {
          if (node.type === 'ENTRY' || node.type === 'EXIT') return { kind: 'in_use' };
          const product = await tx.product.findFirst({ where: { warehouseNodeId: nodeId, isActive: true }, select: { id: true } });
          if (product) return { kind: 'in_use' };
        }
        const updated = await tx.warehouseNode.update({ where: { id: nodeId }, data: input });
        await tx.route.updateMany({ where: { status: 'CALCULATED' }, data: { status: 'INVALIDATED' } });
        return { kind: 'updated', value: { ...updated, x: Number(updated.x), y: Number(updated.y) } };
      });
    },
    async createEdge(input) {
      return prisma.$transaction(async (tx) => {
        const [from, to] = await Promise.all([
          tx.warehouseNode.findUnique({ where: { id: input.fromNodeId }, select: { isActive: true } }),
          tx.warehouseNode.findUnique({ where: { id: input.toNodeId }, select: { isActive: true } }),
        ]);
        if (!from?.isActive || !to?.isActive) return { kind: 'not_found' };
        const edge = await tx.warehouseEdge.create({ data: input });
        await tx.route.updateMany({ where: { status: 'CALCULATED' }, data: { status: 'INVALIDATED' } });
        return { kind: 'updated', value: { ...edge, distanceMeters: Number(edge.distanceMeters) } };
      });
    },
    async updateEdge(edgeId, input) {
      return prisma.$transaction(async (tx) => {
        const edge = await tx.warehouseEdge.findUnique({ where: { id: edgeId }, select: { id: true } });
        if (!edge) return { kind: 'not_found' };
        const updated = await tx.warehouseEdge.update({ where: { id: edgeId }, data: input });
        await tx.route.updateMany({ where: { status: 'CALCULATED' }, data: { status: 'INVALIDATED' } });
        return { kind: 'updated', value: { ...updated, distanceMeters: Number(updated.distanceMeters) } };
      });
    },
  };
}
