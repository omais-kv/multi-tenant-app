import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Category } from '../categories/entities';
import { Item } from './entities';
import { ItemsService } from './items.service';

describe('ItemsService category link', () => {
  let service: ItemsService;

  const dynamicFields = {
    getSchemaContext: jest.fn().mockResolvedValue({
      moduleId: 1,
      activeVersionId: 1,
      systemFieldKeys: new Set(['item_name', 'category_id', 'is_active']),
      requiredFieldKeys: new Set(['item_name']),
      fieldLabels: new Map([['item_name', 'Item Name']]),
      aliasToCanonicalMap: new Map([
        ['categoryId', 'category_id'],
        ['category', 'category_id'],
      ]),
      fieldIdByCanonicalKey: new Map([['reporting_group', 'fld_rg']]),
    }),
    resolvePayloadAliases: jest.fn((body) => body),
    resolvePayloadCanonicalKey: jest.fn((_ctx, _map, key) => key),
    resolveCanonicalKey: jest.fn((_ctx, key) => {
      if (key === 'categoryId' || key === 'category') return 'category_id';
      return key;
    }),
    findDynamicMatchedIds: jest.fn().mockResolvedValue(null),
    loadDynamicRows: jest.fn().mockResolvedValue(new Map()),
    splitPayload: jest.fn((payload, systemKeys) => {
      const staticPayload: Record<string, any> = {};
      const dynamicPayload: Record<string, any> = {};
      for (const [key, value] of Object.entries(payload || {})) {
        if (systemKeys.has(key)) staticPayload[key] = value;
        else dynamicPayload[key] = value;
      }
      return { staticPayload, dynamicPayload };
    }),
    promoteDynamicSystemFields: jest.fn((staticPayload, dynamicPayload) => ({
      staticPayload,
      dynamicPayload,
    })),
    parseBooleanFlag: jest.fn((value) => {
      if (value === true || value === 'true') return true;
      if (value === false || value === 'false') return false;
      return undefined;
    }),
    hasPresentValue: jest.fn((value) => value !== undefined && value !== null && String(value).trim() !== ''),
    upsertDynamicRow: jest.fn().mockResolvedValue(undefined),
    loadDynamicRow: jest.fn().mockResolvedValue({}),
    buildResponse: jest.fn((_ctx, _static, _dynamic, extras) => ({
      ..._static,
      ...extras,
    })),
    resolveFieldIdForDataKey: jest.fn(),
  };

  const dataSourceMock = {
    getRepository: jest.fn().mockReturnValue({ target: Item }),
  } as unknown as DataSource;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ItemsService(dataSourceMock, dynamicFields as any);
  });

  function buildReq(itemRepo: any, categories: any[]) {
    const categoryRepo = {
      findOne: jest.fn().mockImplementation(async ({ where }: any) => categories.find((c) => c.id === where.id) ?? null),
    };
    return {
      tenantConnection: {
        options: { database: 'tenant_brian' },
        getRepository: jest.fn().mockImplementation((entity: any) => {
          if (entity === Item || entity?.name === 'Item') return itemRepo;
          if (entity === Category || entity?.name === 'Category') return categoryRepo;
          throw new Error(`Unexpected repo ${entity?.name}`);
        }),
      },
      user: { id: 1 },
    } as any;
  }

  const pantry = { id: 1, name: 'Pantry', isActive: true };
  const closed = { id: 2, name: 'Closed', isActive: false };

  describe('create', () => {
    it('saves categoryId and returns the category summary', async () => {
      const itemRepo = {
        create: jest.fn().mockImplementation((data) => ({ ...data })),
        save: jest.fn().mockImplementation(async (entity) => ({ id: 10, ...entity })),
        findOne: jest.fn().mockResolvedValue({
          id: 10,
          itemName: 'Flour',
          categoryId: 1,
          category: pantry,
          isActive: true,
          reportingCategories: [],
        }),
      };
      const result = await service.create(buildReq(itemRepo, [pantry]), {
        item_name: 'Flour',
        category_id: 1,
      });

      expect(itemRepo.create).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 1 }));
      expect(result.data.categoryId).toBe(1);
      expect(result.data.category).toEqual({ id: 1, name: 'Pantry', is_active: true });
    });

    it('rejects an unknown or inactive category with 400', async () => {
      const itemRepo = { create: jest.fn(), save: jest.fn(), findOne: jest.fn() };
      const req = buildReq(itemRepo, [pantry, closed]);
      await expect(service.create(req, { item_name: 'Flour', category_id: 99 })).rejects.toThrow(/does not exist/);
      await expect(service.create(req, { item_name: 'Flour', category_id: 2 })).rejects.toThrow(/inactive/);
      await expect(service.create(req, { item_name: 'Flour', category_id: 2 })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('list/search filters', () => {
    function listQb(rows: any[] = []) {
      const qb: any = {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([rows, rows.length]),
        getMany: jest.fn().mockResolvedValue(rows),
      };
      return qb;
    }

    it('paginate filters by category_id on the items.category_id column', async () => {
      const qb = listQb([]);
      const itemRepo = {
        createQueryBuilder: jest.fn().mockReturnValue(qb),
        find: jest.fn().mockResolvedValue([]),
      };

      await service.paginate(buildReq(itemRepo, [pantry]), 1, [], 10, { category_id: 1 });

      expect(itemRepo.createQueryBuilder).toHaveBeenCalledWith('item');
      expect(qb.andWhere).toHaveBeenCalledWith('item.categoryId = :categoryId', { categoryId: 1 });
    });

    it('search filters by category_id / categoryId on the items.category_id column', async () => {
      const qb = listQb([]);
      const itemRepo = {
        createQueryBuilder: jest.fn().mockReturnValue(qb),
        find: jest.fn().mockResolvedValue([]),
      };
      const req = buildReq(itemRepo, [pantry]);

      await service.search(req, 15, { category_id: '1' });
      expect(qb.andWhere).toHaveBeenCalledWith('item.categoryId = :categoryId', { categoryId: 1 });

      qb.andWhere.mockClear();
      await service.search(req, 15, { categoryId: '1' });
      expect(qb.andWhere).toHaveBeenCalledWith('item.categoryId = :categoryId', { categoryId: 1 });
    });
  });

  describe('update', () => {
    it('changes the category to an active one and clears with null', async () => {
      const existing = {
        id: 10,
        itemName: 'Flour',
        categoryId: null,
        category: null,
        isActive: true,
        reportingCategories: [],
      };
      const itemRepo = {
        findOne: jest
          .fn()
          .mockResolvedValueOnce({ ...existing })
          .mockResolvedValueOnce({
            ...existing,
            categoryId: 1,
            category: pantry,
          }),
        save: jest.fn().mockImplementation(async (entity) => entity),
      };

      const result = await service.update(buildReq(itemRepo, [pantry]), 10, { category_id: 1 });
      expect(itemRepo.save).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 1 }));
      expect(result.data.category).toEqual({ id: 1, name: 'Pantry', is_active: true });

      itemRepo.findOne
        .mockResolvedValueOnce({ ...existing, categoryId: 1, category: pantry })
        .mockResolvedValueOnce({ ...existing, categoryId: null, category: null });
      await service.update(buildReq(itemRepo, [pantry]), 10, { category_id: null });
      expect(itemRepo.save).toHaveBeenLastCalledWith(expect.objectContaining({ categoryId: null }));
    });
  });
});
