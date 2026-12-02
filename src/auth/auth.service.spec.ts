import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service.js';

const compare = vi.hoisted(() =>
  vi.fn<(password: string, hash: string) => Promise<boolean>>(),
);

vi.mock('bcryptjs', () => ({ compare }));

describe('AuthService.login', () => {
  const users = { findByEmail: vi.fn() };
  const config = { get: vi.fn() };
  const service = new AuthService(users as never, config as never);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('compara un hash ficticio cuando el usuario no existe, incluso si coincide', async () => {
    users.findByEmail.mockResolvedValue(null);
    compare.mockResolvedValue(true);

    await expect(
      service.login({ email: 'missing@example.test', password: 'password' }),
    ).rejects.toThrow(UnauthorizedException);
    expect(compare).toHaveBeenCalledOnce();
    expect(compare.mock.calls[0][0]).toBe('password');
    expect(compare.mock.calls[0][1]).toMatch(/^\$2a\$10\$/);
    expect(config.get).not.toHaveBeenCalled();
  });

  it('compara contra el hash real cuando el usuario existe', async () => {
    users.findByEmail.mockResolvedValue({ password: 'stored-hash' });
    compare.mockResolvedValue(false);

    await expect(
      service.login({ email: 'user@example.test', password: 'password' }),
    ).rejects.toThrow(UnauthorizedException);
    expect(compare).toHaveBeenCalledWith('password', 'stored-hash');
  });
});
