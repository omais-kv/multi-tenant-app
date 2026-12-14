import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Department } from '../departments/entities';
import { DataCollectionTemplate } from '../data-collection/entities';
import { PermissionSessionSyncService } from '../auth/permission-session-sync.service';
import { User } from '../users/entities';
import { JobPosition } from './entities';
import { JobPositionsService } from './job-positions.service';

describe('JobPositionsService department link', () => {
  let service: JobPositionsService;
  const syncMock = { syncUsers: jest.fn() } as unknown as PermissionSessionSyncService;
  const dataSourceMock = {
    getRepository: jest.fn().mockReturnValue({ target: JobPosition }),
  } as unknown as DataSource;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new JobPositionsService(dataSourceMock, syncMock);
  });

  const kitchen = { id: 1, name: 'Kitchen', isActive: true, createdBy: 1, updatedBy: 1 };
  const closed = { id: 2, name: 'Closed Dept', isActive: false };

  function emptyPeopleCountQb() {
    return {
      innerJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([]),
    };
  }

  function buildReq(jobPositionRepo: any, departments: any[]) {
    const departmentRepo = {
      findOne: jest.fn().mockImplementation(async ({ where }: any) => departments.find((d) => d.id === where.id) ?? null),
    };
    const userRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(emptyPeopleCountQb()),
    };
    const templateRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    const repos = new Map<any, any>([
      [JobPosition, jobPositionRepo],
      [Department, departmentRepo],
      [User, userRepo],
      [DataCollectionTemplate, templateRepo],
    ]);
    return {
      tenantConnection: {
        options: { database: 'tenant_brian' },
        getRepository: (entity: any) => repos.get(entity),
        manager: { getRepository: () => ({ find: jest.fn().mockResolvedValue([]) }) },
      },
    } as any;
  }

  describe('create', () => {
    it('saves departmentId and returns the department summary', async () => {
      const jobPositionRepo = {
        findOne: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            id: 10,
            name: 'Chef',
            description: null,
            departmentId: 1,
            department: kitchen,
            permissions: [],
          }),
        create: jest.fn().mockImplementation((payload) => ({ ...payload })),
        save: jest.fn().mockImplementation(async (payload) => ({ id: 10, ...payload })),
        manager: { getRepository: () => ({ find: jest.fn().mockResolvedValue([]) }) },
      };
      const req = buildReq(jobPositionRepo, [kitchen]);
      jest.spyOn(service as any, 'getRepo').mockReturnValue(jobPositionRepo);

      const result = await service.create(req, { name: 'Chef', departmentId: 1 });

      expect(jobPositionRepo.create).toHaveBeenCalledWith(expect.objectContaining({ departmentId: 1 }));
      expect(jobPositionRepo.findOne).toHaveBeenLastCalledWith(
        expect.objectContaining({ relations: ['permissions', 'department'] }),
      );
      expect(result.data.departmentId).toBe(1);
      expect(result.data.department).toEqual({ id: 1, name: 'Kitchen', is_active: true });
      expect(result.data.people_count).toBe(0);
      expect(result.data.forms_assigned_count).toBe(0);
    });

    it('works without a department (stays null)', async () => {
      const jobPositionRepo = {
        findOne: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 11, name: 'Driver', departmentId: null, department: null, permissions: [] }),
        create: jest.fn().mockImplementation((payload) => ({ ...payload })),
        save: jest.fn().mockImplementation(async (payload) => ({ id: 11, ...payload })),
      };
      const req = buildReq(jobPositionRepo, []);
      jest.spyOn(service as any, 'getRepo').mockReturnValue(jobPositionRepo);

      const result = await service.create(req, { name: 'Driver' });

      expect(jobPositionRepo.create).toHaveBeenCalledWith(expect.objectContaining({ departmentId: null }));
      expect(result.data.department).toBeNull();
    });

    it('rejects an unknown or inactive department with 400', async () => {
      const jobPositionRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
        save: jest.fn(),
      };
      const req = buildReq(jobPositionRepo, [kitchen, closed]);
      jest.spyOn(service as any, 'getRepo').mockReturnValue(jobPositionRepo);

      await expect(service.create(req, { name: 'Chef', departmentId: 99 })).rejects.toThrow(/does not exist/);
      await expect(service.create(req, { name: 'Chef', departmentId: 2 })).rejects.toThrow(/inactive/);
      await expect(service.create(req, { name: 'Chef', departmentId: 2 })).rejects.toBeInstanceOf(BadRequestException);
      expect(jobPositionRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    const existing = (departmentId: number | null) => ({
      id: 10,
      name: 'Chef',
      description: null,
      departmentId,
      permissions: [],
    });

    function updateRepo(current: number | null) {
      return {
        findOne: jest
          .fn()
          .mockResolvedValueOnce(existing(current))
          .mockImplementation(async () => ({ id: 10, name: 'Chef', permissions: [], department: kitchen })),
        save: jest.fn().mockImplementation(async (payload) => payload),
      };
    }

    it('changes the department to an active one', async () => {
      const jobPositionRepo = updateRepo(null);
      const req = buildReq(jobPositionRepo, [kitchen]);
      jest.spyOn(service as any, 'getRepo').mockReturnValue(jobPositionRepo);

      const result = await service.update(req, 10, { departmentId: 1 });

      expect(jobPositionRepo.save).toHaveBeenCalledWith(expect.objectContaining({ departmentId: 1 }));
      expect(result.data.department).toEqual({ id: 1, name: 'Kitchen', is_active: true });
    });

    it('clears the department when departmentId is null', async () => {
      const jobPositionRepo = updateRepo(1);
      const req = buildReq(jobPositionRepo, [kitchen]);
      jest.spyOn(service as any, 'getRepo').mockReturnValue(jobPositionRepo);

      await service.update(req, 10, { departmentId: null });

      expect(jobPositionRepo.save).toHaveBeenCalledWith(expect.objectContaining({ departmentId: null }));
    });

    it('does not touch the department when departmentId is not sent', async () => {
      const jobPositionRepo = updateRepo(1);
      const req = buildReq(jobPositionRepo, [kitchen]);
      jest.spyOn(service as any, 'getRepo').mockReturnValue(jobPositionRepo);

      await service.update(req, 10, { description: 'New text' });

      expect(jobPositionRepo.save).toHaveBeenCalledWith(expect.objectContaining({ departmentId: 1 }));
    });

    it('rejects newly assigning an inactive department but keeps an already-assigned inactive one', async () => {
      const blockedRepo = updateRepo(1);
      jest.spyOn(service as any, 'getRepo').mockReturnValue(blockedRepo);
      await expect(service.update(buildReq(blockedRepo, [kitchen, closed]), 10, { departmentId: 2 })).rejects.toThrow(
        /inactive/,
      );
      expect(blockedRepo.save).not.toHaveBeenCalled();

      const keepRepo = updateRepo(2);
      jest.spyOn(service as any, 'getRepo').mockReturnValue(keepRepo);
      await service.update(buildReq(keepRepo, [kitchen, closed]), 10, { departmentId: 2 });
      expect(keepRepo.save).toHaveBeenCalledWith(expect.objectContaining({ departmentId: 2 }));
    });
  });

  describe('search', () => {
    it('joins the department and filters by departmentId', async () => {
      const qb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          { id: 10, name: 'Chef', departmentId: 1, department: kitchen, permissions: [] },
        ]),
      };
      const jobPositionRepo = { createQueryBuilder: jest.fn().mockReturnValue(qb) };
      jest.spyOn(service as any, 'getRepo').mockReturnValue(jobPositionRepo);

      const result = await service.search(buildReq(jobPositionRepo, [kitchen]), 15, { departmentId: 1 });

      expect(qb.leftJoinAndSelect).toHaveBeenCalledWith('jobPosition.department', 'department');
      expect(qb.andWhere).toHaveBeenCalledWith('jobPosition.departmentId = :departmentId', { departmentId: 1 });
      expect(result.data[0].department).toEqual({ id: 1, name: 'Kitchen', is_active: true });
      expect(result.data[0].people_count).toBe(0);
      expect(result.data[0].forms_assigned_count).toBe(0);
    });

    it('returns empty when no filters are provided (e.g. unrecognized query keys)', async () => {
      const jobPositionRepo = { createQueryBuilder: jest.fn() };
      jest.spyOn(service as any, 'getRepo').mockReturnValue(jobPositionRepo);

      const result = await service.search(buildReq(jobPositionRepo, [kitchen]), 500, {});

      expect(jobPositionRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(result).toEqual({
        success: true,
        tenant: 'tenant_brian',
        count: 0,
        data: [],
      });
    });
  });

  describe('listing counts', () => {
    it('attaches people_count and forms_assigned_count on search results', async () => {
      const qb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          { id: 10, name: 'Chef', departmentId: 1, department: kitchen, permissions: [] },
          { id: 11, name: 'Helper', departmentId: null, department: null, permissions: [] },
        ]),
      };
      const jobPositionRepo = { createQueryBuilder: jest.fn().mockReturnValue(qb) };
      jest.spyOn(service as any, 'getRepo').mockReturnValue(jobPositionRepo);

      const peopleQb = emptyPeopleCountQb();
      peopleQb.getRawMany.mockResolvedValue([{ jobPositionId: 10, count: '2' }]);
      const userRepo = { createQueryBuilder: jest.fn().mockReturnValue(peopleQb) };
      const templateRepo = {
        find: jest.fn().mockResolvedValue([
          { id: 1, schema: { assign: { jobPosition: [10] } } },
          { id: 2, schema: { assign: { jobPosition: [10, 11] } } },
          { id: 3, schema: { assign: { users: [1], jobPosition: null } } },
        ]),
      };

      const req = {
        tenantConnection: {
          options: { database: 'tenant_brian' },
          getRepository: (entity: any) => {
            if (entity === User) return userRepo;
            if (entity === DataCollectionTemplate) return templateRepo;
            return jobPositionRepo;
          },
        },
      } as any;

      const result = await service.search(req, 15, { name: 'Chef' });

      expect(result.data[0]).toMatchObject({ id: 10, people_count: 2, forms_assigned_count: 2 });
      expect(result.data[1]).toMatchObject({ id: 11, people_count: 0, forms_assigned_count: 1 });
    });
  });
});