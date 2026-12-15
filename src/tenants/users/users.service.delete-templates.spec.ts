import { ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MailService } from '../../mail/mail.service';
import {
  DataCollectionAssignment,
  DataCollectionTemplate,
} from '../data-collection/entities';
import { DynamicModule, Form, FormVersion } from '../form-builder/entities';
import { EntityDynamicData } from '../form-builder/entities/entity-dynamic-data.entity';
import { DynamicFieldsService } from '../form-builder/services';
import { JobPosition } from '../job-positions/entities';
import { Role } from '../role/entities';
import { User } from './entities';
import { UsersService } from './users.service';

describe('UsersService delete vs soft-deleted form templates', () => {
  let service: UsersService;
  const dynamicFieldsService = new DynamicFieldsService();
  const dataSourceMock = {
    getRepository: jest.fn().mockReturnValue({ target: User }),
  } as unknown as DataSource;
  const mailServiceMock = {
    sendTemplateMail: jest.fn().mockResolvedValue({ status: 'queued' }),
  } as unknown as MailService;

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

  function assignmentLinkQb(linkedCount: number) {
    return {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(linkedCount),
    };
  }

  function buildReq(options: {
    users: Array<{ id: number; isSystem?: boolean }>;
    linkedAssignmentCount?: number;
    templates?: Array<{ id: number; schema?: Record<string, unknown> }>;
  }) {
    const linkedAssignmentCount = options.linkedAssignmentCount ?? 0;
    const templates = options.templates ?? [];
    const assignmentQb = assignmentLinkQb(linkedAssignmentCount);

    const userRepo = {
      findOne: jest.fn().mockImplementation(async ({ where }: any) => {
        const id = where?.id;
        return options.users.find((user) => user.id === id) || null;
      }),
      findBy: jest.fn().mockResolvedValue(options.users),
      remove: jest.fn().mockResolvedValue(undefined),
    };

    const assignmentRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(assignmentQb),
    };

    const templateRepo = {
      find: jest.fn().mockResolvedValue(templates),
    };

    const repos = new Map<any, any>([
      [User, userRepo],
      [Role, { findOne: jest.fn() }],
      [DataCollectionAssignment, assignmentRepo],
      [DataCollectionTemplate, templateRepo],
      [DynamicModule, { findOne: jest.fn().mockResolvedValue({ id: 10, slug: 'users' }) }],
      [
        Form,
        {
          findOne: jest.fn().mockResolvedValue({
            id: 20,
            moduleId: 10,
            autosaveSchema: { fields: [] },
          }),
          save: jest.fn().mockImplementation((form) => Promise.resolve(form)),
        },
      ],
      [FormVersion, { findOne: jest.fn().mockResolvedValue({ id: 30, isActive: true }) }],
      [
        EntityDynamicData,
        {
          findOne: jest.fn().mockResolvedValue(null),
          delete: jest.fn().mockResolvedValue(undefined),
        },
      ],
    ]);

    return {
      req: {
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
      } as any,
      userRepo,
      assignmentRepo,
      assignmentQb,
      templateRepo,
    };
  }

  it('bulkDelete allows deletion when assignments only belong to soft-deleted templates', async () => {
    // Query filters template.deletedAt IS NULL, so soft-deleted links return count 0.
    const { req, userRepo, assignmentQb, templateRepo } = buildReq({
      users: [
        { id: 5, isSystem: false },
        { id: 6, isSystem: false },
      ],
      linkedAssignmentCount: 0,
      templates: [],
    });

    const result = await service.bulkDelete(req, [5, 6]);

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ deletedIds: [5, 6], count: 2 });
    expect(userRepo.remove).toHaveBeenCalled();
    expect(assignmentQb.innerJoin).toHaveBeenCalledWith('assignment.template', 'template');
    expect(assignmentQb.andWhere).toHaveBeenCalledWith('template.deletedAt IS NULL');
    expect(templateRepo.find).toHaveBeenCalled();
  });

  it('bulkDelete blocks when users are still linked to live form template assignments', async () => {
    const { req, userRepo, assignmentQb } = buildReq({
      users: [
        { id: 5, isSystem: false },
        { id: 6, isSystem: false },
      ],
      linkedAssignmentCount: 2,
      templates: [],
    });

    await expect(service.bulkDelete(req, [5, 6])).rejects.toBeInstanceOf(ConflictException);
    await expect(service.bulkDelete(req, [5, 6])).rejects.toThrow(
      /linked to the Form Templates/i,
    );
    expect(userRepo.remove).not.toHaveBeenCalled();
    expect(assignmentQb.andWhere).toHaveBeenCalledWith('template.deletedAt IS NULL');
  });

  it('bulkDelete blocks when live template schema still references the users', async () => {
    const { req, userRepo } = buildReq({
      users: [
        { id: 5, isSystem: false },
        { id: 6, isSystem: false },
      ],
      linkedAssignmentCount: 0,
      templates: [
        {
          id: 1,
          schema: {
            assign: { users: [5, 6] },
          },
        },
      ],
    });

    await expect(service.bulkDelete(req, [5, 6])).rejects.toBeInstanceOf(ConflictException);
    expect(userRepo.remove).not.toHaveBeenCalled();
  });

  it('delete allows removal when only soft-deleted template assignments remain', async () => {
    const { req, userRepo, assignmentQb } = buildReq({
      users: [{ id: 5, isSystem: false }],
      linkedAssignmentCount: 0,
      templates: [],
    });

    const result = await service.delete(req, 5);

    expect(result.success).toBe(true);
    expect(userRepo.remove).toHaveBeenCalled();
    expect(assignmentQb.innerJoin).toHaveBeenCalledWith('assignment.template', 'template');
    expect(assignmentQb.andWhere).toHaveBeenCalledWith('template.deletedAt IS NULL');
  });
});
