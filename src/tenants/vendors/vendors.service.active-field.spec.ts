import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DynamicModule, Form, FormVersion } from '../form-builder/entities';
import { EntityDynamicData } from '../form-builder/entities/entity-dynamic-data.entity';
import { DynamicFieldsService } from '../form-builder/services';
import { Vendor } from './entities';
import { VendorsService } from './vendors.service';

describe('VendorsService Active (is_active) field', () => {
  let service: VendorsService;
  const dynamicFieldsService = new DynamicFieldsService();
  const dataSourceMock = {
    getRepository: jest.fn().mockReturnValue({ target: Vendor }),
  } as unknown as DataSource;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new VendorsService(dataSourceMock, dynamicFieldsService);
  });

  function buildReq(repos: Map<any, any>) {
    return {
      tenantId: 'kingdomvision',
      user: { id: 99 },
      tenantConnection: {
        options: { database: 'tenant_kingdomvision' },
        getRepository: jest.fn().mockImplementation((entity: any) => {
          const repo = repos.get(entity);
          if (!repo) throw new Error(`Unexpected repository request: ${entity?.name || String(entity)}`);
          return repo;
        }),
      },
    } as any;
  }

  // Legacy tenant: autosaveSchema has NO is_active field yet.
  function buildRepos(vendorRepo: any) {
    const moduleRepo = { findOne: jest.fn().mockResolvedValue({ id: 11, slug: 'vendors' }) };
    const formRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 21,
        moduleId: 11,
        autosaveSchema: {
          fields: [
            {
              id: 'fld_vendor_name',
              fieldKey: 'vendor_name',
              name: 'vendor_name',
              isSystemField: true,
              systemMappingKey: 'vendor_name',
              isRequired: true,
            },
          ],
        },
      }),
      save: jest.fn().mockImplementation((form) => Promise.resolve(form)),
    };
    const versionRepo = { findOne: jest.fn().mockResolvedValue({ id: 31, isActive: true }) };
    const dynamicRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((p) => ({ ...p })),
      save: jest.fn().mockImplementation(async (p) => p),
      delete: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };
    return buildReq(
      new Map<any, any>([
        [Vendor, vendorRepo],
        [DynamicModule, moduleRepo],
        [Form, formRepo],
        [FormVersion, versionRepo],
        [EntityDynamicData, dynamicRepo],
      ]),
    );
  }

  const echoSave = jest.fn().mockImplementation(async (p) => ({
    id: 1,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...p,
  }));

  function vendorRepoMock(existing?: any) {
    return {
      create: jest.fn().mockImplementation((p) => ({ ...p })),
      save: echoSave,
      findOne: jest.fn().mockResolvedValue(existing ?? null),
    };
  }

  it('create defaults is_active to true and returns it keyed by the Active field id (legacy schema backfilled)', async () => {
    const vendorRepo = vendorRepoMock();
    const result = await service.create(buildRepos(vendorRepo), { vendor_name: 'Fresh Foods Co' });

    expect(vendorRepo.save).toHaveBeenCalledWith(expect.objectContaining({ vendorName: 'Fresh Foods Co', isActive: true }));
    expect(result.data.fld_is_active_vendors).toBe(true);
  });

  it('create stores is_active=false when provided', async () => {
    const vendorRepo = vendorRepoMock();
    const result = await service.create(buildRepos(vendorRepo), { vendor_name: 'Old Vendor', is_active: false });

    expect(vendorRepo.save).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
    expect(result.data.fld_is_active_vendors).toBe(false);
  });

  it('create accepts the fld_* keyed Active toggle from the form builder', async () => {
    const vendorRepo = vendorRepoMock();
    const result = await service.create(buildRepos(vendorRepo), {
      fld_vendor_name: 'Keyed Vendor',
      fld_is_active_vendors: false,
    });

    expect(vendorRepo.save).toHaveBeenCalledWith(expect.objectContaining({ vendorName: 'Keyed Vendor', isActive: false }));
    expect(result.data.fld_is_active_vendors).toBe(false);
  });

  it('create rejects a non-boolean is_active with 400', async () => {
    const vendorRepo = vendorRepoMock();
    await expect(
      service.create(buildRepos(vendorRepo), { vendor_name: 'X', is_active: 'maybe' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(vendorRepo.save).not.toHaveBeenCalled();
  });

  it('update toggles is_active and leaves it untouched when omitted', async () => {
    const existing = { id: 1, vendorName: 'Fresh Foods Co', isActive: true };
    const vendorRepo = vendorRepoMock(existing);
    const req = buildRepos(vendorRepo);

    const off = await service.update(req, 1, { is_active: false });
    expect(off.data.fld_is_active_vendors).toBe(false);

    const untouched = await service.update(req, 1, { vendor_name: 'Renamed' });
    expect(untouched.data.fld_is_active_vendors).toBe(false);
    expect(vendorRepo.save).toHaveBeenLastCalledWith(expect.objectContaining({ vendorName: 'Renamed', isActive: false }));
  });

  it('search filters by is_active', async () => {
    const qb: any = {
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    const vendorRepo: any = { ...vendorRepoMock(), createQueryBuilder: jest.fn().mockReturnValue(qb) };
    const req = buildRepos(vendorRepo);

    await service.search(req, 15, { is_active: 'false' });
    expect(qb.andWhere).toHaveBeenCalledWith('vendor.isActive = :isActive', { isActive: false });

    await expect(service.search(req, 15, { is_active: 'nope' })).rejects.toBeInstanceOf(BadRequestException);
  });
});