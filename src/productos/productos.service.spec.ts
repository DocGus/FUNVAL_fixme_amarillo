import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ProductosService } from './productos.service.js';

describe('ProductosService - campos permitidos', () => {
  const prisma = {
    producto: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  };
  const service = new ProductosService(prisma as never);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('solo envía los campos del producto al crearlo', async () => {
    const data = {
      nombre: 'Lavadora',
      precio: 100,
      stock: 5,
      pedidos: { create: { cantidad: 1 } },
      id: 999,
    };

    await service.create(data);

    expect(prisma.producto.create).toHaveBeenCalledWith({
      data: {
        nombre: 'Lavadora',
        descripcion: undefined,
        precio: 100,
        stock: 5,
      },
    });
  });

  it('solo envía los campos del producto al actualizarlo', async () => {
    prisma.producto.findUnique.mockResolvedValue({ id: 10 });
    const data = { stock: 5, pedidos: { deleteMany: {} }, id: 999 };

    await service.update(10, data);

    expect(prisma.producto.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: {
        nombre: undefined,
        descripcion: undefined,
        precio: undefined,
        stock: 5,
      },
    });
  });
});

describe('ProductosService.remove', () => {
  let prisma: {
    producto: {
      findUnique: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
  };
  let service: ProductosService;

  beforeEach(() => {
    prisma = {
      producto: {
        findUnique: vi.fn(),
        delete: vi.fn(),
      },
    };
    service = new ProductosService(prisma as never);
  });

  it('devuelve el producto eliminado', async () => {
    const producto = { id: 10, nombre: 'Lavadora' };
    prisma.producto.findUnique.mockResolvedValue(producto);
    prisma.producto.delete.mockResolvedValue(producto);

    await expect(service.remove(10)).resolves.toEqual(producto);
    expect(prisma.producto.delete).toHaveBeenCalledWith({ where: { id: 10 } });
  });

  it('rechaza un producto inexistente', async () => {
    prisma.producto.findUnique.mockResolvedValue(null);

    await expect(service.remove(999)).rejects.toThrow(NotFoundException);
    expect(prisma.producto.delete).not.toHaveBeenCalled();
  });

  it('traduce una violación de clave foránea a conflicto', async () => {
    prisma.producto.findUnique.mockResolvedValue({ id: 10 });
    prisma.producto.delete.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError(
        'Foreign key constraint failed',
        {
          code: 'P2003',
          clientVersion: '6.19.3',
        },
      ),
    );

    await expect(service.remove(10)).rejects.toThrow(ConflictException);
  });

  it('informa si el producto desaparece entre la búsqueda y la eliminación', async () => {
    prisma.producto.findUnique.mockResolvedValue({ id: 10 });
    prisma.producto.delete.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Record not found', {
        code: 'P2025',
        clientVersion: '6.19.3',
      }),
    );

    await expect(service.remove(10)).rejects.toThrow(NotFoundException);
  });

  it('propaga errores inesperados', async () => {
    const error = new Error('Database unavailable');
    prisma.producto.findUnique.mockResolvedValue({ id: 10 });
    prisma.producto.delete.mockRejectedValue(error);

    await expect(service.remove(10)).rejects.toBe(error);
  });
});
