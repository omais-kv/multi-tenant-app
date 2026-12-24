import { ForbiddenException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { INACTIVE_ACCOUNT_MESSAGE, TenantAuthService } from './auth.service';
import { TenantJwtStrategy } from './strategies/tenant-jwt.strategy';
import { TenantPermissionsGuard } from '../../common/guards/tenant-permissions.guard';
import {
  EmailVerificationToken,
  PasswordResetToken,
  RefreshToken,
} from './entities';
import { User } from '../users/entities';
import { JobPosition } from '../job-positions/entities';
import { Permission } from '../permission/entities';
import { DynamicModule, EntityDynamicData } from '../form-builder/entities';

/**
 * Job position permissions decide what an Employee with a position can do, and edits apply on the
 * next request through TenantJwtStrategy (live permissions replace the ones baked into the token).
 */
describe('Job position permissions for Employee users', () => {
  const mockJwtService = { sign: jest.fn(), verify: jest.fn() };
  const mockBillingService = {
    getTenantEntitlements: jest.fn().mockResolvedValue({ allowedModules: [], plan: null, status: 'active' }),
  };

  const perm = (id: number, name: string) => ({ id, name });
  const ROLE_MODULE_DEFAULTS = [
    perm(101, 'create-role'),
    perm(102, 'edit-role'),
    perm(103, 'view-role'),
    perm(104, 'delete-role'),
    perm(105, 'create-permission'),
    perm(106, 'edit-permission'),
    perm(107, 'view-permission'),
    perm(108, 'delete-permission'),
  ];
  const ROLE_MODULE_NAMES = ROLE_MODULE_DEFAULTS.map((p) => p.name);

  // Employee role holds the full default set (as after the Dec 21 change).
  const employeeDefaults = () => [
    perm(1, 'create-user'),
    perm(2, 'view-user'),
    perm(3, 'edit-user'),
    perm(4, 'view-job-position'),
    perm(5, 'view-location'),
    perm(6, 'view-item'),
    perm(7, 'edit-item'),
    perm(8, 'view-dc-template'),
    perm(9, 'view-dc-assignment'),
    perm(10, 'complete-dc-assignment'),
    ...ROLE_MODULE_DEFAULTS,
  ];

  let service: TenantAuthService;
  let strategy: TenantJwtStrategy;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new TenantAuthService(mockJwtService as any, mockBillingService as any);
    strategy = new TenantJwtStrategy({ get: jest.fn().mockReturnValue('secret') } as any, service);
    jest.spyOn(argon2, 'verify').mockResolvedValue(true as never);
    jest.spyOn<any, any>(service as any, 'isEmailVerified').mockResolvedValue(true);
  });

  /** Mutable tenant state so the "database" can change between requests. */
  function createTenant(user: any, positions: Record<number, any> = {}) {
    const state = { user, positions };
    const userRepo = {
      findOne: jest.fn().mockImplementation(async () => state.user),
      save: jest.fn().mockImplementation(async (e: any) => e),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const jobPositionRepo = {
      findOne: jest.fn().mockImplementation(async ({ where }: any) => state.positions[where?.id] ?? null),
    };
    const permissionRepo = {
      find: jest.fn().mockImplementation(async ({ where }: any) => {
        const names = Array.isArray(where) ? where.map((w: any) => w.name) : [where?.name];
        return ROLE_MODULE_DEFAULTS.filter((p) => names.includes(p.name));
      }),
    };
    const refreshTokenRepo = {
      save: jest.fn().mockImplementation(async (e: any) => e),
      createQueryBuilder: jest.fn().mockReturnValue({
        delete: jest.fn().mockReturnThis(),
        from: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue(undefined),
        getOne: jest.fn().mockResolvedValue(null),
      }),
    };
    const req = {
      tenantId: 'test',
      tenant: { timezone: 'Asia/Karachi' },
      tenantConnection: {
        options: { database: 'tenant_test' },
        getRepository: jest.fn().mockImplementation((entity: any) => {
          if (entity === User) return userRepo;
          if (entity === JobPosition) return jobPositionRepo;
          if (entity === Permission) return permissionRepo;
          if (entity === RefreshToken) return refreshTokenRepo;
          if (entity === DynamicModule) return { findOne: jest.fn().mockResolvedValue(null) };
          if (entity === EntityDynamicData) return { findOne: jest.fn().mockResolvedValue(null) };
          if (entity === PasswordResetToken || entity === EmailVerificationToken) return {};
          throw new Error(`Unexpected repository request: ${entity?.name}`);
        }),
      },
    } as any;
    return { state, req, userRepo };
  }

  function employee(jobPosition: any, overrides: Record<string, any> = {}) {
    return {
      id: 20,
      email: 'cook@test.com',
      password: 'hashed',
      name: 'Cook',
      isActive: true,
      role: { id: 2, name: 'Employee', permissions: employeeDefaults() },
      jobPosition,
      ...overrides,
    };
  }

  async function loginPermissions(req: any): Promise<string[]> {
    mockJwtService.sign.mockReturnValue('jwt');
    await service.login(req, { email: 'cook@test.com', password: 'Secret123' });
    const calls = mockJwtService.sign.mock.calls;
    return calls[calls.length - 1][0].permissions as string[];
  }

  /** Permissions the guards see on the next request, using an old token payload. */
  async function nextRequestPermissions(req: any, tokenPermissions: string[]): Promise<string[]> {
    const user = await strategy.validate(req, {
      sub: 20,
      userType: 'tenant',
      permissions: tokenPermissions,
    });
    req.user = user;
    return user.permissions;
  }

  function guardAllows(req: any, permission: string): boolean {
    const guard = new TenantPermissionsGuard({
      getAllAndOverride: jest.fn().mockReturnValue([permission]),
    } as any);
    const context = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => req }),
    } as any;
    try {
      return guard.canActivate(context);
    } catch {
      return false;
    }
  }

  const sorted = (values: string[]) => [...values].sort();

  it('Employee without a job position keeps the full Employee defaults', async () => {
    const { req } = createTenant(employee(null));
    const permissions = await loginPermissions(req);
    expect(sorted(permissions)).toEqual(sorted(employeeDefaults().map((p) => p.name)));
  });

  it('Employee with a narrower job position gets only the position permissions plus Roles-module permissions', async () => {
    const position = { id: 9, name: 'Line Cook', permissions: [perm(9, 'view-dc-assignment'), perm(10, 'complete-dc-assignment')] };
    const { req } = createTenant(employee(position), { 9: position });

    const permissions = await loginPermissions(req);

    expect(sorted(permissions)).toEqual(sorted(['view-dc-assignment', 'complete-dc-assignment', ...ROLE_MODULE_NAMES]));
    expect(permissions).not.toContain('edit-item');
    expect(permissions).not.toContain('view-user');
  });

  it('Employee on a job position with no permissions gets only the Roles-module permissions', async () => {
    const position = { id: 9, name: 'Empty', permissions: [] };
    const { req } = createTenant(employee(position), { 9: position });

    const permissions = await loginPermissions(req);

    expect(sorted(permissions)).toEqual(sorted(ROLE_MODULE_NAMES));
  });

  it('removing then adding a permission on the position is seen on the next request with the same old token', async () => {
    const position = {
      id: 9,
      name: 'Line Cook',
      permissions: [perm(6, 'view-item'), perm(9, 'view-dc-assignment')],
    };
    const { state, req } = createTenant(employee(position), { 9: position });
    const oldTokenPermissions = await loginPermissions(req);
    expect(oldTokenPermissions).toContain('view-item');

    // Admin unticks Item > View on the position.
    state.positions[9] = { ...position, permissions: [perm(9, 'view-dc-assignment')] };
    state.user = employee(state.positions[9]);
    let live = await nextRequestPermissions(req, oldTokenPermissions);
    expect(live).not.toContain('view-item');
    expect(live).toContain('view-dc-assignment');
    expect(guardAllows(req, 'view-item')).toBe(false);
    expect(guardAllows(req, 'view-dc-assignment')).toBe(true);

    // Admin ticks Item > View again.
    state.positions[9] = { ...position, permissions: [perm(6, 'view-item'), perm(9, 'view-dc-assignment')] };
    state.user = employee(state.positions[9]);
    live = await nextRequestPermissions(req, oldTokenPermissions);
    expect(live).toContain('view-item');
    expect(guardAllows(req, 'view-item')).toBe(true);
  });

  it('moving an Employee to another job position applies the new position on the next request', async () => {
    const kitchen = { id: 9, name: 'Kitchen', permissions: [perm(6, 'view-item')] };
    const front = { id: 10, name: 'Front of House', permissions: [perm(5, 'view-location')] };
    const { state, req } = createTenant(employee(kitchen), { 9: kitchen, 10: front });
    const oldTokenPermissions = await loginPermissions(req);
    expect(oldTokenPermissions).toContain('view-item');

    state.user = employee(front);
    const live = await nextRequestPermissions(req, oldTokenPermissions);

    expect(live).toContain('view-location');
    expect(live).not.toContain('view-item');
  });

  it('removing the job position returns the Employee to the Employee defaults on the next request', async () => {
    const kitchen = { id: 9, name: 'Kitchen', permissions: [perm(6, 'view-item')] };
    const { state, req } = createTenant(employee(kitchen), { 9: kitchen });
    const oldTokenPermissions = await loginPermissions(req);

    state.user = employee(null);
    const live = await nextRequestPermissions(req, oldTokenPermissions);

    expect(sorted(live)).toEqual(sorted(employeeDefaults().map((p) => p.name)));
  });

  it('Admin with a limited job position is unchanged (position permissions plus Roles-module permissions)', async () => {
    const position = { id: 9, name: 'Limited', permissions: [perm(6, 'view-item')] };
    const admin = employee(position, {
      role: { id: 1, name: 'Admin', permissions: [perm(1, 'create-user'), perm(3, 'edit-user')] },
    });
    const { req } = createTenant(admin, { 9: position });

    const login = await loginPermissions(req);
    const live = await nextRequestPermissions(req, login);

    expect(sorted(login)).toEqual(sorted(['view-item', ...ROLE_MODULE_NAMES]));
    expect(sorted(live)).toEqual(sorted(login));
  });

  it('custom role with a job position is unchanged (position permissions plus its own Roles-module permissions)', async () => {
    const position = { id: 9, name: 'Supervisor', permissions: [perm(6, 'view-item')] };
    const custom = employee(position, {
      role: { id: 5, name: 'Supervisor', permissions: [perm(1, 'create-user'), perm(103, 'view-role')] },
    });
    const { req } = createTenant(custom, { 9: position });

    const login = await loginPermissions(req);
    const live = await nextRequestPermissions(req, login);

    expect(sorted(login)).toEqual(sorted(['view-item', 'view-role']));
    expect(sorted(live)).toEqual(sorted(login));
  });

  it('custom role without a job position keeps its role permissions', async () => {
    const custom = employee(null, {
      role: { id: 5, name: 'Supervisor', permissions: [perm(1, 'create-user'), perm(103, 'view-role')] },
    });
    const { req } = createTenant(custom);

    expect(sorted(await loginPermissions(req))).toEqual(sorted(['create-user', 'view-role']));
  });

  it('inactive user is still blocked on the next request', async () => {
    const position = { id: 9, name: 'Kitchen', permissions: [perm(6, 'view-item')] };
    const { req } = createTenant(employee(position, { isActive: false }), { 9: position });

    await expect(
      strategy.validate(req, { sub: 20, userType: 'tenant', permissions: ['view-item'] }),
    ).rejects.toMatchObject({ status: 403, message: INACTIVE_ACCOUNT_MESSAGE });
    await expect(
      strategy.validate(req, { sub: 20, userType: 'tenant', permissions: ['view-item'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('fails closed: a lookup error or a deleted user gives no permissions instead of the token permissions', async () => {
    const { req, userRepo } = createTenant(employee(null));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const logger = jest.spyOn((strategy as any).logger, 'error').mockImplementation(() => undefined);

    userRepo.findOne.mockRejectedValueOnce(new Error('db down'));
    const errored = await strategy.validate(req, { sub: 20, userType: 'tenant', permissions: ['delete-user'] });
    expect(errored.permissions).toEqual([]);
    expect(logger).toHaveBeenCalled();

    userRepo.findOne.mockResolvedValueOnce(null);
    const deleted = await strategy.validate(req, { sub: 20, userType: 'tenant', permissions: ['delete-user'] });
    expect(deleted.permissions).toEqual([]);
  });

  it('leaves non-tenant tokens and requests without a tenant connection untouched', async () => {
    const { req } = createTenant(employee(null));
    const master = { sub: 1, userType: 'master', permissions: ['manage-tenants'] };
    await expect(strategy.validate(req, master)).resolves.toBe(master);

    const noTenantReq = { tenantId: null } as any;
    const payload = { sub: 20, userType: 'tenant', permissions: ['view-item'] };
    await expect(strategy.validate(noTenantReq, payload)).resolves.toBe(payload);
  });
});