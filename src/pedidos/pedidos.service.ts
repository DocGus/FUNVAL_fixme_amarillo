import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreatePedidoDto } from './dto/create-pedido.dto.js';
import { UpdatePedidoDto } from './dto/update-pedido.dto.js';

@Injectable()
export class PedidosService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.pedido.findMany({
      include: {
        producto: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });
  }

  findMine(userId: number) {
    return this.prisma.pedido.findMany({
      where: { userId },
      include: { producto: true },
    });
  }

  async findOne(id: number) {
    const pedido = await this.prisma.pedido.findUnique({
      where: { id },
      include: { producto: true },
    });

    if (!pedido) {
      throw new NotFoundException('Pedido no encontrado');
    }

    return pedido;
  }

  create(userId: number, createPedidoDto: CreatePedidoDto) {
    return this.prisma.pedido.create({
      data: {
        userId,
        productoId: createPedidoDto.productoId,
        cantidad: createPedidoDto.cantidad,
      },
    });
  }

  async update(
    id: number,
    updatePedidoDto: UpdatePedidoDto,
    userId: number,
    role: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const pedido = await tx.pedido.findUnique({
        where: { id },
        include: { producto: true },
      });

      if (!pedido) {
        throw new NotFoundException('Pedido no encontrado');
      }

      if (role !== 'ADMIN' && pedido.userId !== userId) {
        throw new ForbiddenException(
          'No tienes permiso para modificar este pedido',
        );
      }

      const nuevoEstado = updatePedidoDto.estado;
      if (!nuevoEstado || nuevoEstado === pedido.estado) {
        return pedido;
      }

      if (
        pedido.estado === 'CANCELADO' ||
        (pedido.estado === 'CONFIRMADO' && nuevoEstado === 'PENDIENTE')
      ) {
        throw new ConflictException('Transición de estado no permitida');
      }

      const cambio = await tx.pedido.updateMany({
        where: { id, estado: pedido.estado },
        data: { estado: nuevoEstado },
      });
      if (cambio.count !== 1) {
        const pedidoActual = await tx.pedido.findUnique({ where: { id } });
        if (pedidoActual?.estado === nuevoEstado) {
          return pedidoActual;
        }
        throw new ConflictException(
          'El estado del pedido cambió durante la operación',
        );
      }

      if (pedido.estado === 'PENDIENTE' && nuevoEstado === 'CONFIRMADO') {
        const productoActualizado = await tx.producto.updateMany({
          where: {
            id: pedido.productoId,
            stock: { gte: pedido.cantidad },
          },
          data: { stock: { decrement: pedido.cantidad } },
        });

        if (productoActualizado.count !== 1) {
          throw new ConflictException(
            'Stock insuficiente para confirmar el pedido',
          );
        }
      }

      if (pedido.estado === 'CONFIRMADO' && nuevoEstado === 'CANCELADO') {
        await tx.producto.update({
          where: { id: pedido.productoId },
          data: { stock: { increment: pedido.cantidad } },
        });
      }

      return tx.pedido.findUniqueOrThrow({ where: { id } });
    });
  }
}
