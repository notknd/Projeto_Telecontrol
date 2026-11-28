import { PrismaClient, WarehouseNodeType } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

type NodeSeed = {
  code: string;
  type: WarehouseNodeType;
  x: string;
  y: string;
  label: string;
};

const nodes: NodeSeed[] = [
  { code: 'ENTRY-01', type: 'ENTRY', x: '0', y: '0', label: 'Entrada' },
  { code: 'AISLE-A-01', type: 'AISLE', x: '4', y: '0', label: 'Corredor A' },
  { code: 'CROSS-01', type: 'INTERSECTION', x: '4', y: '5', label: 'Cruzamento central' },
  { code: 'STORAGE-A-01', type: 'STORAGE', x: '7', y: '0', label: 'Posição A-01' },
  { code: 'STORAGE-B-01', type: 'STORAGE', x: '7', y: '5', label: 'Posição B-01' },
  { code: 'STORAGE-C-01', type: 'STORAGE', x: '11', y: '5', label: 'Posição C-01' },
  { code: 'EXIT-01', type: 'EXIT', x: '15', y: '5', label: 'Saída' },
  { code: 'AISLE-B-01', type: 'AISLE', x: '4', y: '10', label: 'Corredor B' },
  { code: 'STORAGE-D-01', type: 'STORAGE', x: '7', y: '10', label: 'Posição D-01' },
  { code: 'CROSS-02', type: 'INTERSECTION', x: '11', y: '10', label: 'Cruzamento leste' },
  { code: 'STORAGE-E-01', type: 'STORAGE', x: '11', y: '7', label: 'Posição E-01' },
  { code: 'AISLE-C-01', type: 'AISLE', x: '15', y: '10', label: 'Corredor C' },
  { code: 'STORAGE-F-01', type: 'STORAGE', x: '18', y: '10', label: 'Posição F-01' },
  { code: 'STORAGE-G-01', type: 'STORAGE', x: '18', y: '5', label: 'Posição G-01' },
  { code: 'STORAGE-H-01', type: 'STORAGE', x: '0', y: '10', label: 'Posição H-01' },
];

const bidirectionalConnections = [
  ['ENTRY-01', 'AISLE-A-01', '4'],
  ['AISLE-A-01', 'STORAGE-A-01', '3'],
  ['AISLE-A-01', 'CROSS-01', '5'],
  ['CROSS-01', 'STORAGE-B-01', '3'],
  ['STORAGE-B-01', 'STORAGE-C-01', '4'],
  ['STORAGE-C-01', 'EXIT-01', '4'],
  ['CROSS-01', 'AISLE-B-01', '5'],
  ['AISLE-B-01', 'STORAGE-D-01', '3'],
  ['AISLE-B-01', 'CROSS-02', '7'],
  ['CROSS-02', 'STORAGE-E-01', '3'],
  ['CROSS-02', 'AISLE-C-01', '4'],
  ['AISLE-C-01', 'EXIT-01', '5'],
  ['AISLE-C-01', 'STORAGE-F-01', '3'],
  ['EXIT-01', 'STORAGE-G-01', '3'],
  ['AISLE-B-01', 'STORAGE-H-01', '4'],
] as const;

const products = [
  { sku: 'SP-BOX-01', name: 'Caixa organizadora', category: 'Organização', weightKg: '1.500', stockQuantity: 24, nodeCode: 'STORAGE-A-01' },
  { sku: 'SP-LAMP-01', name: 'Luminária de mesa', category: 'Iluminação', weightKg: '0.850', stockQuantity: 18, nodeCode: 'STORAGE-B-01' },
  { sku: 'SP-MUG-01', name: 'Caneca térmica', category: 'Cozinha', weightKg: '0.420', stockQuantity: 30, nodeCode: 'STORAGE-C-01' },
  { sku: 'SP-GPU-01', name: 'Placa de vídeo GeForce RTX 12 GB', category: 'Hardware', weightKg: '0.950', stockQuantity: 8, nodeCode: 'STORAGE-F-01' },
  { sku: 'SP-CPU-01', name: 'Processador Ryzen 7 AM5', category: 'Hardware', weightKg: '0.450', stockQuantity: 12, nodeCode: 'STORAGE-D-01' },
  { sku: 'SP-MB-01', name: 'Placa-mãe B650 AM5', category: 'Hardware', weightKg: '1.100', stockQuantity: 9, nodeCode: 'STORAGE-H-01' },
  { sku: 'SP-RAM-01', name: 'Memória DDR5 32 GB', category: 'Hardware', weightKg: '0.120', stockQuantity: 20, nodeCode: 'STORAGE-D-01' },
  { sku: 'SP-SSD-01', name: 'SSD NVMe 2 TB', category: 'Armazenamento', weightKg: '0.050', stockQuantity: 16, nodeCode: 'STORAGE-E-01' },
  { sku: 'SP-PSU-01', name: 'Fonte 850 W 80 Plus Gold', category: 'Hardware', weightKg: '2.100', stockQuantity: 10, nodeCode: 'STORAGE-F-01' },
  { sku: 'SP-CASE-01', name: 'Gabinete Mid-Tower Airflow', category: 'Hardware', weightKg: '6.800', stockQuantity: 7, nodeCode: 'STORAGE-H-01' },
  { sku: 'SP-MON-01', name: 'Monitor QHD 165 Hz', category: 'Periféricos', weightKg: '5.200', stockQuantity: 6, nodeCode: 'STORAGE-G-01' },
  { sku: 'SP-KEY-01', name: 'Teclado mecânico RGB', category: 'Periféricos', weightKg: '0.900', stockQuantity: 14, nodeCode: 'STORAGE-E-01' },
  { sku: 'SP-MOUSE-01', name: 'Mouse gaming 26K', category: 'Periféricos', weightKg: '0.110', stockQuantity: 22, nodeCode: 'STORAGE-G-01' },
  { sku: 'SP-HEADSET-01', name: 'Headset gaming USB', category: 'Periféricos', weightKg: '0.340', stockQuantity: 15, nodeCode: 'STORAGE-C-01' },
  { sku: 'SP-PAD-01', name: 'Mousepad XXL', category: 'Periféricos', weightKg: '0.650', stockQuantity: 18, nodeCode: 'STORAGE-D-01' },
] as const;

const orders = [
  { code: 'DEMO-SHORT', items: [{ sku: 'SP-BOX-01', quantity: 1 }] },
  { code: 'DEMO-MULTI-STOP', items: [{ sku: 'SP-BOX-01', quantity: 2 }, { sku: 'SP-LAMP-01', quantity: 1 }, { sku: 'SP-MUG-01', quantity: 3 }, { sku: 'SP-GPU-01', quantity: 1 }, { sku: 'SP-KEY-01', quantity: 1 }, { sku: 'SP-MOUSE-01', quantity: 1 }] },
  { code: 'DEMO-CONVENTIONAL', items: [{ sku: 'SP-MUG-01', quantity: 1 }, { sku: 'SP-BOX-01', quantity: 1 }, { sku: 'SP-LAMP-01', quantity: 1 }] },
  { code: 'DEMO-GAMING-PC', items: [{ sku: 'SP-GPU-01', quantity: 1 }, { sku: 'SP-CASE-01', quantity: 1 }, { sku: 'SP-CPU-01', quantity: 1 }, { sku: 'SP-PSU-01', quantity: 1 }, { sku: 'SP-MB-01', quantity: 1 }, { sku: 'SP-RAM-01', quantity: 1 }, { sku: 'SP-SSD-01', quantity: 1 }] },
  { code: 'DEMO-PERIPHERALS', items: [{ sku: 'SP-MON-01', quantity: 1 }, { sku: 'SP-MOUSE-01', quantity: 1 }, { sku: 'SP-PAD-01', quantity: 1 }, { sku: 'SP-KEY-01', quantity: 1 }, { sku: 'SP-HEADSET-01', quantity: 1 }] },
] as const;

async function seed() {
  const nodeByCode = new Map<string, { id: string }>();

  for (const node of nodes) {
    const persistedNode = await prisma.warehouseNode.upsert({
      where: { code: node.code },
      create: node,
      update: { type: node.type, x: node.x, y: node.y, label: node.label, isActive: true },
    });
    nodeByCode.set(node.code, persistedNode);
  }

  for (const [fromCode, toCode, distanceMeters] of bidirectionalConnections) {
    const fromNodeId = nodeByCode.get(fromCode)?.id;
    const toNodeId = nodeByCode.get(toCode)?.id;
    if (!fromNodeId || !toNodeId) throw new Error(`Nó ausente na seed: ${fromCode} -> ${toCode}`);

    for (const [edgeFromNodeId, edgeToNodeId] of [[fromNodeId, toNodeId], [toNodeId, fromNodeId]]) {
      await prisma.warehouseEdge.upsert({
        where: { fromNodeId_toNodeId: { fromNodeId: edgeFromNodeId, toNodeId: edgeToNodeId } },
        create: { fromNodeId: edgeFromNodeId, toNodeId: edgeToNodeId, distanceMeters },
        update: { distanceMeters, isActive: true },
      });
    }
  }

  const productBySku = new Map<string, { id: string; sku: string; name: string }>();
  for (const product of products) {
    const warehouseNodeId = nodeByCode.get(product.nodeCode)?.id;
    if (!warehouseNodeId) throw new Error(`Posição ausente na seed: ${product.nodeCode}`);
    const { nodeCode: _, ...productData } = product;
    const persistedProduct = await prisma.product.upsert({
      where: { sku: product.sku },
      create: { ...productData, warehouseNodeId },
      update: { ...productData, warehouseNodeId, isActive: true },
    });
    productBySku.set(product.sku, persistedProduct);
  }

  for (const order of orders) {
    const persistedOrder = await prisma.order.upsert({
      where: { code: order.code },
      create: { code: order.code },
      update: { status: 'PENDING', completedAt: null, cancelledAt: null },
    });

    for (const [index, item] of order.items.entries()) {
      const product = productBySku.get(item.sku);
      if (!product) throw new Error(`Produto ausente na seed: ${item.sku}`);
      await prisma.orderItem.upsert({
        where: { orderId_productId: { orderId: persistedOrder.id, productId: product.id } },
        create: {
          orderId: persistedOrder.id,
          productId: product.id,
          sequence: index + 1,
          requestedQuantity: item.quantity,
          productSkuSnapshot: product.sku,
          productNameSnapshot: product.name,
        },
        update: {
          sequence: index + 1,
          requestedQuantity: item.quantity,
          collectedQuantity: 0,
          productSkuSnapshot: product.sku,
          productNameSnapshot: product.name,
        },
      });
    }
  }

  // ── Default users ──────────────────────────────────────────────────────────
  const defaultUsers = [
    { username: 'admin',    password: 'admin123',    role: 'ADMIN'    as const },
    { username: 'gestor',   password: 'gestor123',   role: 'GESTOR'   as const },
    { username: 'operador', password: 'operador123', role: 'OPERADOR' as const },
  ];

  for (const { username, password, role } of defaultUsers) {
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.upsert({
      where: { username },
      create: { username, passwordHash, role, isActive: true },
      update: { role, isActive: true },
    });
  }

  console.info('Seed concluída: 15 nós, 30 conexões, 15 produtos, 5 pedidos de demonstração e 3 usuários padrão.');
}

seed()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
