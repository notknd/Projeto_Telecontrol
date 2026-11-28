import { PrismaClient } from '@prisma/client';

export interface ProductRecord {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  weightKg: number;
  stockQuantity: number;
  warehouseNodeId: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductDataSource {
  findWarehouseNode(nodeId: string): Promise<{ id: string; isActive: boolean; type: string } | null>;
  findProductBySku(sku: string): Promise<ProductRecord | null>;
  findProduct(productId: string): Promise<ProductRecord | null>;
  listProducts(): Promise<ProductRecord[]>;
  createProduct(input: Omit<ProductRecord, 'id' | 'createdAt' | 'updatedAt'>): Promise<ProductRecord>;
  updateProduct(productId: string, input: Partial<Omit<ProductRecord, 'id' | 'createdAt' | 'updatedAt'>>): Promise<ProductUpdateResult>;
}

export type ProductUpdateResult =
  | { kind: 'updated'; product: ProductRecord }
  | { kind: 'not_found' }
  | { kind: 'active_collection' };

function toProductRecord(product: {
  id: string; sku: string; name: string; category: string | null; weightKg: { toString(): string };
  stockQuantity: number; warehouseNodeId: string; isActive: boolean; createdAt: Date; updatedAt: Date;
}): ProductRecord {
  return { ...product, weightKg: Number(product.weightKg) };
}

export function createPrismaProductDataSource(prisma: PrismaClient = new PrismaClient()): ProductDataSource {
  return {
    findWarehouseNode: (nodeId) => prisma.warehouseNode.findUnique({
      where: { id: nodeId }, select: { id: true, isActive: true, type: true },
    }),
    findProductBySku: async (sku) => {
      const product = await prisma.product.findUnique({ where: { sku } });
      return product ? toProductRecord(product) : null;
    },
    findProduct: async (productId) => {
      const product = await prisma.product.findUnique({ where: { id: productId } });
      return product ? toProductRecord(product) : null;
    },
    listProducts: async () => (await prisma.product.findMany({ orderBy: { sku: 'asc' } })).map(toProductRecord),
    createProduct: async (input) => toProductRecord(await prisma.product.create({ data: input })),
    updateProduct: async (productId, input) => prisma.$transaction(async (transaction) => {
      const existing = await transaction.product.findUnique({ where: { id: productId }, select: { id: true } });
      if (!existing) return { kind: 'not_found' };

      const activeCollection = await transaction.collection.findFirst({
        where: { status: 'IN_PROGRESS', items: { some: { orderItem: { productId } } } },
        select: { id: true },
      });
      if (activeCollection) return { kind: 'active_collection' };

      const product = await transaction.product.update({ where: { id: productId }, data: input });
      const orderItems = await transaction.orderItem.findMany({ where: { productId }, select: { orderId: true } });
      const orderIds = [...new Set(orderItems.map((item) => item.orderId))];
      if (orderIds.length) {
        await transaction.route.updateMany({
          where: { orderId: { in: orderIds }, status: 'CALCULATED' },
          data: { status: 'INVALIDATED' },
        });
      }
      return { kind: 'updated', product: toProductRecord(product) };
    }),
  };
}
