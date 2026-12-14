import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MailService } from '../../mail/mail.service';
import { DynamicModule, Form, FormVersion } from '../form-builder/entities';
import { EntityDynamicData } from '../form-builder/entities/entity-dynamic-data.entity';
import { DynamicFieldsService } from '../form-builder/services';
import { JobPosition } from '../job-positions/entities';
import { Role } from '../role/entities';
import { User } from './entities';
import { UsersService } from './users.service';

describe('UsersService Active (is_active) field', () => {
  let service: UsersService;
  const dynamicFieldsService = new DynamicFieldsService();
  const dataSourceMock = {
    getRepository: jest.fn().mockReturnValue({ target: User }),
  } as unknown as DataSource;
  const mailServiceMock = { sendTemplateMail: jest.fn().mockResolvedValue({ status: 'queued' }) } as unknown as MailService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new UsersService(
      dataSourceMock,
      mailServiceMock,
      dynamicFieldsService,
      { syncUsers: jest.fn().mockResolvedValue(undefined) } as any,
      { findOneFlexible: jest.fn().mockResolvedValue({ id: 1, timezone: 'Asia/Karachi' }) } as any,
      { update: jest.fn().mockResolvedValue({ affected: 1 }) } as any,
    );
  });

  // Legacy tenant: autosaveSchema has NO is_active field yet.
  function buildReq(userRepo: any) {
    const repos = new Map<any, any>([
      [User, userRepo],
      [Role, { findOne: jest.fn().mockResolvedValue({ id: 1, name: 'Admin' }) }],
      [DynamicModule, { findOne: jest.fn().mockResolvedValue({ id: 10, slug: 'users' }) }],
      [
        Form,
        {
          findOne: jest.fn().mockResolvedValue({
            id: 20,
            moduleId: 10,
            autosaveSchema: {
              fields: [
                { id: 'fld_test_name', fieldKey: 'name', isSystemField: true, systemMappingKey: 'name', isRequired: true },
                { id: 'fld_test_email', fieldKey: 'email', isSystemField: true, systemMappingKey: 'email', isRequired: true },
                { id: 'fld_test_password', fieldKey: 'password', isSystemField: true, systemMappingKey: 'password', isRequired: true },
                { id: 'fld_test_role_id', fieldKey: 'role_id', isSystemField: true, systemMappingKey: 'role_id', isRequired: true },
              ],
            },
          }),
          save: jest.fn().mockImplementation((form) => Promise.resolve(form)),
        },
      ],
      [FormVersion, { findOne: jest.fn().mockResolvedValue({ id: 30, isActive: true }) }],
      [
        EntityDynamicData,
        {
          findOne: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockImplementation((p) => ({ ...p })),
          save: jest.fn().mockImplementation(async (p) => p),
          delete: jest.fn(),
          find: jest.fn().mockResolvedValue([]),
        },
      ],
    ]);
    return {
      tenantId: 'kingdomvision',
      user: { id: 99 },
      tenantConnection: {
        options: { database: 'tenant_kingdomvision' },
        getRepository: jest.fn().mockImplementation((entity: any) => {
          const repo = repos.get(entity);
          if (repo) return repo;
          if (entity === JobPosition) return { findOne: jest.fn().mockResolvedValue(null) };
          throw new Error(`Unexpected repository request: ${entity?.name || String(entity)}`);
        }),
      },
    } as any;
  }

  function userRepoMock() {
    const store: { current: any } = { current: null };
    return {
      store,
      create: jest.fn().mockImplementation((p) => ({ ...p })),
      save: jest.fn().mockImplementation(async (p) => {
        store.current = {
          id: 101,
          role: { id: 1, name: 'Admin' },
          isSystem: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...p,
        };
        return store.current;
      }),
      // 1st call: duplicate-email lookup (null); later calls: re-read of the saved user.
      findOne: jest.fn().mockImplementation(async (opts: any) => {
        if (opts?.where?.email) return null;
        return store.current;
      }),
    };
  }

  const basePayload = {
    name: 'John Doe',
    email: 'john@kingdomvision.com',
    password: 'Secret123!',
    password_confirm: 'Secret123!',
    role_id: 1,
    // Required Users Department seed field (backfilled for legacy schemas).
    department: 'Operations',
  };

  it('create defaults is_active to true and returns it keyed by the Active field id (legacy schema backfilled)', async () => {
    const userRepo = userRepoMock();
    const result = await service.create(buildReq(userRepo), { ...basePayload });

    expect(userRepo.save).toHaveBeenCalledWith(expect.objectContaining({ isActive: true }));
    expect(result.data.fld_is_active_users).toBe(true);
  });

  it('create stores is_active=false when provided', async () => {
    const userRepo = userRepoMock();
    const result = await service.create(buildReq(userRepo), { ...basePayload, is_active: false });

    expect(userRepo.save).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
    expect(result.data.fld_is_active_users).toBe(false);
  });

  it('create rejects a non-boolean is_active with 400', async () => {
    const userRepo = userRepoMock();
    await expect(service.create(buildReq(userRepo), { ...basePayload, is_active: 'maybe' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(userRepo.save).not.toHaveBeenCalled();
  });

  it('update toggles is_active and leaves it untouched when omitted', async () => {
    const userRepo = userRepoMock();
    const existing = {
      id: 101,
      name: 'John Doe',
      email: 'john@kingdomvision.com',
      password: 'hash',
      role: { id: 1, name: 'Admin' },
      isSystem: false,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    userRepo.findOne.mockImplementation(async () => existing);
    userRepo.save.mockImplementation(async (u: any) => u);
    const req = buildReq(userRepo);

    const off = await service.update(req, 101, { is_active: false, department: 'Operations' });
    expect(existing.isActive).toBe(false);
    expect(off.data.fld_is_active_users).toBe(false);

    const untouched = await service.update(req, 101, { name: 'Johnny', department: 'Operations' });
    expect(existing.isActive).toBe(false);
    expect(untouched.data.fld_is_active_users).toBe(false);
  });

  it('search filters by is_active', async () => {
    const qb: any = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    const userRepo: any = { ...userRepoMock(), createQueryBuilder: jest.fn().mockReturnValue(qb) };
    const req = buildReq(userRepo);

    await service.search(req, 15, { dynamicFilters: { is_active: 'false' } });
    expect(qb.andWhere).toHaveBeenCalledWith('user.isActive = :sysIsActive', { sysIsActive: false });

    await expect(service.search(req, 15, { dynamicFilters: { is_active: 'nope' } })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('prevents a user from deactivating their own account', async () => {
    const userRepo = userRepoMock();
    const existing = {
      id: 101,
      name: 'John Doe',
      email: 'john@kingdomvision.com',
      password: 'hash',
      role: { id: 1, name: 'Admin' },
      isSystem: false,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    userRepo.findOne.mockImplementation(async () => existing);
    userRepo.save.mockImplementation(async (u: any) => u);
    const req = buildReq(userRepo);

    req.user = { id: 101 };
    await expect(
      service.update(req, 101, { is_active: false, department: 'Operations' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(userRepo.save).not.toHaveBeenCalled();

    // Another admin can deactivate them.
    req.user = { id: 99 };
    await service.update(req, 101, { is_active: false, department: 'Operations' });
    expect(userRepo.save).toHaveBeenCalled();
  });
});