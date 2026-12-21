import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FormsService } from './forms.service';
import { AuditLogService } from './audit-log.service';
import { DynamicFieldsService } from './dynamic-fields.service';
import { DynamicModule, Form, FormStatus, FormVersion } from '../entities';
import { FORM_BUILDER_MODULE_SEEDS } from '../config/module-seeds';

describe('FormsService', () => {
  let service: FormsService;
  let auditLogService: jest.Mocked<AuditLogService>;
  let dynamicFieldsService: jest.Mocked<DynamicFieldsService>;

  function repos() {
    const moduleRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn().mockImplementation((e: any) => e),
      save: jest.fn().mockImplementation(async (e: any) => (Array.isArray(e) ? e : e)),
    };
    const formRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn().mockImplementation((e: any) => e),
      save: jest.fn().mockImplementation(async (e: any) => (Array.isArray(e) ? e : { id: 1, ...e })),
      softDelete: jest.fn().mockResolvedValue(undefined),
    };
    const versionRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn().mockImplementation(async (e: any) => e),
      create: jest.fn().mockImplementation((e: any) => e),
      update: jest.fn().mockResolvedValue(undefined),
    };
    return { moduleRepo, formRepo, versionRepo };
  }

  function createReq(r: ReturnType<typeof repos>, user?: any) {
    return {
      tenantConnection: {
        getRepository: jest.fn().mockImplementation((entity: any) => {
          if (entity === DynamicModule) return r.moduleRepo;
          if (entity === Form) return r.formRepo;
          if (entity === FormVersion) return r.versionRepo;
          throw new Error(`Unexpected entity: ${entity?.name}`);
        }),
        manager: {
          transaction: jest.fn().mockImplementation(async (cb: Function) => {
            const manager = {
              getRepository: jest.fn().mockImplementation((entity: any) => {
                if (entity === Form) return r.formRepo;
                if (entity === FormVersion) return r.versionRepo;
                throw new Error(`Unexpected tx entity: ${entity?.name}`);
              }),
            };
            return cb(manager);
          }),
        },
      },
      user: user ?? { id: 1 },
    } as any;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    auditLogService = { log: jest.fn().mockResolvedValue(undefined) } as any;
    dynamicFieldsService = {
      backfillMissingFieldIds: jest.fn().mockImplementation((fields: any[]) => ({ fields, changed: false })),
      normalizeFieldAlias: jest.fn().mockImplementation((v: string) => v?.toLowerCase().replace(/[^a-z0-9]+/g, '_')),
      migrateDynamicDataKeysOnSchemaChange: jest.fn().mockResolvedValue(undefined),
    } as any;
    service = new FormsService(null as any, auditLogService, dynamicFieldsService, {
      ensureBundledLogoReference: jest.fn().mockReturnValue({
        url: 'http://localhost:3000/uploads/local/reference/eusocial-logo.png',
        path: '/uploads/local/reference/eusocial-logo.png',
        key: 'local/reference/eusocial-logo.png',
        fileName: 'eusocial-logo.png',
        mimeType: 'image/png',
        size: 1024,
        purpose: 'reference',
      }),
    } as any);
  });

  describe('findAll', () => {
    function mockSeededModulesPresent(r: ReturnType<typeof repos>) {
      r.moduleRepo.find.mockResolvedValue(
        FORM_BUILDER_MODULE_SEEDS.map((seed, index) => ({
          id: index + 1,
          slug: seed.slug,
          name: seed.name,
          isActive: true,
        })),
      );
    }

    it('returns all forms', async () => {
      const r = repos();
      mockSeededModulesPresent(r);
      r.formRepo.find
        .mockResolvedValueOnce(
          FORM_BUILDER_MODULE_SEEDS.map((_seed, index) => ({
            id: index + 1,
            moduleId: index + 1,
          })),
        )
        .mockResolvedValueOnce([{ id: 1, name: 'Form 1' }]);
      const req = createReq(r);

      const result = await service.findAll(req);

      expect(result.success).toBe(true);
      expect(result.count).toBe(1);
      expect(result.data[0].type).toBe('static');
      expect(r.formRepo.find).toHaveBeenLastCalledWith({
        relations: ['module'],
        order: { createdAt: 'DESC' },
      });
    });

    it('marks form-builder modules as dynamic and lookup modules as static', async () => {
      const r = repos();
      mockSeededModulesPresent(r);
      r.formRepo.find
        .mockResolvedValueOnce(
          FORM_BUILDER_MODULE_SEEDS.map((_seed, index) => ({
            id: index + 1,
            moduleId: index + 1,
          })),
        )
        .mockResolvedValueOnce([
          { id: 3, name: 'Vendors Form', module: { slug: 'vendors' } },
          { id: 7, name: 'Countries Form', module: { slug: 'countries' } },
          { id: 9, name: 'Cities Form', module: { slug: 'cities' } },
          { id: 12, name: 'Timezones Form', module: { slug: 'timezones' } },
        ]);
      const req = createReq(r);

      const result = await service.findAll(req);

      expect(result.data.map((form: any) => ({ slug: form.module.slug, type: form.type }))).toEqual([
        { slug: 'vendors', type: 'dynamic' },
        { slug: 'countries', type: 'static' },
        { slug: 'cities', type: 'static' },
        { slug: 'timezones', type: 'static' },
      ]);
    });

    it('backfills a missing Departments form for existing tenants', async () => {
      const r = repos();
      const departmentsSeed = FORM_BUILDER_MODULE_SEEDS.find((seed) => seed.slug === 'departments')!;
      const modules = FORM_BUILDER_MODULE_SEEDS.map((seed, index) => ({
        id: index + 1,
        slug: seed.slug,
        name: seed.name,
        isActive: true,
      }));
      const departmentsModule = modules.find((module) => module.slug === 'departments')!;
      const modulesWithForms = modules.filter((module) => module.slug !== 'departments');

      r.moduleRepo.find.mockResolvedValue(modules);
      r.formRepo.find
        .mockResolvedValueOnce(modulesWithForms.map((module) => ({ id: module.id * 10, moduleId: module.id })))
        .mockResolvedValueOnce([
          {
            id: 99,
            name: 'Departments Form',
            module: { slug: 'departments', name: 'Departments', isActive: true },
          },
        ]);
      r.formRepo.save.mockImplementation(async (e: any) => ({ id: 99, ...e }));

      const result = await service.findAll(createReq(r));

      expect(r.formRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          moduleId: departmentsModule.id,
          name: 'Departments Form',
          status: FormStatus.DRAFT,
        }),
      );
      expect(r.formRepo.save).toHaveBeenCalled();
      expect(departmentsSeed.defaultFields?.length).toBeGreaterThan(0);
      expect(result.data.some((form: any) => form.module?.slug === 'departments')).toBe(true);
      expect(result.data.find((form: any) => form.module?.slug === 'departments').type).toBe('dynamic');
    });

    it('backfills a missing Timezones form for existing tenants', async () => {
      const r = repos();
      const timezonesSeed = FORM_BUILDER_MODULE_SEEDS.find((seed) => seed.slug === 'timezones')!;
      const modules = FORM_BUILDER_MODULE_SEEDS.map((seed, index) => ({
        id: index + 1,
        slug: seed.slug,
        name: seed.name,
        isActive: true,
      }));
      const timezonesModule = modules.find((module) => module.slug === 'timezones')!;
      const modulesWithForms = modules.filter((module) => module.slug !== 'timezones');

      r.moduleRepo.find.mockResolvedValue(modules);
      r.formRepo.find
        .mockResolvedValueOnce(modulesWithForms.map((module) => ({ id: module.id * 10, moduleId: module.id })))
        .mockResolvedValueOnce([
          {
            id: 120,
            name: 'Timezones Form',
            module: { slug: 'timezones', name: 'Timezones', isActive: true },
          },
        ]);
      r.formRepo.save.mockImplementation(async (e: any) => ({ id: 120, ...e }));

      const result = await service.findAll(createReq(r));

      expect(r.formRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          moduleId: timezonesModule.id,
          name: 'Timezones Form',
          status: FormStatus.DRAFT,
        }),
      );
      expect(r.formRepo.save).toHaveBeenCalled();
      expect(timezonesSeed.defaultFields).toBeUndefined();
      expect(result.data.some((form: any) => form.module?.slug === 'timezones')).toBe(true);
      expect(result.data.find((form: any) => form.module?.slug === 'timezones').type).toBe('static');
    });
  });

  describe('findOne', () => {
    it('returns a form by id', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue({ id: 1, name: 'Test', module: { slug: 'users' } });
      const req = createReq(r);

      const result = await service.findOne(req, 1);
      expect(result.success).toBe(true);
      expect(result.data.id).toBe(1);
      expect(result.data.type).toBe('dynamic');
    });

    it('throws NotFoundException when form not found', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue(null);
      const req = createReq(r);

      await expect(service.findOne(req, 999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('Active field backfill (existing tenants)', () => {
    it('findOne adds the Active radio (Yes/No) to a legacy users schema and persists it once', async () => {
      const r = repos();
      const form: any = {
        id: 1,
        name: 'Users',
        module: { slug: 'users' },
        autosaveSchema: { fields: [{ id: 'fld_name', fieldKey: 'name', name: 'name', sortOrder: 1 }] },
      };
      r.formRepo.findOne.mockResolvedValue(form);
      r.formRepo.save.mockImplementation(async (f: any) => f);

      const result = await service.findOne(createReq(r), 1);

      expect(r.formRepo.save).toHaveBeenCalledTimes(1);
      const fields = result.data.autosaveSchema.fields;
      expect(fields.map((f: any) => f.id)).toEqual([
        'fld_name',
        'fld_department_users',
        'fld_is_active_users',
      ]);
      expect(fields[2]).toMatchObject({
        fieldTypeName: 'radio',
        systemMappingKey: 'is_active',
        defaultValue: true,
        options: [
          { label: 'Yes', value: 'true', isDefault: true, sortOrder: 0 },
          { label: 'No', value: 'false', isDefault: false, sortOrder: 1 },
        ],
      });
      expect(fields[1]).toMatchObject({
        id: 'fld_department_users',
        fieldKey: 'department',
        fieldTypeName: 'dropdown',
        isRequired: true,
      });

      // second load: already present -> no further save
      r.formRepo.save.mockClear();
      await service.findOne(createReq(r), 1);
      expect(r.formRepo.save).not.toHaveBeenCalled();
    });

    it('findOne strips a previously seeded Last active field from users schemas', async () => {
      const r = repos();
      const form: any = {
        id: 1,
        name: 'Users',
        module: { slug: 'users' },
        autosaveSchema: {
          fields: [
            { id: 'fld_name', fieldKey: 'name', name: 'name', sortOrder: 0 },
            {
              id: 'fld_last_active_users',
              fieldKey: 'last_active',
              name: 'last_active',
              label: 'Last active',
              sortOrder: 1,
            },
            { id: 'fld_is_active_users', fieldKey: 'is_active', name: 'is_active', sortOrder: 2 },
          ],
        },
      };
      r.formRepo.findOne.mockResolvedValue(form);
      r.formRepo.save.mockImplementation(async (f: any) => f);

      const result = await service.findOne(createReq(r), 1);

      expect(r.formRepo.save).toHaveBeenCalledTimes(1);
      expect(result.data.autosaveSchema.fields.map((f: any) => f.id)).toEqual([
        'fld_name',
        'fld_department_users',
        'fld_is_active_users',
      ]);
    });
  });

  describe('Department Description backfill (existing tenants)', () => {
    it('findOne adds Description after Department Name and before Active on a legacy departments form, once', async () => {
      const r = repos();
      const form: any = {
        id: 9,
        name: 'Departments Form',
        module: { slug: 'departments' },
        autosaveSchema: {
          fields: [
            { id: 'fld_name', fieldKey: 'name', name: 'name', label: 'Department Name', systemMappingKey: 'name' },
            { id: 'fld_is_active_departments', fieldKey: 'is_active', name: 'is_active', systemMappingKey: 'is_active' },
          ],
        },
      };
      r.formRepo.findOne.mockResolvedValue(form);
      r.formRepo.save.mockImplementation(async (f: any) => f);

      const result = await service.findOne(createReq(r), 9);

      expect(r.formRepo.save).toHaveBeenCalledTimes(1);
      const fields = result.data.autosaveSchema.fields;
      expect(fields.map((f: any) => f.id)).toEqual(['fld_name', 'fld_description_departments', 'fld_is_active_departments']);
      expect(fields[1]).toMatchObject({
        label: 'Description',
        fieldTypeName: 'textarea',
        isRequired: false,
        isSystemField: true,
        systemMappingKey: 'description',
      });

      r.formRepo.save.mockClear();
      const again = await service.findOne(createReq(r), 9);
      expect(r.formRepo.save).not.toHaveBeenCalled();
      expect(
        again.data.autosaveSchema.fields.filter((f: any) => f.id === 'fld_description_departments'),
      ).toHaveLength(1);
    });
  });
  describe('create', () => {
    it('creates a form under a module', async () => {
      const r = repos();
      r.moduleRepo.findOne.mockResolvedValue({ id: 1, name: 'Users', slug: 'users' });
      r.formRepo.save.mockResolvedValue({ id: 10, moduleId: 1, name: 'Users Form', status: FormStatus.DRAFT });
      const req = createReq(r);

      const result = await service.create(req, { moduleId: 1, name: 'Users Form' });

      expect(result.success).toBe(true);
      expect(result.message).toBe('Form created successfully');
      expect(result.data.type).toBe('dynamic');
      expect(auditLogService.log).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when module not found', async () => {
      const r = repos();
      r.moduleRepo.findOne.mockResolvedValue(null);
      const req = createReq(r);

      await expect(service.create(req, { moduleId: 999, name: 'Test' })).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('updates form name', async () => {
      const r = repos();
      const form = { id: 1, name: 'Old Name', updatedBy: null };
      r.formRepo.findOne.mockResolvedValue(form);
      r.formRepo.save.mockResolvedValue({ ...form, name: 'New Name' });
      const req = createReq(r);

      const result = await service.update(req, 1, { name: 'New Name' });

      expect(result.success).toBe(true);
      expect(result.message).toBe('Form updated successfully');
      expect(auditLogService.log).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when form not found', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue(null);
      const req = createReq(r);

      await expect(service.update(req, 999, { name: 'Test' })).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove', () => {
    it('soft-deletes a form', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue({ id: 1, name: 'Form' });
      const req = createReq(r);

      const result = await service.remove(req, 1);

      expect(result.success).toBe(true);
      expect(result.message).toBe('Form deleted successfully');
      expect(result.deletedId).toBe(1);
      expect(r.formRepo.softDelete).toHaveBeenCalledWith({ id: 1 });
      expect(auditLogService.log).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when form not found', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue(null);
      const req = createReq(r);

      await expect(service.remove(req, 999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('saveSchema', () => {
    it('saves a schema and publishes by default', async () => {
      const r = repos();
      const form = {
        id: 1,
        moduleId: 1,
        status: FormStatus.DRAFT,
        autosaveSchema: null,
        updatedBy: null,
        module: { slug: 'users' },
      };
      r.formRepo.findOne.mockResolvedValue(form);
      r.formRepo.save.mockResolvedValue(form);
      const req = createReq(r);

      const result = await service.saveSchema(req, 1, {
        schema: { fields: [{ fieldKey: 'name', label: 'Name', name: 'name' }] },
      });

      expect(result.success).toBe(true);
      expect(result.message).toBe('Form schema saved successfully');
      expect(dynamicFieldsService.migrateDynamicDataKeysOnSchemaChange).toHaveBeenCalled();
    });

    it('saves as draft when markAsDraft is true', async () => {
      const r = repos();
      const form = {
        id: 1,
        moduleId: 1,
        status: FormStatus.PUBLISHED,
        autosaveSchema: null,
        updatedBy: null,
        module: { slug: 'users' },
      };
      r.formRepo.findOne.mockResolvedValue(form);
      r.formRepo.save.mockResolvedValue(form);
      const req = createReq(r);

      const result = await service.saveSchema(req, 1, {
        schema: { fields: [{ fieldKey: 'name', label: 'Name', name: 'name' }] },
        markAsDraft: true,
      });

      expect(result.success).toBe(true);
    });

    it('throws NotFoundException when form not found', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue(null);
      const req = createReq(r);

      await expect(service.saveSchema(req, 999, {
        schema: { fields: [] },
      })).rejects.toThrow(NotFoundException);
    });

    it('throws BadRequestException when schema is not an object', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue({ id: 1, module: { slug: 'users' } });
      const req = createReq(r);

      await expect(service.saveSchema(req, 1, {
        schema: 'invalid' as any,
      })).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when fields contain duplicates', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue({ id: 1, module: { slug: 'users' } });
      const req = createReq(r);

      await expect(service.saveSchema(req, 1, {
        schema: {
          fields: [
            { fieldKey: 'name', label: 'Name', name: 'name' },
            { fieldKey: 'name', label: 'Duplicate', name: 'name' },
          ],
        },
      })).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when field has no key or name', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue({ id: 1, module: { slug: 'users' } });
      const req = createReq(r);

      await expect(service.saveSchema(req, 1, {
        schema: { fields: [{ label: 'No Key' }] },
      })).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when field has no label', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue({ id: 1, module: { slug: 'users' } });
      const req = createReq(r);

      await expect(service.saveSchema(req, 1, {
        schema: { fields: [{ fieldKey: 'name', name: 'name' }] },
      })).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when validation has no ruleType', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue({ id: 1, module: { slug: 'users' } });
      const req = createReq(r);

      await expect(service.saveSchema(req, 1, {
        schema: {
          fields: [{
            fieldKey: 'name',
            label: 'Name',
            name: 'name',
            validations: [{ ruleType: '' }],
          }],
        },
      })).rejects.toThrow(BadRequestException);
    });
  });

  describe('publish', () => {
    it('creates a new version and sets status to PUBLISHED', async () => {
      const r = repos();
      const form = { id: 1, autosaveSchema: { fields: [] }, status: 'draft', updatedBy: null, module: { slug: 'users' } };
      r.formRepo.findOne.mockResolvedValue(form);
      r.formRepo.save.mockResolvedValue(form);
      r.versionRepo.findOne.mockResolvedValue(null);
      r.versionRepo.save.mockResolvedValue({ id: 1, versionNumber: 1 });
      const req = createReq(r);

      const result = await service.publish(req, 1);

      expect(result.success).toBe(true);
      expect(result.message).toBe('Form published successfully');
      expect(r.versionRepo.save).toHaveBeenCalled();
      expect(form.status).toBe(FormStatus.PUBLISHED);
      expect(auditLogService.log).toHaveBeenCalled();
    });

    it('increments version number from latest', async () => {
      const r = repos();
      const form = { id: 1, autosaveSchema: {}, status: 'draft', updatedBy: null, module: {} };
      r.formRepo.findOne.mockResolvedValue(form);
      r.formRepo.save.mockResolvedValue(form);
      r.versionRepo.findOne.mockResolvedValue({ versionNumber: 5 });
      r.versionRepo.save.mockResolvedValue({ id: 2, versionNumber: 6 });
      const req = createReq(r);

      await service.publish(req, 1);

      expect(r.versionRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ versionNumber: 6 }),
      );
    });

    it('deactivates previous active versions', async () => {
      const r = repos();
      const form = { id: 1, autosaveSchema: {}, status: 'draft', updatedBy: null, module: {} };
      r.formRepo.findOne.mockResolvedValue(form);
      r.formRepo.save.mockResolvedValue(form);
      r.versionRepo.findOne.mockResolvedValue(null);
      r.versionRepo.save.mockResolvedValue({});
      const req = createReq(r);

      await service.publish(req, 1);

      expect(r.versionRepo.update).toHaveBeenCalledWith(
        { formId: 1, isActive: true },
        expect.objectContaining({ isActive: false }),
      );
    });

    it('throws NotFoundException when form not found', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue(null);
      const req = createReq(r);

      await expect(service.publish(req, 999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('getModules', () => {
    it('returns active modules', async () => {
      const r = repos();
      r.moduleRepo.find.mockResolvedValue([{ slug: 'users', name: 'Users' }]);
      const req = createReq(r);

      const result = await service.getModules(req);

      expect(result.success).toBe(true);
      expect(result.count).toBe(1);
      expect(result.data[0].type).toBe('dynamic');
    });

    it('marks Timezones as a static lookup module for Select Module', async () => {
      const r = repos();
      r.moduleRepo.find.mockResolvedValue(
        FORM_BUILDER_MODULE_SEEDS.map((seed, index) => ({
          id: index + 1,
          slug: seed.slug,
          name: seed.name,
          isActive: true,
        })),
      );
      const req = createReq(r);

      const result = await service.getModules(req);
      const timezones = result.data.find((module: any) => module.slug === 'timezones');

      expect(timezones).toMatchObject({ slug: 'timezones', name: 'Timezones', type: 'static' });
    });
  });

  describe('error handling', () => {
    it('throws NotFoundException when findOne form not found', async () => {
      const r = repos();
      r.formRepo.findOne.mockResolvedValue(null);
      const req = createReq(r);

      await expect(service.findOne(req, 999)).rejects.toThrow(NotFoundException);
    });
  });
});
