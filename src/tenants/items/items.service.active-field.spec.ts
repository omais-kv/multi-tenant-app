import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DynamicModule, Form, FormVersion } from '../form-builder/entities';
import { EntityDynamicData } from '../form-builder/entities/entity-dynamic-data.entity';
import { DynamicFieldsService } from '../form-builder/services';
import { Category } from '../categories/entities';
import { Item } from './entities';
import { ItemsService } from './items.service';

describe('ItemsService Active (is_active) field', () => {
  let service: ItemsService;
  const dynamicFieldsService = new DynamicFieldsService();
  const dataSourceMock = {
    getRepository: jest.fn().mockReturnValue({ target: Item }),
  } as unknown as DataSource;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ItemsService(dataSourceMock, dynamicFieldsService);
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
  function buildRepos(itemRepo: any) {
    const moduleRepo = { findOne: jest.fn().mockResolvedValue({ id: 10, slug: 'items' }) };
    const formRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 20,
        moduleId: 10,
        autosaveSchema: {
          fields: [
            {
              id: 'fld_item_name',
              fieldKey: 'item_name',
              name: 'item_name',
              isSystemField: true,
              systemMappingKey: 'item_name',
              isRequired: true,
            },
          ],
        },
      }),
      save: jest.fn().mockImplementation((form) => Promise.resolve(form)),
    };
    const versionRepo = { findOne: jest.fn().mockResolvedValue({ id: 30, isActive: true }) };
    const categoryRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 1, name: 'Pantry', isActive: true }),
    };
    const dynamicRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((p) => ({ ...p })),
      save: jest.fn().mockImplementation(async (p) => p),
      delete: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };
    return buildReq(
      new Map<any, any>([
        [Item, itemRepo],
        [Category, categoryRepo],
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

  function itemRepoMock(existing?: any) {
    return {
      create: jest.fn().mockImplementation((p) => ({ ...p })),
      save: echoSave,
      findOne: jest.fn().mockResolvedValue(existing ?? null),
    };
  }

  it('create defaults is_active to true and returns it keyed by the Active field id (legacy schema backfilled)', async () => {
    const itemRepo = itemRepoMock();
    const result = await service.create(buildRepos(itemRepo), { item_name: 'Widget', category_id: 1 });

    expect(itemRepo.save).toHaveBeenCalledWith(expect.objectContaining({ itemName: 'Widget', isActive: true }));
    expect(result.data.fld_is_active_items).toBe(true);
  });

  it('create stores is_active=false when provided', async () => {
    const itemRepo = itemRepoMock();
    const result = await service.create(buildRepos(itemRepo), {
      item_name: 'Old Widget',
      category_id: 1,
      is_active: false,
    });

    expect(itemRepo.save).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
    expect(result.data.fld_is_active_items).toBe(false);
  });

  it('create accepts the fld_* keyed Active toggle from the form builder', async () => {
    const itemRepo = itemRepoMock();
    const result = await service.create(buildRepos(itemRepo), {
      fld_item_name: 'Keyed Item',
      fld_category_items: 1,
      fld_is_active_items: false,
    });

    expect(itemRepo.save).toHaveBeenCalledWith(expect.objectContaining({ itemName: 'Keyed Item', isActive: false }));
    expect(result.data.fld_is_active_items).toBe(false);
  });

  it('create rejects a non-boolean is_active with 400', async () => {
    const itemRepo = itemRepoMock();
    await expect(
      service.create(buildRepos(itemRepo), { item_name: 'X', category_id: 1, is_active: 'maybe' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(itemRepo.save).not.toHaveBeenCalled();
  });

  it('update toggles is_active and leaves it untouched when omitted', async () => {
    const existing = { id: 1, itemName: 'Widget', isActive: true };
    const itemRepo = itemRepoMock(existing);
    const req = buildRepos(itemRepo);

    const off = await service.update(req, 1, { is_active: false });
    expect(off.data.fld_is_active_items).toBe(false);

    const untouched = await service.update(req, 1, { item_name: 'Renamed' });
    expect(untouched.data.fld_is_active_items).toBe(false);
    expect(itemRepo.save).toHaveBeenLastCalledWith(expect.objectContaining({ itemName: 'Renamed', isActive: false }));
  });

  it('search filters by is_active', async () => {
    const qb: any = {
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    const itemRepo: any = { ...itemRepoMock(), createQueryBuilder: jest.fn().mockReturnValue(qb) };
    const req = buildRepos(itemRepo);

    await service.search(req, 15, { is_active: 'false' });
    expect(qb.andWhere).toHaveBeenCalledWith('item.isActive = :isActive', { isActive: false });

    await expect(service.search(req, 15, { is_active: 'nope' })).rejects.toBeInstanceOf(BadRequestException);
  });
});