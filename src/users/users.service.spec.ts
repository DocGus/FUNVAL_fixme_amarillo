
import { ConflictException } from '@nestjs/common';
import { UsersService } from './users.service.js';

describe('UsersService', () => {
  let service: UsersService;
  let prismaMock: any;

  beforeEach(() => {
    prismaMock = {
      user: {
        findUnique: vi.fn(),
        create: vi.fn(),
      },
    };

    service = new UsersService(prismaMock);
  });

  it('should always create a user with USER role, even if ADMIN is requested', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    prismaMock.user.create.mockImplementation(({ data }: any) =>
      Promise.resolve({
        id: 1,
        ...data,
        createdAt: new Date(),
      }),
    );

    const maliciousDto = {
      name: 'Test User',
      email: 'test@example.com',
      password: 'password123',
      role: 'ADMIN',
    } as any;

    const result = await service.create(maliciousDto);

    expect(prismaMock.user.create).toHaveBeenCalled();

    const createCall = prismaMock.user.create.mock.calls[0][0];

    expect(createCall.data.role).toBe('USER');
    expect(result).not.toHaveProperty('password');
  });

  it('should reject an email that is already registered', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 1,
      name: 'Existing User',
      email: 'test@example.com',
    });

    const dto = {
      name: 'New User',
      email: 'test@example.com',
      password: 'password123',
    };

    await expect(service.create(dto as any)).rejects.toThrow(
      ConflictException,
    );

    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });
});
