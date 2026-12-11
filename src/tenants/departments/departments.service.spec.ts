import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DynamicModule, Form, FormVersion } from '../form-builder/entities';
import { EntityDynamicData } from '../form-builder/entities/entity-dynamic-data.entity';
import { DynamicFieldsService } from '../form-builder/services';
import { JobPosition } from '../job-positions/entities';
import { Department } from './entities';
import { DepartmentsService } from './departments.service';

describe('DepartmentsService', () => {
  let service: DepartmentsService;

  const dynamicFieldsService = new DynamicFieldsService();
  const dataSourceMock = {
    getRepository: jest.fn().mockReturnValue({ target: Department }),
  } as unknown as DataSource;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DepartmentsService(dataSourceMock, dynamicFieldsService);
  });

  function buildReq(repos: Map<any, any>) {
    return {
      tenantId: 'brian',
      user: { id: 7 },
      tenantConnection: {
        options: { database: 'tenant_brian' },
        getRepository: jest.fn().mockImplementation((entity: any) => {
          const repo = repos.get(entity);
          if (!repo) throw new Error(`Unexpected repository request: ${entity?.name || String(entity)}`);
          return repo;
        }),
      },
    } as any;
  }

  function buildSchemaRepos() {
    return {
      moduleRepo: { findOne: jest.fn().mockResolvedValue({ id: 51, slug: 'departments' }) },
      formRepo: {
        findOne: jest.fn().mockResolvedValue({
          id: 61,
          moduleId: 51,
          autosaveSchema: {
            fields: [
              {
                id: 'fld_name',
                fieldKey: 'name',
                name: 'name',
                label: 'Department Name',
                isSystemField: true,
                systemMappingKey: 'name',
                isRequired: true,
              },
              {
                id: 'fld_is_active_departments',
                fieldKey: 'is_active',
                name: 'is_active',
                label: 'Active',
                fieldTypeName: 'radio',
                isSystemField: true,
                systemMappingKey: 'is_active',
                options: [
                  { label: 'Yes', value: 'true', isDefault: true },
                  { label: 'No', value: 'false' },
                ],
              },
            ],
          },
        }),
        save: jest.fn().mockImplementation((form) => Promise.resolve(form)),
      },
      versionRepo: { findOne: jest.fn().mockResolvedValue({ id: 71, isActive: true }) },
    };
  }

  /** Query builder used for the case-insensitive name lookup (resolves to `existing`). */
  function nameQb(existing: any = null) {
    const qb: any = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(existing),
    };
    return qb;
  }

  function jobPositionRepo(counts: Array<{ departmentId: number; count: number }> = []) {
    const qb: any = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue(counts.map((row) => ({ ...row, count: String(row.count) }))),
    };
    return { createQueryBuilder: jest.fn().mockReturnValue(qb), qb };
  }

  function dynamicRepoMock() {
    return {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((payload) => ({ ...payload })),
      save: jest.fn().mockImplementation(async (payload) => payload),
      delete: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };
  }

  function buildRepos(departmentRepo: any, jpRepo = jobPositionRepo()) {
    const { moduleRepo, formRepo, versionRepo } = buildSchemaRepos();
    return new Map<any, any>([
      [Department, departmentRepo],
      [JobPosition, jpRepo],
      [DynamicModule, moduleRepo],
      [Form, formRepo],
      [FormVersion, versionRepo],
      [EntityDynamicData, dynamicRepoMock()],
    ]);
  }

  const savedRow = (payload: any, id = 1) => ({
    id,
    name: payload.name,
    description: payload.description ?? null,
    isActive: payload.isActive,
    createdBy: payload.createdBy ?? null,
    updatedBy: payload.updatedBy ?? null,
    createdAt: new Date('2026-12-10'),
    updatedAt: new Date('2026-12-10'),
  });

  describe('create', () => {
    it('saves the trimmed name, defaults Active to true and returns flat id/name/is_active', async () => {
      const qb = nameQb(null);
      const departmentRepo = {
        create: jest.fn().mockImplementation((payload) => ({ ...payload })),
        save: jest.fn().mockImplementation(async (payload) => savedRow(payload)),
        createQueryBuilder: jest.fn().mockReturnValue(qb),
      };
      const req = buildReq(buildRepos(departmentRepo));

      const result = await service.create(req, { name: '  Kitchen  ' });

      expect(qb.where).toHaveBeenCalledWith('LOWER(department.name) = LOWER(:name)', { name: 'Kitchen' });
      expect(departmentRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Kitchen', isActive: true, createdBy: 7, updatedBy: 7 }),
      );
      expect(result.success).toBe(true);
      expect(result.message).toBe('Department created successfully');
      expect(result.tenant).toBe('tenant_brian');
      expect(result.data).toMatchObject({ id: 1, name: 'Kitchen', is_active: true, job_position_count: 0 });
      expect(result.data.fld_name).toBe('Kitchen');
    });

    it('accepts the Active radio value "false" and the form-builder field id keys', async () => {
      const departmentRepo = {
        create: jest.fn().mockImplementation((payload) => ({ ...payload })),
        save: jest.fn().mockImplementation(async (payload) => savedRow(payload, 2)),
        createQueryBuilder: jest.fn().mockReturnValue(nameQb(null)),
      };
      const req = buildReq(buildRepos(departmentRepo));

      const result = await service.create(req, { fld_name: 'Seasonal', fld_is_active_departments: 'false' });

      expect(departmentRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Seasonal', isActive: false }),
      );
      expect(result.data).toMatchObject({ id: 2, name: 'Seasonal', is_active: false });
    });

    it('rejects a missing or blank name with 400 and does not save', async () => {
      const departmentRepo = { create: jest.fn(), save: jest.fn(), createQueryBuilder: jest.fn() };
      const req = buildReq(buildRepos(departmentRepo));

      await expect(service.create(req, {})).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.create(req, { name: '   ' })).rejects.toBeInstanceOf(BadRequestException);
      expect(departmentRepo.save).not.toHaveBeenCalled();
    });

    it('rejects a duplicate name (case-insensitive) with 409 and does not save', async () => {
      const departmentRepo = {
        create: jest.fn().mockImplementation((payload) => ({ ...payload })),
        save: jest.fn(),
        createQueryBuilder: jest.fn().mockReturnValue(nameQb({ id: 3, name: 'kitchen' })),
      };
      const req = buildReq(buildRepos(departmentRepo));

      await expect(service.create(req, { name: 'KITCHEN' })).rejects.toBeInstanceOf(ConflictException);
      expect(departmentRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('renames a department, excluding itself from the duplicate check', async () => {
      const qb = nameQb(null);
      const departmentRepo = {
        findOne: jest.fn().mockResolvedValue({ id: 1, name: 'Kitchen', isActive: true }),
        save: jest.fn().mockImplementation(async (payload) => ({
          ...payload,
          createdAt: new Date('2026-12-10'),
          updatedAt: new Date('2026-12-11'),
        })),
        createQueryBuilder: jest.fn().mockReturnValue(qb),
      };
      const req = buildReq(buildRepos(departmentRepo, jobPositionRepo([{ departmentId: 1, count: 2 }])));

      const result = await service.update(req, 1, { name: 'Kitchen & Prep' });

      expect(qb.andWhere).toHaveBeenCalledWith('department.id != :excludeId', { excludeId: 1 });
      expect(departmentRepo.save).toHaveBeenCalledWith(expect.objectContaining({ id: 1, name: 'Kitchen & Prep' }));
      expect(result.message).toBe('Department updated successfully');
      expect(result.data).toMatchObject({ id: 1, name: 'Kitchen & Prep', is_active: true, job_position_count: 2 });
    });

    it('only changes Active when it is sent, and keeps the name for a case-only rename without a duplicate lookup', async () => {
      const departmentRepo = {
        findOne: jest.fn().mockResolvedValue({ id: 1, name: 'Kitchen', isActive: true }),
        save: jest.fn().mockImplementation(async (payload) => ({ ...payload, createdAt: new Date(), updatedAt: new Date() })),
        createQueryBuilder: jest.fn(),
      };
      const req = buildReq(buildRepos(departmentRepo));

      const toggled = await service.update(req, 1, { is_active: false });
      expect(toggled.data).toMatchObject({ name: 'Kitchen', is_active: false });

      departmentRepo.findOne.mockResolvedValue({ id: 1, name: 'Kitchen', isActive: true });
      await service.update(req, 1, { name: 'KITCHEN' });
      expect(departmentRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(departmentRepo.save).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'KITCHEN' }));
    });

    it('rejects a name used by another department with 409', async () => {
      const departmentRepo = {
        findOne: jest.fn().mockResolvedValue({ id: 1, name: 'Kitchen', isActive: true }),
        save: jest.fn(),
        createQueryBuilder: jest.fn().mockReturnValue(nameQb({ id: 2, name: 'Front of House' })),
      };
      const req = buildReq(buildRepos(departmentRepo));

      await expect(service.update(req, 1, { name: 'front of house' })).rejects.toBeInstanceOf(ConflictException);
      expect(departmentRepo.save).not.toHaveBeenCalled();
    });

    it('rejects a blank name with 400 and an unknown id with 404', async () => {
      const departmentRepo = {
        findOne: jest.fn().mockResolvedValue({ id: 1, name: 'Kitchen', isActive: true }),
        save: jest.fn(),
        createQueryBuilder: jest.fn(),
      };
      const req = buildReq(buildRepos(departmentRepo));

      await expect(service.update(req, 1, { name: '  ' })).rejects.toBeInstanceOf(BadRequestException);

      departmentRepo.findOne.mockResolvedValue(null);
      await expect(service.update(req, 99, { name: 'X' })).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('list, get and search', () => {
    it('paginate applies search, is_active filter, paging and returns job position counts', async () => {
      const qb: any = {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([
          [{ id: 2, name: 'Kitchen', isActive: true, createdAt: new Date(), updatedAt: new Date() }],
          11,
        ]),
      };
      const departmentRepo = { createQueryBuilder: jest.fn().mockReturnValue(qb) };
      const req = buildReq(buildRepos(departmentRepo, jobPositionRepo([{ departmentId: 2, count: 3 }])));

      const result = await service.paginate(req, 2, [], 5, { search: ' kit ', is_active: 'true' });

      expect(qb.andWhere).toHaveBeenCalledWith('(department.name ILIKE :search OR department.description ILIKE :search)', {
        search: '%kit%',
      });
      expect(qb.andWhere).toHaveBeenCalledWith('department.isActive = :isActive', { isActive: true });
      expect(qb.take).toHaveBeenCalledWith(5);
      expect(qb.skip).toHaveBeenCalledWith(5);
      expect(result.meta).toEqual({ total: 11, page: 2, lastPage: 3 });
      expect(result.data[0]).toMatchObject({ id: 2, name: 'Kitchen', is_active: true, job_position_count: 3 });
    });

    it('paginate returns every department when no limit is given and skips empty filters', async () => {
      const qb: any = {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      };
      const req = buildReq(buildRepos({ createQueryBuilder: jest.fn().mockReturnValue(qb) }));

      const result = await service.paginate(req, 1, [], undefined, { search: '  ', is_active: undefined });

      expect(qb.andWhere).not.toHaveBeenCalled();
      expect(qb.take).not.toHaveBeenCalled();
      expect(result.meta).toEqual({ total: 0, page: 1, lastPage: 1 });
    });

    it('findOne returns the department or 404', async () => {
      const departmentRepo = {
        findOne: jest.fn().mockResolvedValue({
          id: 4,
          name: 'Management',
          isActive: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      };
      const req = buildReq(buildRepos(departmentRepo));

      const found = await service.findOne(req, 4);
      expect(found.data).toMatchObject({ id: 4, name: 'Management', is_active: false, job_position_count: 0 });

      departmentRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne(req, 5)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('search filters by name and Active, and returns nothing without filters', async () => {
      const qb: any = {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          { id: 1, name: 'Kitchen', isActive: true, createdAt: new Date(), updatedAt: new Date() },
        ]),
      };
      const req = buildReq(buildRepos({ createQueryBuilder: jest.fn().mockReturnValue(qb) }));

      const result = await service.search(req, 15, { name: 'kit', is_active: 'true' });
      expect(qb.andWhere).toHaveBeenCalledWith('(department.name ILIKE :name OR department.description ILIKE :name)', {
        name: '%kit%',
      });
      expect(qb.andWhere).toHaveBeenCalledWith('department.isActive = :isActive', { isActive: true });
      expect(result.count).toBe(1);
      expect(result.data[0]).toMatchObject({ id: 1, name: 'Kitchen' });

      const empty = await service.search(req, 15, {});
      expect(empty).toMatchObject({ success: true, count: 0, data: [] });
    });
  });

  describe('description', () => {
    function createRepo(saveId = 1) {
      return {
        create: jest.fn().mockImplementation((payload) => ({ ...payload })),
        save: jest.fn().mockImplementation(async (payload) => savedRow(payload, saveId)),
        createQueryBuilder: jest.fn().mockReturnValue(nameQb(null)),
      };
    }

    it('create saves the trimmed description and returns it flat and under its field id', async () => {
      const departmentRepo = createRepo();
      const repos = buildRepos(departmentRepo);
      // Saved departments form that already has the Description field (after Department Name).
      const form = await repos.get(Form).findOne();
      form.autosaveSchema.fields.splice(1, 0, {
        id: 'fld_description_departments',
        fieldKey: 'description',
        name: 'description',
        label: 'Description',
        fieldTypeName: 'textarea',
        isSystemField: true,
        systemMappingKey: 'description',
      });
      repos.get(Form).findOne.mockResolvedValue(form);

      const result = await service.create(buildReq(repos), { name: 'Kitchen', description: '  Cooks food  ' });

      expect(departmentRepo.save).toHaveBeenCalledWith(expect.objectContaining({ description: 'Cooks food' }));
      expect(result.data.description).toBe('Cooks food');
      expect(result.data.fld_description_departments).toBe('Cooks food');
    });

    it('create accepts the Description field id key and defaults a missing or blank description to null', async () => {
      const departmentRepo = createRepo();
      const req = buildReq(buildRepos(departmentRepo));

      const byId = await service.create(req, { name: 'Bar', fld_description_departments: 'Drinks' });
      expect(departmentRepo.save).toHaveBeenLastCalledWith(expect.objectContaining({ description: 'Drinks' }));
      expect(byId.data.description).toBe('Drinks');

      const missing = await service.create(req, { name: 'Office' });
      expect(departmentRepo.save).toHaveBeenLastCalledWith(expect.objectContaining({ description: null }));
      expect(missing.data.description).toBeNull();

      await service.create(req, { name: 'Store', description: '   ' });
      expect(departmentRepo.save).toHaveBeenLastCalledWith(expect.objectContaining({ description: null }));
    });

    it('create rejects a non-text or too long description with 400', async () => {
      const departmentRepo = createRepo();
      const req = buildReq(buildRepos(departmentRepo));

      await expect(service.create(req, { name: 'Kitchen', description: 42 })).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.create(req, { name: 'Kitchen', description: 'x'.repeat(5001) }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(departmentRepo.save).not.toHaveBeenCalled();
    });

    it('update changes the description only when sent, and clears it with an empty string or null', async () => {
      const departmentRepo = {
        findOne: jest.fn(),
        save: jest.fn().mockImplementation(async (payload) => ({ ...payload, createdAt: new Date(), updatedAt: new Date() })),
        createQueryBuilder: jest.fn(),
      };
      const req = buildReq(buildRepos(departmentRepo));

      departmentRepo.findOne.mockResolvedValue({ id: 1, name: 'Kitchen', description: 'Old', isActive: true });
      const unchanged = await service.update(req, 1, { is_active: false });
      expect(unchanged.data.description).toBe('Old');

      departmentRepo.findOne.mockResolvedValue({ id: 1, name: 'Kitchen', description: 'Old', isActive: true });
      const changed = await service.update(req, 1, { description: ' New text ' });
      expect(changed.data.description).toBe('New text');

      departmentRepo.findOne.mockResolvedValue({ id: 1, name: 'Kitchen', description: 'Old', isActive: true });
      const clearedEmpty = await service.update(req, 1, { description: '' });
      expect(clearedEmpty.data.description).toBeNull();

      departmentRepo.findOne.mockResolvedValue({ id: 1, name: 'Kitchen', description: 'Old', isActive: true });
      const clearedNull = await service.update(req, 1, { description: null });
      expect(clearedNull.data.description).toBeNull();
    });

    it('list and get return the flat description', async () => {
      const qb: any = {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([
          [{ id: 2, name: 'Kitchen', description: 'Cooks food', isActive: true, createdAt: new Date(), updatedAt: new Date() }],
          1,
        ]),
      };
      const listReq = buildReq(buildRepos({ createQueryBuilder: jest.fn().mockReturnValue(qb) }));
      const list = await service.paginate(listReq, 1, [], 10, {});
      expect(list.data[0]).toMatchObject({ id: 2, description: 'Cooks food' });

      const getReq = buildReq(
        buildRepos({
          findOne: jest.fn().mockResolvedValue({ id: 3, name: 'Bar', description: null, isActive: true }),
        }),
      );
      const one = await service.findOne(getReq, 3);
      expect(one.data).toMatchObject({ id: 3, description: null });
    });

    it('search supports a description-only filter', async () => {
      const qb: any = {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          { id: 1, name: 'Kitchen', description: 'Cooks food', isActive: true, createdAt: new Date(), updatedAt: new Date() },
        ]),
      };
      const req = buildReq(buildRepos({ createQueryBuilder: jest.fn().mockReturnValue(qb) }));

      const result = await service.search(req, 15, { description: ' cooks ' });
      expect(qb.andWhere).toHaveBeenCalledWith('department.description ILIKE :description', { description: '%cooks%' });
      expect(result.data[0]).toMatchObject({ id: 1, description: 'Cooks food' });
    });
  });

  describe('delete', () => {
    it('blocks deleting a department that job positions still use (409)', async () => {
      const departmentRepo = { findOneBy: jest.fn(), delete: jest.fn() };
      const req = buildReq(buildRepos(departmentRepo, jobPositionRepo([{ departmentId: 1, count: 2 }])));

      await expect(service.delete(req, 1)).rejects.toBeInstanceOf(ConflictException);
      await expect(service.delete(req, 1)).rejects.toThrow(/linked to job positions/);
      expect(departmentRepo.delete).not.toHaveBeenCalled();
    });

    it('deletes an unused department and its dynamic row', async () => {
      const departmentRepo = {
        findOneBy: jest.fn().mockResolvedValue({ id: 1, name: 'Kitchen' }),
        delete: jest.fn().mockResolvedValue({ affected: 1 }),
      };
      const repos = buildRepos(departmentRepo);
      const req = buildReq(repos);

      const result = await service.delete(req, 1);

      expect(departmentRepo.delete).toHaveBeenCalledWith(1);
      expect(repos.get(EntityDynamicData).delete).toHaveBeenCalled();
      expect(result).toMatchObject({ success: true, deletedId: 1 });
    });

    it('returns 404 for an unknown department', async () => {
      const departmentRepo = { findOneBy: jest.fn().mockResolvedValue(null), delete: jest.fn() };
      const req = buildReq(buildRepos(departmentRepo));

      await expect(service.delete(req, 99)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('bulk delete is blocked when any selected department is linked, otherwise deletes all', async () => {
      const departmentRepo = {
        findBy: jest.fn().mockResolvedValue([{ id: 3 }, { id: 4 }]),
        delete: jest.fn().mockResolvedValue({ affected: 2 }),
      };
      const linkedReq = buildReq(buildRepos(departmentRepo, jobPositionRepo([{ departmentId: 4, count: 1 }])));
      await expect(service.bulkDelete(linkedReq, [3, 4])).rejects.toBeInstanceOf(ConflictException);
      expect(departmentRepo.delete).not.toHaveBeenCalled();

      const freeRepos = buildRepos(departmentRepo);
      const result = await service.bulkDelete(buildReq(freeRepos), [3, 4]);
      expect(departmentRepo.delete).toHaveBeenCalledWith([3, 4]);
      expect(result.data).toEqual({ deletedIds: [3, 4], count: 2 });
      expect(freeRepos.get(EntityDynamicData).delete).toHaveBeenCalledTimes(2);
    });
  });
});
