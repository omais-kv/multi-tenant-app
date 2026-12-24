import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { INACTIVE_ACCOUNT_MESSAGE, TenantAuthService } from './auth.service';
import { RefreshToken } from './entities';
import { User } from '../users/entities';
import { TenantJwtStrategy } from './strategies/tenant-jwt.strategy';
import { TenantAuthGuard } from './guards/tenant-auth.guard';

describe('Inactive tenant users cannot authenticate', () => {
  const mockJwtService = { sign: jest.fn(), verify: jest.fn() };
  const mockBillingService = {
    getTenantEntitlements: jest.fn().mockResolvedValue({ allowedModules: [], plan: null, status: 'active' }),
  };
  let service: TenantAuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new TenantAuthService(mockJwtService as any, mockBillingService as any);
  });

  function createReq(user: any) {
    const userRepo = { findOne: jest.fn().mockResolvedValue(user) };
    const refreshTokenRepo = {
      save: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        delete: jest.fn().mockReturnThis(),
        from: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue(undefined),
        getOne: jest.fn().mockResolvedValue({ expiresAt: new Date(Date.now() + 60_000) }),
      }),
    };
    return {
      tenantId: 'test',
      tenantConnection: {
        options: { database: 'tenant_test' },
        getRepository: jest.fn().mockImplementation((entity: any) => {
          if (entity === User) return userRepo;
          if (entity === RefreshToken) return refreshTokenRepo;
          return { findOne: jest.fn().mockResolvedValue(null), find: jest.fn().mockResolvedValue([]) };
        }),
      },
      _userRepo: userRepo,
      _refreshTokenRepo: refreshTokenRepo,
    } as any;
  }

  const inactiveUser = {
    id: 5,
    email: 'inactive@test.com',
    password: 'hashed',
    name: 'Inactive',
    isActive: false,
    role: { id: 1, name: 'Admin', permissions: [] },
  };

  it('login rejects an inactive user with 403 after verifying the password', async () => {
    const req = createReq(inactiveUser);
    const verify = jest.spyOn(argon2, 'verify').mockResolvedValue(true as never);

    await expect(
      service.login(req, { email: 'inactive@test.com', password: 'Secret123' }),
    ).rejects.toMatchObject({ status: 403, message: INACTIVE_ACCOUNT_MESSAGE });
    expect(verify).toHaveBeenCalled();
  });

  it('login still returns Invalid credentials for an inactive user with a wrong password', async () => {
    const req = createReq(inactiveUser);
    jest.spyOn(argon2, 'verify').mockResolvedValue(false as never);

    await expect(
      service.login(req, { email: 'inactive@test.com', password: 'wrong' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('refreshToken rejects an inactive user and clears their refresh tokens', async () => {
    const req = createReq(inactiveUser);
    mockJwtService.verify.mockReturnValue({ sub: 5, type: 'refresh' });

    await expect(
      service.refreshToken(req, { refresh_token: 'rt' } as any),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const qb = req._refreshTokenRepo.createQueryBuilder.mock.results.map((r: any) => r.value);
    expect(qb.some((b: any) => b.delete.mock.calls.length > 0)).toBe(true);
  });

  it('resyncSession rejects an inactive user', async () => {
    const req = createReq(inactiveUser);
    await expect(service.resyncSession(req, 5)).rejects.toBeInstanceOf(ForbiddenException);
  });

  describe('TenantJwtStrategy', () => {
    let strategy: TenantJwtStrategy;
    beforeEach(() => {
      strategy = new TenantJwtStrategy(
        { get: jest.fn().mockReturnValue('secret') } as any,
        service as any,
      );
    });

    it('rejects requests from an inactive tenant user', async () => {
      const req = createReq(inactiveUser);
      await expect(strategy.validate(req, { sub: 5, userType: 'tenant' })).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('allows active tenant users and non-tenant tokens', async () => {
      const req = createReq({ id: 6, isActive: true });
      await expect(strategy.validate(req, { sub: 6, userType: 'tenant' })).resolves.toMatchObject({
        sub: 6,
        userType: 'tenant',
      });
      const masterReq = createReq(inactiveUser);
      await expect(strategy.validate(masterReq, { sub: 5, userType: 'master' })).resolves.toEqual({
        sub: 5,
        userType: 'master',
      });
      expect(masterReq._userRepo.findOne).not.toHaveBeenCalled();
    });
  });

  describe('TenantAuthGuard', () => {
    it('propagates strategy errors and keeps missing-token requests anonymous', () => {
      const guard = new TenantAuthGuard();
      const forbidden = new ForbiddenException(INACTIVE_ACCOUNT_MESSAGE);
      expect(() => guard.handleRequest(forbidden, null, null, {} as any)).toThrow(ForbiddenException);
      expect(guard.handleRequest(null, null, null, {} as any)).toBeNull();
      expect(guard.handleRequest(null, { sub: 1 }, null, {} as any)).toEqual({ sub: 1 });
    });
  });
});