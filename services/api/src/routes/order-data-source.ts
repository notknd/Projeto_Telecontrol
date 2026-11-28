import { PrismaClient } from '@prisma/client';

export interface OrderItemRecord {
  id: string;
  productId: string;
  requestedQuantity: number;
  collectedQuantity: number;
  productSkuSnapshot: string;
  productNameSnapshot: string;
}

export interface OrderRecord {
  id: string;
  code: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  cancelledAt: Date | null;
  items: OrderItemRecord[];
}

export interface OrderProduct {
  id: string;
  sku: string;
  name: string;
  isActive: boolean;
  stockQuantity: number;
}

export interface CreateOrderInput {
  code: string;
  items: Array<{ productId: string; quantity: number; productSkuSnapshot: string; productNameSnapshot: string }>;
}

export interface OrderDataSource {
  findOrder(orderId: string): Promise<OrderRecord | null>;
  findOrderByCode(code: string): Promise<OrderRecord | null>;
  listOrders(): Promise<OrderRecord[]>;
  findProducts(productIds: string[]): Promise<OrderProduct[]>;
  createOrder(input: CreateOrderInput): Promise<OrderRecord>;
  cancelOrder(orderId: string): Promise<OrderRecord | null>;
}

const orderInclude = {
  items: {
    select: {
      id: true, productId: true, requestedQuantity: true, collectedQuantity: true,
      productSkuSnapshot: true, productNameSnapshot: true,
    },
    orderBy: { sequence: 'asc' as const },
  },
};

export function createPrismaOrderDataSource(prisma: PrismaClient = new PrismaClient()): OrderDataSource {
  return {
    findOrder: (orderId) => prisma.order.findUnique({ where: { id: orderId }, include: orderInclude }),
    findOrderByCode: (code) => prisma.order.findUnique({ where: { code }, include: orderInclude }),
    listOrders: () => prisma.order.findMany({ include: orderInclude, orderBy: { createdAt: 'desc' } }),
    findProducts: (productIds) => prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, sku: true, name: true, isActive: true, stockQuantity: true },
    }),
    createOrder: (input) => prisma.order.create({
      data: {
        code: input.code,
        items: {
          create: input.items.map((item, index) => ({
            productId: item.productId,
            sequence: index + 1,
            requestedQuantity: item.quantity,
            productSkuSnapshot: item.productSkuSnapshot,
            productNameSnapshot: item.productNameSnapshot,
          })),
        },
      },
      include: orderInclude,
    }),
    cancelOrder: (orderId) => prisma.$transaction(async (transaction) => {
      const cancelledAt = new Date();
      const update = await transaction.order.updateMany({
        where: { id: orderId, status: { in: ['PENDING', 'ROUTED', 'COLLECTING'] } },
        data: { status: 'CANCELLED', cancelledAt },
      });
      if (update.count !== 1) return null;

      await transaction.route.updateMany({
        where: { orderId, status: { in: ['CALCULATED', 'IN_USE'] } },
        data: { status: 'INVALIDATED' },
      });
      await transaction.collection.updateMany({
        where: { orderId, status: 'IN_PROGRESS' },
        data: { status: 'CANCELLED', cancelledAt },
      });

      return transaction.order.findUnique({ where: { id: orderId }, include: orderInclude });
    }),
  };
}
