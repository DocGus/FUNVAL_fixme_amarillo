import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateProductoDto } from './dto/create-producto.dto.js';
import { UpdateProductoDto } from './dto/update-producto.dto.js';

@Injectable()
export class ProductosService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.producto.findMany();
  }

  async findOne(id: number) {
    const producto = await this.prisma.producto.findUnique({ where: { id } });
    if (!producto) {
      throw new NotFoundException('Producto no encontrado');
    }
    return producto;
  }

  create(createProductoDto: CreateProductoDto) {
    const { nombre, descripcion, precio, stock } = createProductoDto;
    return this.prisma.producto.create({
      data: { nombre, descripcion, precio, stock },
    });
  }

  async update(id: number, updateProductoDto: UpdateProductoDto) {
    await this.findOne(id);
    const { nombre, descripcion, precio, stock } = updateProductoDto;
    return this.prisma.producto.update({
      where: { id },
      data: { nombre, descripcion, precio, stock },
    });
  }

  async remove(id: number) {
    await this.findOne(id);
    try {
      return await this.prisma.producto.delete({ where: { id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2003') {
          throw new ConflictException(
            'El producto está relacionado con pedidos',
          );
        }
        if (error.code === 'P2025') {
          throw new NotFoundException('Producto no encontrado');
        }
      }
      throw error;
    }
  }
}
