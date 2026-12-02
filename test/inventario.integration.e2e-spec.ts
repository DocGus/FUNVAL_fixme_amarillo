import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { EstadoPedido, Prisma } from '@prisma/client';
import { PedidosService } from '../src/pedidos/pedidos.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { ProductosService } from '../src/productos/productos.service.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('Inventario y productos (PostgreSQL)', () => {
  const prisma = new PrismaService({
    datasources: { db: { url: databaseUrl } },
  });
  const pedidos = new PedidosService(prisma);
  const productos = new ProductosService(prisma);
  let userId: number;
  let productoId: number;

  function pedidosConBarrera() {
    let llegadas = 0;
    let liberar!: () => void;
    const barrera = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    const cliente = {
      $transaction: (
        callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
      ) =>
        prisma.$transaction((tx) =>
          callback(
            new Proxy(tx, {
              get(target, propiedad, receiver) {
                if (propiedad !== 'pedido') {
                  return Reflect.get(target, propiedad, receiver);
                }
                return new Proxy(target.pedido, {
                  get(delegate, metodo, delegateReceiver) {
                    if (metodo !== 'updateMany') {
                      return Reflect.get(delegate, metodo, delegateReceiver);
                    }
                    return async (
                      ...args: Parameters<typeof delegate.updateMany>
                    ) => {
                      if (++llegadas === 2) liberar();
                      await barrera;
                      return delegate.updateMany(...args);
                    };
                  },
                });
              },
            }),
          ),
        ),
    };
    return new PedidosService(cliente as never);
  }

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    userId = 0;
    productoId = 0;
    const user = await prisma.user.create({
      data: {
        name: 'Test',
        email: `${randomUUID()}@test.invalid`,
        password: 'test',
      },
    });
    userId = user.id;
    const producto = await prisma.producto.create({
      data: { nombre: 'Producto de prueba', precio: 1, stock: 5 },
    });
    productoId = producto.id;
  });

  afterEach(async () => {
    if (userId) {
      await prisma.pedido.deleteMany({ where: { userId } });
    }
    if (productoId) {
      await prisma.producto.deleteMany({ where: { id: productoId } });
    }
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('confirma y cancela simultáneamente sin duplicar movimientos', async () => {
    const pedido = await prisma.pedido.create({
      data: { userId, productoId, cantidad: 3 },
    });
    let servicio = pedidosConBarrera();
    const cambiar = (estado: EstadoPedido) =>
      servicio.update(pedido.id, { estado }, userId, 'USER');

    const confirmaciones = await Promise.all([
      cambiar(EstadoPedido.CONFIRMADO),
      cambiar(EstadoPedido.CONFIRMADO),
    ]);
    expect(
      confirmaciones.every(
        (resultado) => resultado.estado === EstadoPedido.CONFIRMADO,
      ),
    ).toBe(true);
    expect(
      (await prisma.producto.findUniqueOrThrow({ where: { id: productoId } }))
        .stock,
    ).toBe(2);

    servicio = pedidosConBarrera();
    const cancelaciones = await Promise.all([
      cambiar(EstadoPedido.CANCELADO),
      cambiar(EstadoPedido.CANCELADO),
    ]);
    expect(
      cancelaciones.every(
        (resultado) => resultado.estado === EstadoPedido.CANCELADO,
      ),
    ).toBe(true);
    expect(
      (await prisma.producto.findUniqueOrThrow({ where: { id: productoId } }))
        .stock,
    ).toBe(5);
    await expect(
      pedidos.update(
        pedido.id,
        { estado: EstadoPedido.CONFIRMADO },
        userId,
        'USER',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('no vende más stock del disponible entre pedidos y revierte el estado fallido', async () => {
    const primerPedido = await prisma.pedido.create({
      data: { userId, productoId, cantidad: 3 },
    });
    const segundoPedido = await prisma.pedido.create({
      data: { userId, productoId, cantidad: 3 },
    });

    const servicio = pedidosConBarrera();
    const resultados = await Promise.allSettled([
      servicio.update(
        primerPedido.id,
        { estado: EstadoPedido.CONFIRMADO },
        userId,
        'USER',
      ),
      servicio.update(
        segundoPedido.id,
        { estado: EstadoPedido.CONFIRMADO },
        userId,
        'USER',
      ),
    ]);
    expect(
      resultados.filter((resultado) => resultado.status === 'fulfilled'),
    ).toHaveLength(1);
    const fallido = resultados.find(
      (resultado) => resultado.status === 'rejected',
    );
    expect(fallido?.status === 'rejected' && fallido.reason).toBeInstanceOf(
      ConflictException,
    );
    expect(
      (await prisma.producto.findUniqueOrThrow({ where: { id: productoId } }))
        .stock,
    ).toBe(2);
    const estados = await prisma.pedido.findMany({
      where: { id: { in: [primerPedido.id, segundoPedido.id] } },
      select: { estado: true },
    });
    expect(estados.map(({ estado }) => estado).sort()).toEqual([
      EstadoPedido.CONFIRMADO,
      EstadoPedido.PENDIENTE,
    ]);
  });

  it('rechaza eliminar un producto vinculado a un pedido', async () => {
    await prisma.pedido.create({ data: { userId, productoId, cantidad: 1 } });

    await expect(productos.remove(productoId)).rejects.toThrow(
      ConflictException,
    );
    expect(
      await prisma.producto.findUnique({ where: { id: productoId } }),
    ).not.toBeNull();
  });
});
