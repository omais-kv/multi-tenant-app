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
import { Category } from './entities';
import { CATEGORY_DESCRIPTION_MAX_LENGTH } from './dto';
import { Item } from '../items/entities';

@Injectable()
export class CategoriesService extends TenantAbstractService<Category> {
  private readonly moduleSlug = 'categories';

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
    'item_count',
    'limit',
  ]);

  constructor(
    private readonly dataSource: DataSource,
    private readonly dynamicFields: DynamicFieldsService,
  ) {
    super(dataSource.getRepository(Category));
  }

  protected getRepo(req: any): Repository<Category> {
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
    // Category Name is always required, even if the form-builder schema is missing or edited.
    const requiredKeys = new Set(requiredFieldKeys);
    requiredKeys.add('name');
    if (!fieldLabels.has('name')) {
      fieldLabels = new Map(fieldLabels).set('name', 'Category Name');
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
    if (trimmed.length > CATEGORY_DESCRIPTION_MAX_LENGTH) {
      const message = `Description must not exceed ${CATEGORY_DESCRIPTION_MAX_LENGTH} characters.`;
      throw new BadRequestException({
        message: [message],
        error: 'Bad Request',
        statusCode: 400,
        fields: { description: message },
      });
    }
    return trimmed || null;
  }

  private applyStaticPayloadToCategory(
    category: Category,
    staticPayload: Record<string, any>,
    isCreate: boolean,
  ): void {
    if (
      staticPayload.name !== undefined &&
      (isCreate || this.dynamicFields.hasPresentValue(staticPayload.name))
    ) {
      category.name = String(staticPayload.name ?? '').trim();
    }

    // Description: optional; only changes when sent. Empty string / null clears it.
    if (staticPayload.description !== undefined) {
      category.description = this.normalizeDescription(staticPayload.description);
    } else if (isCreate) {
      category.description = null;
    }

    // Active flag: new categories default to active; updates only change it when sent.
    const isActive = this.dynamicFields.parseBooleanFlag(staticPayload.is_active);
    if (isActive !== undefined) {
      category.isActive = isActive;
    } else if (isCreate) {
      category.isActive = true;
    }
  }

  /** Throws 409 when another category already uses this name (case-insensitive). */
  private async assertNameAvailable(
    repo: Repository<Category>,
    name: string,
    excludeId?: number,
  ): Promise<void> {
    const qb = repo.createQueryBuilder('category').where('LOWER(category.name) = LOWER(:name)', { name });
    if (excludeId !== undefined) {
      qb.andWhere('category.id != :excludeId', { excludeId });
    }
    const existing = await qb.getOne();
    if (existing) {
      throw new ConflictException('A category with this name already exists.');
    }
  }

  private async countItemsByCategory(req: any, categoryIds: number[]): Promise<Map<number, number>> {
    const counts = new Map<number, number>();
    if (!categoryIds.length) return counts;

    const rows = await (req.tenantConnection.getRepository(Item) as Repository<Item>)
      .createQueryBuilder('item')
      .select('item.categoryId', 'categoryId')
      .addSelect('COUNT(*)', 'count')
      .where('item.categoryId IN (:...categoryIds)', { categoryIds })
      .groupBy('item.categoryId')
      .getRawMany();

    for (const row of rows) {
      counts.set(Number(row.categoryId), Number(row.count));
    }
    return counts;
  }

  private buildCategoryResponse(
    category: Category,
    dynamicData: Record<string, any>,
    context: DynamicSchemaContext,
    itemCount = 0,
  ): Record<string, any> {
    return this.dynamicFields.buildResponse(
      context,
      { name: category.name, description: category.description ?? null, is_active: category.isActive ?? true },
      dynamicData,
      {
        id: category.id,
        // Dropdown optionSource uses labelKey: 'name' (e.g. Item → Category).
        name: category.name,
        // Flat description (null when not set) for listings and lookups.
        description: category.description ?? null,
        // Flat flag so dropdown/lookup consumers can hide inactive records client-side.
        is_active: category.isActive ?? true,
        item_count: itemCount,
        created_by: category.createdBy,
        updated_by: category.updatedBy,
        created_at: category.createdAt,
        updated_at: category.updatedAt,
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
      this.applyStaticPayloadToCategory(entity, staticPayload, true);
      if (!entity.name) {
        throw new BadRequestException({
          message: ['Category Name is required.'],
          error: 'Bad Request',
          statusCode: 400,
          fields: { name: 'Category Name is required.' },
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
        message: 'Category created successfully',
        tenant: req.tenantConnection.options.database,
        data: this.buildCategoryResponse(saved, dynamicData, context),
      };
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ConflictException) throw error;
      console.error('Category creation failed:', error);
      this.handlePersistenceError(error, `Failed to create category: ${(error as Error).message}`);
    }
  }

  async update(req: any, id: number, body: Record<string, any>): Promise<any> {
    try {
      const context = await this.getContext(req);
      const repo = this.getRepo(req);
      const actor = this.getActorId(req);

      const entity = await repo.findOne({ where: { id } as any });
      if (!entity) {
        throw new NotFoundException(`Category with ID ${id} not found`);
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
          message: ['Category Name is required.'],
          error: 'Bad Request',
          statusCode: 400,
          fields: { name: 'Category Name is required.' },
        });
      }

      const previousName = entity.name;
      this.applyStaticPayloadToCategory(entity, staticPayload, false);
      if (!entity.name) {
        throw new BadRequestException({
          message: ['Category Name is required.'],
          error: 'Bad Request',
          statusCode: 400,
          fields: { name: 'Category Name is required.' },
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
      const counts = await this.countItemsByCategory(req, [saved.id]);

      return {
        success: true,
        message: 'Category updated successfully',
        tenant: req.tenantConnection.options.database,
        data: this.buildCategoryResponse(saved, dynamicData, context, counts.get(saved.id) || 0),
      };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof BadRequestException ||
        error instanceof ConflictException
      ) {
        throw error;
      }
      console.error('Category update failed:', error);
      this.handlePersistenceError(error, `Failed to update category: ${(error as Error).message}`);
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

      const qb = repo.createQueryBuilder('category');

      const search = typeof filters?.search === 'string' ? filters.search.trim() : '';
      if (search) {
        qb.andWhere('(category.name ILIKE :search OR category.description ILIKE :search)', {
          search: `%${search}%`,
        });
      }

      const activeFilter = this.dynamicFields.parseBooleanFlag(filters?.is_active);
      if (activeFilter !== undefined) {
        qb.andWhere('category.isActive = :isActive', { isActive: activeFilter });
      }

      qb.orderBy('category.id', 'DESC');

      let take: number | undefined;
      if (parsedLimit && parsedLimit > 0) {
        take = Math.min(Math.max(parsedLimit, 1), 100);
        qb.take(take).skip((currentPage - 1) * take);
      }

      const [data, total] = await qb.getManyAndCount();
      const context = await this.getContext(req);
      const ids = data.map((category) => category.id);
      const dynamicRows = await this.dynamicFields.loadDynamicRows(req, context.moduleId, ids, context);
      const counts = await this.countItemsByCategory(req, ids);

      return {
        success: true,
        tenant: req.tenantConnection.options.database,
        meta: {
          total,
          page: currentPage,
          lastPage: take ? Math.ceil(total / take) || 1 : 1,
        },
        data: data.map((category) =>
          this.buildCategoryResponse(
            category,
            dynamicRows.get(category.id) || {},
            context,
            counts.get(category.id) || 0,
          ),
        ),
      };
    } catch (error) {
      console.error('Category pagination failed:', error);
      throw new InternalServerErrorException('Failed to paginate categories');
    }
  }

  async findOne(req: any, id: number): Promise<any> {
    try {
      const repo = this.getRepo(req);
      const entity = await repo.findOne({ where: { id } as any });
      if (!entity) {
        throw new NotFoundException(`Category with ID ${id} not found`);
      }

      const context = await this.getContext(req);
      const dynamicData = await this.dynamicFields.loadDynamicRow(req, context.moduleId, entity.id, context);
      const counts = await this.countItemsByCategory(req, [entity.id]);

      return {
        success: true,
        tenant: req.tenantConnection.options.database,
        data: this.buildCategoryResponse(entity, dynamicData, context, counts.get(entity.id) || 0),
      };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      console.error('Category findOne failed:', error);
      throw new InternalServerErrorException('Failed to retrieve category');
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
      const qb = repo.createQueryBuilder('category');

      const trueDynamicFilters: Record<string, string> = {};
      for (const [key, value] of Object.entries(rawFilters)) {
        const canonicalKey = this.dynamicFields.resolveCanonicalKey(context, key);
        if (canonicalKey === 'name') {
          // Name search also matches the Description.
          qb.andWhere('(category.name ILIKE :name OR category.description ILIKE :name)', { name: `%${value}%` });
        } else if (canonicalKey === 'description') {
          qb.andWhere('category.description ILIKE :description', { description: `%${value}%` });
        } else if (canonicalKey === 'is_active') {
          const isActive = this.dynamicFields.parseBooleanFlag(value);
          if (isActive !== undefined) {
            qb.andWhere('category.isActive = :isActive', { isActive });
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
        qb.andWhere('category.id IN (:...dynamicIds)', { dynamicIds: matchedIds });
      }

      const categories = await qb.orderBy('category.id', 'DESC').take(take).getMany();
      const ids = categories.map((category) => category.id);
      const dynamicRows = await this.dynamicFields.loadDynamicRows(req, context.moduleId, ids, context);
      const counts = await this.countItemsByCategory(req, ids);

      const data = categories.map((category) =>
        this.buildCategoryResponse(
          category,
          dynamicRows.get(category.id) || {},
          context,
          counts.get(category.id) || 0,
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
      console.error('Category search failed:', error);
      throw new InternalServerErrorException(`Failed to search categories: ${(error as Error).message}`);
    }
  }

  /** Categories cannot be removed while items still reference them (409). */
  private async assertNoLinkedItems(req: any, categoryIds: number[]): Promise<void> {
    const counts = await this.countItemsByCategory(req, categoryIds);
    if (!counts.size) return;
    throw new ConflictException(
      categoryIds.length === 1
        ? 'This category cannot be deleted because it is linked to items. Please remove this category from items first.'
        : 'These categories cannot be deleted because they are linked to items. Please remove the categories from items first.',
    );
  }

  async delete(req: any, id: number): Promise<any> {
    await this.assertNoLinkedItems(req, [id]);
    const context = await this.getContext(req);
    const result = await super.delete(req, id);
    await this.dynamicFields.deleteDynamicRow(req, context.moduleId, id);
    return result;
  }

  async bulkDelete(req: any, ids: number[]): Promise<any> {
    const uniqueIds = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isFinite(id)))];
    await this.assertNoLinkedItems(req, uniqueIds);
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