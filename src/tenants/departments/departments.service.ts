import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { TenantAbstractService } from '../../common/abstract';
import { DynamicFieldsService, DynamicSchemaContext } from '../form-builder/services';
import { Department } from './entities';
import { DEPARTMENT_DESCRIPTION_MAX_LENGTH } from './dto';
import { JobPosition } from '../job-positions/entities';

@Injectable()
export class DepartmentsService extends TenantAbstractService<Department> {
  private readonly moduleSlug = 'departments';

  private readonly fallbackSystemFieldKeys = new Set([
    'id',
    'name',
    'description',
    'is_active',
    'created_at',
    'updated_at',
    'created_by',
    'updated_by',
  ]);

  private readonly relationFieldAliases: Record<string, string> = {
    isActive: 'is_active',
  };

  private readonly ignoredPayloadKeys = new Set([
    'id',
    'createdBy',
    'updatedBy',
    'created_by',
    'updated_by',
    'created_at',
    'updated_at',
    'job_position_count',
    'limit',
  ]);

  constructor(
    private readonly dataSource: DataSource,
    private readonly dynamicFields: DynamicFieldsService,
  ) {
    super(dataSource.getRepository(Department));
  }

  protected getRepo(req: any): Repository<Department> {
    return super.getRepo(req);
  }

  private getActorId(req: any): number | null {
    const candidate = req?.user?.id ?? req?.user?.sub ?? req?.user?.userId ?? null;
    if (candidate === null || candidate === undefined) return null;
    const actorId = Number(candidate);
    return Number.isFinite(actorId) ? actorId : null;
  }

  private getContext(req: any): Promise<DynamicSchemaContext> {
    return this.dynamicFields.getSchemaContext(req, this.moduleSlug, {
      fallbackSystemFieldKeys: this.fallbackSystemFieldKeys,
      relationFieldAliases: this.relationFieldAliases,
    });
  }

  private isEmptyRequiredValue(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    return false;
  }

  private assertCreatePayloadRequiredFields(
    payload: Record<string, any>,
    requiredFieldKeys: Set<string>,
    context: DynamicSchemaContext,
    fieldLabels: Map<string, string> = new Map(),
  ): void {
    // Department Name is always required, even if the form-builder schema is missing or edited.
    const requiredKeys = new Set(requiredFieldKeys);
    requiredKeys.add('name');
    if (!fieldLabels.has('name')) {
      fieldLabels = new Map(fieldLabels).set('name', 'Department Name');
    }

    const missing = Array.from(requiredKeys).filter((key) => {
      const storageKey = this.dynamicFields.resolvePayloadCanonicalKey(
        context,
        context.aliasToCanonicalMap,
        key,
      );
      const value = payload[storageKey] ?? payload[key];
      return this.isEmptyRequiredValue(value);
    });

    if (!missing.length) return;

    throw new BadRequestException({
      message: missing.map((key) => `${fieldLabels.get(key) || key} is required.`),
      error: 'Bad Request',
      statusCode: 400,
      fields: missing.reduce(
        (acc, key) => ({
          ...acc,
          [key]: `${fieldLabels.get(key) || key} is required.`,
        }),
        {} as Record<string, string>,
      ),
    });
  }

  /**
   * Description is optional: undefined is never passed here. Null, non-strings that are not
   * acceptable, and blank strings clear it; strings are trimmed. Throws 400 for non-text or too-long values.
   */
  private normalizeDescription(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'string') {
      throw new BadRequestException({
        message: ['Description must be text.'],
        error: 'Bad Request',
        statusCode: 400,
        fields: { description: 'Description must be text.' },
      });
    }
    const trimmed = value.trim();
    if (trimmed.length > DEPARTMENT_DESCRIPTION_MAX_LENGTH) {
      const message = `Description must not exceed ${DEPARTMENT_DESCRIPTION_MAX_LENGTH} characters.`;
      throw new BadRequestException({
        message: [message],
        error: 'Bad Request',
        statusCode: 400,
        fields: { description: message },
      });
    }
    return trimmed || null;
  }

  private applyStaticPayloadToDepartment(
    department: Department,
    staticPayload: Record<string, any>,
    isCreate: boolean,
  ): void {
    if (
      staticPayload.name !== undefined &&
      (isCreate || this.dynamicFields.hasPresentValue(staticPayload.name))
    ) {
      department.name = String(staticPayload.name ?? '').trim();
    }

    // Description: optional; only changes when sent. Empty string / null clears it.
    if (staticPayload.description !== undefined) {
      department.description = this.normalizeDescription(staticPayload.description);
    } else if (isCreate) {
      department.description = null;
    }

    // Active flag: new departments default to active; updates only change it when sent.
    const isActive = this.dynamicFields.parseBooleanFlag(staticPayload.is_active);
    if (isActive !== undefined) {
      department.isActive = isActive;
    } else if (isCreate) {
      department.isActive = true;
    }
  }

  /** Throws 409 when another department already uses this name (case-insensitive). */
  private async assertNameAvailable(
    repo: Repository<Department>,
    name: string,
    excludeId?: number,
  ): Promise<void> {
    const qb = repo.createQueryBuilder('department').where('LOWER(department.name) = LOWER(:name)', { name });
    if (excludeId !== undefined) {
      qb.andWhere('department.id != :excludeId', { excludeId });
    }
    const existing = await qb.getOne();
    if (existing) {
      throw new ConflictException('A department with this name already exists.');
    }
  }

  private async countJobPositionsByDepartment(req: any, departmentIds: number[]): Promise<Map<number, number>> {
    const counts = new Map<number, number>();
    if (!departmentIds.length) return counts;

    const rows = await (req.tenantConnection.getRepository(JobPosition) as Repository<JobPosition>)
      .createQueryBuilder('jobPosition')
      .select('jobPosition.departmentId', 'departmentId')
      .addSelect('COUNT(*)', 'count')
      .where('jobPosition.departmentId IN (:...departmentIds)', { departmentIds })
      .groupBy('jobPosition.departmentId')
      .getRawMany();

    for (const row of rows) {
      counts.set(Number(row.departmentId), Number(row.count));
    }
    return counts;
  }

  private buildDepartmentResponse(
    department: Department,
    dynamicData: Record<string, any>,
    context: DynamicSchemaContext,
    jobPositionCount = 0,
  ): Record<string, any> {
    return this.dynamicFields.buildResponse(
      context,
      { name: department.name, description: department.description ?? null, is_active: department.isActive ?? true },
      dynamicData,
      {
        id: department.id,
        // Dropdown optionSource uses labelKey: 'name' (e.g. Job Position → Department).
        name: department.name,
        // Flat description (null when not set) for listings and lookups.
        description: department.description ?? null,
        // Flat flag so dropdown/lookup consumers can hide inactive records client-side.
        is_active: department.isActive ?? true,
        job_position_count: jobPositionCount,
        created_by: department.createdBy,
        updated_by: department.updatedBy,
        created_at: department.createdAt,
        updated_at: department.updatedAt,
      },
    );
  }

  async create(req: any, body: Record<string, any>): Promise<any> {
    try {
      const context = await this.getContext(req);
      const repo = this.getRepo(req);
      const actor = this.getActorId(req);

      const normalized = this.dynamicFields.resolvePayloadAliases(body, context.aliasToCanonicalMap, context);
      this.assertCreatePayloadRequiredFields(
        normalized,
        context.requiredFieldKeys,
        context,
        context.fieldLabels,
      );

      let { staticPayload, dynamicPayload } = this.dynamicFields.splitPayload(
        normalized,
        context.systemFieldKeys,
        this.ignoredPayloadKeys,
      );
      ({ staticPayload, dynamicPayload } = this.dynamicFields.promoteDynamicSystemFields(
        staticPayload,
        dynamicPayload,
        context.aliasToCanonicalMap,
        context.systemFieldKeys,
        context,
      ));

      const entity = repo.create({
        createdBy: this.coerceId(body.createdBy) ?? actor,
        updatedBy: this.coerceId(body.updatedBy) ?? actor,
      });
      this.applyStaticPayloadToDepartment(entity, staticPayload, true);
      if (!entity.name) {
        throw new BadRequestException({
          message: ['Department Name is required.'],
          error: 'Bad Request',
          statusCode: 400,
          fields: { name: 'Department Name is required.' },
        });
      }
      await this.assertNameAvailable(repo, entity.name);
      const saved = await repo.save(entity);

      await this.dynamicFields.upsertDynamicRow(
        req,
        context.moduleId,
        saved.id,
        context.activeVersionId,
        dynamicPayload,
        actor,
        context,
      );

      const dynamicData = await this.dynamicFields.loadDynamicRow(req, context.moduleId, saved.id, context);

      return {
        success: true,
        message: 'Department created successfully',
        tenant: req.tenantConnection.options.database,
        data: this.buildDepartmentResponse(saved, dynamicData, context),
      };
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ConflictException) throw error;
      console.error('Department creation failed:', error);
      this.handlePersistenceError(error, `Failed to create department: ${(error as Error).message}`);
    }
  }

  async update(req: any, id: number, body: Record<string, any>): Promise<any> {
    try {
      const context = await this.getContext(req);
      const repo = this.getRepo(req);
      const actor = this.getActorId(req);

      const entity = await repo.findOne({ where: { id } as any });
      if (!entity) {
        throw new NotFoundException(`Department with ID ${id} not found`);
      }

      const normalized = this.dynamicFields.resolvePayloadAliases(body, context.aliasToCanonicalMap, context);
      let { staticPayload, dynamicPayload } = this.dynamicFields.splitPayload(
        normalized,
        context.systemFieldKeys,
        this.ignoredPayloadKeys,
      );
      ({ staticPayload, dynamicPayload } = this.dynamicFields.promoteDynamicSystemFields(
        staticPayload,
        dynamicPayload,
        context.aliasToCanonicalMap,
        context.systemFieldKeys,
        context,
      ));

      // A name that is sent must not be blank (an omitted name keeps the current one).
      if (staticPayload.name !== undefined && String(staticPayload.name ?? '').trim() === '') {
        throw new BadRequestException({
          message: ['Department Name is required.'],
          error: 'Bad Request',
          statusCode: 400,
          fields: { name: 'Department Name is required.' },
        });
      }

      const previousName = entity.name;
      this.applyStaticPayloadToDepartment(entity, staticPayload, false);
      if (!entity.name) {
        throw new BadRequestException({
          message: ['Department Name is required.'],
          error: 'Bad Request',
          statusCode: 400,
          fields: { name: 'Department Name is required.' },
        });
      }
      if (entity.name.toLowerCase() !== previousName.toLowerCase()) {
        await this.assertNameAvailable(repo, entity.name, id);
      }
      const updatedBy = this.coerceId(body.updatedBy) ?? actor;
      if (updatedBy !== null) entity.updatedBy = updatedBy;

      const saved = await repo.save(entity);

      if (Object.keys(dynamicPayload).length) {
        const existing = await this.dynamicFields.loadDynamicRow(req, context.moduleId, saved.id, context);
        await this.dynamicFields.upsertDynamicRow(
          req,
          context.moduleId,
          saved.id,
          context.activeVersionId,
          { ...existing, ...dynamicPayload },
          actor,
          context,
        );
      }

      const dynamicData = await this.dynamicFields.loadDynamicRow(req, context.moduleId, saved.id, context);
      const counts = await this.countJobPositionsByDepartment(req, [saved.id]);

      return {
        success: true,
        message: 'Department updated successfully',
        tenant: req.tenantConnection.options.database,
        data: this.buildDepartmentResponse(saved, dynamicData, context, counts.get(saved.id) || 0),
      };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof BadRequestException ||
        error instanceof ConflictException
      ) {
        throw error;
      }
      console.error('Department update failed:', error);
      this.handlePersistenceError(error, `Failed to update department: ${(error as Error).message}`);
    }
  }

  async paginate(
    req: any,
    page = 1,
    relations: string[] = [],
    limit?: number,
    filters: { search?: string; is_active?: string | boolean } = {},
  ): Promise<any> {
    try {
      const repo = this.getRepo(req);
      const parsedLimit = limit !== undefined ? Number(limit) : undefined;
      const currentPage = Math.max(Number(page) || 1, 1);

      const qb = repo.createQueryBuilder('department');

      const search = typeof filters?.search === 'string' ? filters.search.trim() : '';
      if (search) {
        qb.andWhere('(department.name ILIKE :search OR department.description ILIKE :search)', {
          search: `%${search}%`,
        });
      }

      const activeFilter = this.dynamicFields.parseBooleanFlag(filters?.is_active);
      if (activeFilter !== undefined) {
        qb.andWhere('department.isActive = :isActive', { isActive: activeFilter });
      }

      qb.orderBy('department.id', 'DESC');

      let take: number | undefined;
      if (parsedLimit && parsedLimit > 0) {
        take = Math.min(Math.max(parsedLimit, 1), 100);
        qb.take(take).skip((currentPage - 1) * take);
      }

      const [data, total] = await qb.getManyAndCount();
      const context = await this.getContext(req);
      const ids = data.map((department) => department.id);
      const dynamicRows = await this.dynamicFields.loadDynamicRows(req, context.moduleId, ids, context);
      const counts = await this.countJobPositionsByDepartment(req, ids);

      return {
        success: true,
        tenant: req.tenantConnection.options.database,
        meta: {
          total,
          page: currentPage,
          lastPage: take ? Math.ceil(total / take) || 1 : 1,
        },
        data: data.map((department) =>
          this.buildDepartmentResponse(
            department,
            dynamicRows.get(department.id) || {},
            context,
            counts.get(department.id) || 0,
          ),
        ),
      };
    } catch (error) {
      console.error('Department pagination failed:', error);
      throw new InternalServerErrorException('Failed to paginate departments');
    }
  }

  async findOne(req: any, id: number): Promise<any> {
    try {
      const repo = this.getRepo(req);
      const entity = await repo.findOne({ where: { id } as any });
      if (!entity) {
        throw new NotFoundException(`Department with ID ${id} not found`);
      }

      const context = await this.getContext(req);
      const dynamicData = await this.dynamicFields.loadDynamicRow(req, context.moduleId, entity.id, context);
      const counts = await this.countJobPositionsByDepartment(req, [entity.id]);

      return {
        success: true,
        tenant: req.tenantConnection.options.database,
        data: this.buildDepartmentResponse(entity, dynamicData, context, counts.get(entity.id) || 0),
      };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      console.error('Department findOne failed:', error);
      throw new InternalServerErrorException('Failed to retrieve department');
    }
  }

  async search(req: any, limit = 15, filters?: Record<string, any>): Promise<any> {
    try {
      const repo = this.getRepo(req);
      const parsedLimit = Number(limit);
      const take = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 50) : 15;

      const rawFilters = Object.entries(filters || {}).reduce((acc, [key, value]) => {
        const normalizedKey = String(key || '').trim();
        if (!normalizedKey || this.ignoredPayloadKeys.has(normalizedKey)) return acc;
        const normalizedValue =
          typeof value === 'string' ? value.trim() : value === undefined || value === null ? '' : String(value);
        if (!normalizedValue) return acc;
        acc[normalizedKey] = normalizedValue;
        return acc;
      }, {} as Record<string, string>);

      if (!Object.keys(rawFilters).length) {
        return { success: true, tenant: req.tenantConnection.options.database, count: 0, data: [] };
      }

      const context = await this.getContext(req);
      const qb = repo.createQueryBuilder('department');

      const trueDynamicFilters: Record<string, string> = {};
      for (const [key, value] of Object.entries(rawFilters)) {
        const canonicalKey = this.dynamicFields.resolveCanonicalKey(context, key);
        if (canonicalKey === 'name') {
          // Name search also matches the Description.
          qb.andWhere('(department.name ILIKE :name OR department.description ILIKE :name)', { name: `%${value}%` });
        } else if (canonicalKey === 'description') {
          qb.andWhere('department.description ILIKE :description', { description: `%${value}%` });
        } else if (canonicalKey === 'is_active') {
          const isActive = this.dynamicFields.parseBooleanFlag(value);
          if (isActive !== undefined) {
            qb.andWhere('department.isActive = :isActive', { isActive });
          }
        } else {
          trueDynamicFilters[key] = value;
        }
      }

      const matchedIds = await this.dynamicFields.findDynamicMatchedIds(req, context, trueDynamicFilters);
      if (matchedIds !== null) {
        if (!matchedIds.length) {
          return { success: true, tenant: req.tenantConnection.options.database, count: 0, data: [] };
        }
        qb.andWhere('department.id IN (:...dynamicIds)', { dynamicIds: matchedIds });
      }

      const departments = await qb.orderBy('department.id', 'DESC').take(take).getMany();
      const ids = departments.map((department) => department.id);
      const dynamicRows = await this.dynamicFields.loadDynamicRows(req, context.moduleId, ids, context);
      const counts = await this.countJobPositionsByDepartment(req, ids);

      const data = departments.map((department) =>
        this.buildDepartmentResponse(
          department,
          dynamicRows.get(department.id) || {},
          context,
          counts.get(department.id) || 0,
        ),
      );

      return {
        success: true,
        tenant: req.tenantConnection.options.database,
        count: data.length,
        data,
      };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Department search failed:', error);
      throw new InternalServerErrorException(`Failed to search departments: ${(error as Error).message}`);
    }
  }

  /** Departments cannot be removed while job positions still reference them (409). */
  private async assertNoLinkedJobPositions(req: any, departmentIds: number[]): Promise<void> {
    const counts = await this.countJobPositionsByDepartment(req, departmentIds);
    if (!counts.size) return;
    throw new ConflictException(
      departmentIds.length === 1
        ? 'This department cannot be deleted because it is linked to job positions. Please remove this department from job positions first.'
        : 'These departments cannot be deleted because they are linked to job positions. Please remove the departments from job positions first.',
    );
  }

  async delete(req: any, id: number): Promise<any> {
    await this.assertNoLinkedJobPositions(req, [id]);
    const context = await this.getContext(req);
    const result = await super.delete(req, id);
    await this.dynamicFields.deleteDynamicRow(req, context.moduleId, id);
    return result;
  }

  async bulkDelete(req: any, ids: number[]): Promise<any> {
    const uniqueIds = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isFinite(id)))];
    await this.assertNoLinkedJobPositions(req, uniqueIds);
    const context = await this.getContext(req);
    const result = await super.bulkDelete(req, ids);
    for (const id of result.data.deletedIds as number[]) {
      await this.dynamicFields.deleteDynamicRow(req, context.moduleId, id);
    }
    return result;
  }

  private coerceId(value: unknown): number | null {
    if (value === undefined || value === null || value === '') return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }
}