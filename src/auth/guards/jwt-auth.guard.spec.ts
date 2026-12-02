
import { ConfigService } from '@nestjs/config';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { JwtAuthGuard } from './jwt-auth.guard.js';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;

  const secret = 'test-secret-for-jwt-guard';

  beforeEach(() => {
    const configService = {
      get: vi.fn().mockReturnValue(secret),
    } as unknown as ConfigService;

    guard = new JwtAuthGuard(configService);
  });

  function createContext(token?: string) {
    const request = {
      headers: {
        authorization: token ? `Bearer ${token}` : undefined,
      },
      user: undefined,
    };

    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;

    return { context, request };
  }

  it('should allow a valid token', () => {
    const token = jwt.sign(
      { id: 1, email: 'test@example.com', role: 'USER' },
      secret,
      { expiresIn: '1h' },
    );

    const { context, request } = createContext(token);

    expect(guard.canActivate(context)).toBe(true);
    expect(request.user).toBeDefined();
  });

  it('should reject a manipulated token', () => {
    const token = jwt.sign({ id: 1, role: 'USER' }, secret);

    const manipulatedToken = `${token.split('.')[0]}.${token.split('.')[1]}.invalid-signature`;

    const { context } = createContext(manipulatedToken);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should reject an expired token', () => {
    const token = jwt.sign(
      { id: 1, role: 'USER' },
      secret,
      { expiresIn: -1 },
    );

    const { context } = createContext(token);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should reject a token signed with a different secret', () => {
    const token = jwt.sign(
      { id: 1, role: 'USER' },
      'different-secret',
    );

    const { context } = createContext(token);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should reject a request without a token', () => {
    const { context } = createContext();

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should reject authentication if JWT_SECRET is missing', () => {
    const configService = {
      get: vi.fn().mockReturnValue(undefined),
    } as unknown as ConfigService;

    const guardWithoutSecret = new JwtAuthGuard(configService);

    const token = jwt.sign({ id: 1, role: 'USER' }, secret);
    const { context } = createContext(token);

    expect(() => guardWithoutSecret.canActivate(context)).toThrow(
      UnauthorizedException,
    );
  });
});

