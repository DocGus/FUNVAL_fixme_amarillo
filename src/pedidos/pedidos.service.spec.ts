import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { EstadoPedido, Prisma } from '@prisma/client';
import { PedidosService } from './pedidos.service.js';

describe('PedidosService.update', () => {
  const pedido = {
    id: 25,
    userId: 1,
    productoId: 10,
    cantidad: 3,
    estado: EstadoPedido.PENDIENTE,
  };
  let tx: {
    pedido: {
      findUnique: ReturnType<typeof vi.fn>;
      findUniqueOrThrow: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    producto: {
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
  };
  let service: PedidosService;

  beforeEach(() => {
    tx = {
      pedido: {
        findUnique: vi.fn().mockResolvedValue(pedido),
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          ...pedido,
          estado: EstadoPedido.CONFIRMADO,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      producto: {
        update: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      $transaction: (
        callback: (client: Prisma.TransactionClient) => Promise<unknown>,
      ) => callback(tx as never),
    };
    service = new PedidosService(prisma as never);
  });

  it('confirma un pedido pendiente y descuenta stock condicionalmente', async () => {
    const result = await service.update(
      25,
      { estado: EstadoPedido.CONFIRMADO },
      1,
      'USER',
    );

    expect(tx.pedido.updateMany).toHaveBeenCalledWith({
      where: { id: 25, estado: EstadoPedido.PENDIENTE },
      data: { estado: EstadoPedido.CONFIRMADO },
    });
    expect(tx.producto.updateMany).toHaveBeenCalledWith({
      where: { id: 10, stock: { gte: 3 } },
      data: { stock: { decrement: 3 } },
    });
    expect(result.estado).toBe(EstadoPedido.CONFIRMADO);
  });

  it('no descuenta otra vez un pedido confirmado', async () => {
    tx.pedido.findUnique.mockResolvedValue({
      ...pedido,
      estado: EstadoPedido.CONFIRMADO,
    });

    await service.update(25, { estado: EstadoPedido.CONFIRMADO }, 1, 'USER');

    expect(tx.pedido.updateMany).not.toHaveBeenCalled();
    expect(tx.producto.updateMany).not.toHaveBeenCalled();
  });

  it('devuelve stock al cancelar un pedido confirmado', async () => {
    tx.pedido.findUnique.mockResolvedValue({
      ...pedido,
      estado: EstadoPedido.CONFIRMADO,
    });

    await service.update(25, { estado: EstadoPedido.CANCELADO }, 1, 'USER');

    expect(tx.producto.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: { stock: { increment: 3 } },
    });
  });

  it('cancela un pedido pendiente sin mover stock y permite al administrador actuar', async () => {
    await service.update(25, { estado: EstadoPedido.CANCELADO }, 2, 'ADMIN');

    expect(tx.pedido.updateMany).toHaveBeenCalledOnce();
    expect(tx.producto.update).not.toHaveBeenCalled();
    expect(tx.producto.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    [EstadoPedido.CANCELADO, EstadoPedido.CONFIRMADO],
    [EstadoPedido.CONFIRMADO, EstadoPedido.PENDIENTE],
  ])('rechaza la transición %s → %s', async (estado, nuevoEstado) => {
    tx.pedido.findUnique.mockResolvedValue({ ...pedido, estado });

    await expect(
      service.update(25, { estado: nuevoEstado }, 1, 'USER'),
    ).rejects.toThrow(ConflictException);
    expect(tx.pedido.updateMany).not.toHaveBeenCalled();
  });

  it('rechaza una confirmación con stock insuficiente', async () => {
    tx.producto.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.update(25, { estado: EstadoPedido.CONFIRMADO }, 1, 'USER'),
    ).rejects.toThrow(ConflictException);
  });

  it('no mueve stock si otra operación ya aplicó el mismo estado', async () => {
    tx.pedido.updateMany.mockResolvedValue({ count: 0 });
    tx.pedido.findUnique
      .mockResolvedValueOnce(pedido)
      .mockResolvedValueOnce({ ...pedido, estado: EstadoPedido.CONFIRMADO });

    const result = await service.update(
      25,
      { estado: EstadoPedido.CONFIRMADO },
      1,
      'USER',
    );

    expect(result.estado).toBe(EstadoPedido.CONFIRMADO);
    expect(tx.producto.updateMany).not.toHaveBeenCalled();
  });

  it('rechaza si otra operación cambió el pedido a un estado distinto', async () => {
    tx.pedido.updateMany.mockResolvedValue({ count: 0 });
    tx.pedido.findUnique
      .mockResolvedValueOnce(pedido)
      .mockResolvedValueOnce({ ...pedido, estado: EstadoPedido.CANCELADO });

    await expect(
      service.update(25, { estado: EstadoPedido.CONFIRMADO }, 1, 'USER'),
    ).rejects.toThrow(ConflictException);
    expect(tx.producto.updateMany).not.toHaveBeenCalled();
  });

  it('rechaza a un usuario que no es propietario', async () => {
    await expect(
      service.update(25, { estado: EstadoPedido.CANCELADO }, 2, 'USER'),
    ).rejects.toThrow(ForbiddenException);
    expect(tx.pedido.updateMany).not.toHaveBeenCalled();
  });

  it('rechaza un pedido inexistente', async () => {
    tx.pedido.findUnique.mockResolvedValue(null);
    await expect(
      service.update(25, { estado: EstadoPedido.CONFIRMADO }, 1, 'USER'),
    ).rejects.toThrow(NotFoundException);
  });
});
