import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DynamicModule, Form, FormVersion } from '../form-builder/entities';
import { EntityDynamicData } from '../form-builder/entities/entity-dynamic-data.entity';
import { DynamicFieldsService } from '../form-builder/services';
import { ReportingCategory } from '../reporting-categories/entities';
import { Category } from '../categories/entities';
import { Item } from './entities';
import { ItemsService } from './items.service';

describe('ItemsService Reporting Group default field', () => {
  let service: ItemsService;
  const dynamicFieldsService = new DynamicFieldsService();
  const dataSourceMock = {
    getRepository: jest.fn().mockReturnValue({ target: Item }),
  } as unknown as DataSource;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ItemsService(dataSourceMock, dynamicFieldsService);
  });

  // Items form with the seed-style (random id) Reporting Group dropdown and Vendor.
  const schemaFields = [
    { id: 'fld_item_name', fieldKey: 'item_name', name: 'item_name', isSystemField: true, systemMappingKey: 'item_name' },
    { id: 'fld_vendor', fieldKey: 'vendor_id', name: 'vendor_id', fieldTypeName: 'dropdown' },
    { id: 'fld_rg_seed', fieldKey: 'reporting_group', name: 'reporting_group', label: 'Reporting Group', fieldTypeName: 'dropdown' },
  ];

  function buildReq(itemRepo: any, categoryRepo: any) {
    const repos = new Map<any, any>([
      [Item, itemRepo],
      [Category, { findOne: jest.fn().mockResolvedValue({ id: 1, name: 'Pantry', isActive: true }) }],
      [ReportingCategory, categoryRepo],
      [DynamicModule, { findOne: jest.fn().mockResolvedValue({ id: 10, slug: 'items' }) }],
      [
        Form,
        {
          findOne: jest.fn().mockResolvedValue({ id: 20, moduleId: 10, autosaveSchema: { fields: schemaFields } }),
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
          if (!repo) throw new Error(`Unexpected repository request: ${entity?.name || String(entity)}`);
          return repo;
        }),
      },
    } as any;
  }

  const itemRepoMock = (existing?: any, list: any[] = []) => {
    const qb: any = {
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([list, list.length]),
    };
    return {
      create: jest.fn().mockImplementation((p) => ({ ...p })),
      save: jest.fn().mockImplementation(async (p) => ({ id: 1, ...p })),
      findOne: jest.fn().mockResolvedValue(existing ?? null),
      findAndCount: jest.fn().mockResolvedValue([list, list.length]),
      find: jest.fn().mockResolvedValue(list),
      createQueryBuilder: jest.fn().mockReturnValue(qb),
    };
  };

  const categoryRepoMock = (ids: number[]) => ({
    findBy: jest.fn().mockResolvedValue(ids.map((id) => ({ id, name: `Cat ${id}` }))),
  });

  it('create accepts the frontend key reporting_category_id and links the M2M category', async () => {
    const itemRepo = itemRepoMock();
    await service.create(buildReq(itemRepo, categoryRepoMock([7])), {
      item_name: 'Widget',
      category_id: 1,
      reporting_category_id: 7,
    });
    expect(itemRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ reportingCategories: [{ id: 7, name: 'Cat 7' }] }),
    );
  });

  it('update accepts reporting_category_id', async () => {
    const existing = { id: 1, itemName: 'Widget', reportingCategories: [] };
    const itemRepo = itemRepoMock(existing);
    await service.update(buildReq(itemRepo, categoryRepoMock([8])), 1, { reporting_category_id: '8' });
    expect(itemRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ reportingCategories: [{ id: 8, name: 'Cat 8' }] }),
    );
  });

  it('rejects an unknown reporting category with 400', async () => {
    const itemRepo = itemRepoMock();
    await expect(
      service.create(buildReq(itemRepo, categoryRepoMock([])), {
        item_name: 'Widget',
        category_id: 1,
        reporting_category_id: 42,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('findOne returns the M2M category id under the Reporting Group field id', async () => {
    const existing = { id: 1, itemName: 'Widget', reportingCategories: [{ id: 5 }] };
    const result = await service.findOne(buildReq(itemRepoMock(existing), categoryRepoMock([])), 1);
    expect(result.data.fld_rg_seed).toBe(5);
  });

  it('paginate loads reporting categories so the listing shows the M2M-derived value', async () => {
    const list = [{ id: 1, itemName: 'Widget', reportingCategories: [{ id: 6 }] }];
    const itemRepo = itemRepoMock(undefined, list);
    const result = await service.paginate(buildReq(itemRepo, categoryRepoMock([])), 1);
    expect(itemRepo.createQueryBuilder).toHaveBeenCalledWith('item');
    expect(itemRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({ relations: expect.arrayContaining(['reportingCategories', 'category']) }),
    );
    expect(result.data[0].fld_rg_seed).toBe(6);
  });
});