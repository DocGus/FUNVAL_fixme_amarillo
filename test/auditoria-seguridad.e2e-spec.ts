import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { AuthController } from '../src/auth/auth.controller.js';
import { AuthService } from '../src/auth/auth.service.js';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../src/auth/guards/roles.guard.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { ProductosController } from '../src/productos/productos.controller.js';
import { ProductosService } from '../src/productos/productos.service.js';
import { UsersController } from '../src/users/users.controller.js';
import { UsersService } from '../src/users/users.service.js';

describe('Auditoría de seguridad (HTTP)', () => {
  const secret = 'secret-for-http-tests';
  const profile = {
    id: 1,
    name: 'Usuario de prueba',
    email: 'user@example.test',
    role: 'ADMIN',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };
  let app: INestApplication;
  let token: string;
  const prisma = {
    user: { findUnique: vi.fn() },
    producto: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  };

  beforeAll(async () => {
    const password = await bcrypt.hash('password-de-prueba', 10);
    prisma.user.findUnique.mockImplementation(
      async ({ where, select }: Prisma.UserFindUniqueArgs) => {
        if (where.email === profile.email || where.id === profile.id) {
          return select ? profile : { ...profile, password };
        }
        return null;
      },
    );
    prisma.producto.findUnique.mockResolvedValue({ id: 10 });
    prisma.producto.create.mockImplementation(async ({ data }) => ({
      id: 10,
      ...data,
    }));
    prisma.producto.update.mockImplementation(async ({ data }) => ({
      id: 10,
      ...data,
    }));

    const module = await Test.createTestingModule({
      controllers: [AuthController, UsersController, ProductosController],
      providers: [
        AuthService,
        UsersService,
        ProductosService,
        JwtAuthGuard,
        RolesGuard,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: { get: () => secret } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();
    token = jwt.sign(
      {
        id: profile.id,
        email: profile.email,
        role: profile.role,
        name: profile.name,
      },
      secret,
    );
  });

  beforeEach(() => {
    prisma.producto.create.mockClear();
    prisma.producto.update.mockClear();
  });

  afterAll(async () => {
    await app.close();
  });

  it('devuelve el perfil sin el hash de contraseña', async () => {
    const response = await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body).toEqual({
      ...profile,
      createdAt: profile.createdAt.toISOString(),
    });
    expect(response.body).not.toHaveProperty('password');
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: profile.id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
      },
    });
  });

  it('rechaza propiedades adicionales y escrituras anidadas al crear o actualizar productos', async () => {
    const pedidos = {
      create: { cantidad: 1, estado: 'CONFIRMADO', userId: 1 },
    };
    await request(app.getHttpServer())
      .post('/productos')
      .set('Authorization', `Bearer ${token}`)
      .send({ nombre: 'Producto', precio: 10, stock: 5, pedidos })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/productos/10')
      .set('Authorization', `Bearer ${token}`)
      .send({ stock: 5, pedidos })
      .expect(400);
    expect(prisma.producto.create).not.toHaveBeenCalled();
    expect(prisma.producto.update).not.toHaveBeenCalled();
  });

  it('acepta los campos permitidos de creación y actualización de productos', async () => {
    await request(app.getHttpServer())
      .post('/productos')
      .set('Authorization', `Bearer ${token}`)
      .send({
        nombre: 'Producto',
        descripcion: 'Descripción',
        precio: 10,
        stock: 5,
      })
      .expect(201);
    await request(app.getHttpServer())
      .patch('/productos/10')
      .set('Authorization', `Bearer ${token}`)
      .send({ stock: 3 })
      .expect(200);
    expect(prisma.producto.create).toHaveBeenCalledOnce();
    expect(prisma.producto.update).toHaveBeenCalledOnce();
  });

  it('responde igual ante usuario inexistente o contraseña incorrecta', async () => {
    const existente = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: profile.email, password: 'dummy-password-not-a-user' })
      .expect(401);
    const inexistente = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: 'missing@example.test',
        password: 'dummy-password-not-a-user',
      })
      .expect(401);
    expect(inexistente.body).toEqual(existente.body);
  });

  it('conserva el inicio de sesión con credenciales correctas', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: profile.email, password: 'password-de-prueba' })
      .expect(200);
    expect(jwt.verify(response.body.token, secret)).toMatchObject({
      id: profile.id,
      role: profile.role,
    });
  });
});
