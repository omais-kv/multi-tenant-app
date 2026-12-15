import { BadRequestException, ConflictException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { DataSource, In, Repository } from 'typeorm';
import { TenantAbstractService } from '../../common/abstract';
import { Item } from './entities';
import { Category } from '../categories/entities';
import { ReportingCategory } from '../reporting-categories/entities';
import { DynamicFieldsService, DynamicSchemaContext } from '../form-builder/services';
import { DataCollectionTemplate } from '../data-collection/entities';
import { templateSchemaContainsReference } from '../../common/utils/template-reference.util';

const REPORTING_CATEGORY_PAYLOAD_KEYS = [
  'reporting_group',
  'reportingCategoryIds',
  'reporting_category_ids',
  'reporting_category_id',
] as const;

@Injectable()
export class ItemsService extends TenantAbstractService<Item> {
  private readonly moduleSlug = 'items';

  private readonly fallbackSystemFieldKeys = new Set([
    'id',
    'item_name',
    'category_id',
    'is_active',
    'created_at',
    'updated_at',
    'created_by',
    'updated_by',
  ]);

  private readonly relationFieldAliases: Record<string, string> = {
    isActive: 'is_active',
    categoryId: 'category_id',
    category: 'category_id',
  };

  private readonly ignoredPayloadKeys = new Set([
    'id',
    'createdBy',
    'updatedBy',
    'created_by',
    'updated_by',
    'created_at',
    'updated_at',
    'limit',
  ]);

  constructor(
    private readonly dataSource: DataSource,
    private readonly dynamicFields: DynamicFieldsService,
  ) {
    super(dataSource.getRepository(Item));
  }

  protected getRepo(req: any): Repository<Item> {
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
    const missing = Array.from(requiredFieldKeys).filter((key) => {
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

  private coerceRelationId(value: unknown): number | null {
    if (value === undefined || value === null || value === '') return null;
    if (value && typeof value === 'object' && 'id' in (value as object)) {
      return this.coerceRelationId((value as { id: unknown }).id);
    }
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : null;
  }

  /** Category shown on item responses: id, name and its Active flag. */
  private toCategorySummary(category?: Category | null) {
    if (!category) return null;
    return { id: category.id, name: category.name, is_active: category.isActive ?? true };
  }

  /**
   * A category can be newly assigned only while it exists and is active. Keeping the category an
   * item already has is always allowed, even if the category was deactivated afterwards.
   */
  private async assertCategoryAssignable(
    req: any,
    categoryId: number,
    currentCategoryId: number | null = null,
  ): Promise<void> {
    const category = await req.tenantConnection.getRepository(Category).findOne({
      where: { id: categoryId } as any,
    });
    if (!category) {
      throw new BadRequestException('The selected category does not exist.');
    }
    if (!category.isActive && categoryId !== currentCategoryId) {
      throw new BadRequestException(
        'The selected category is inactive. Please choose an active category.',
      );
    }
  }

  private extractCategoryId(payload: Record<string, any>): number | null | undefined {
    const presentKey = ['category_id', 'categoryId', 'category'].find((key) =>
      Object.prototype.hasOwnProperty.call(payload, key),
    );
    if (!presentKey) return undefined;
    return this.coerceRelationId(payload[presentKey]);
  }

  private applyStaticPayloadToItem(
    item: Item,
    staticPayload: Record<string, any>,
    isCreate: boolean,
  ): void {
    if (
      staticPayload.item_name !== undefined &&
      (isCreate || this.dynamicFields.hasPresentValue(staticPayload.item_name))
    ) {
      item.itemName = String(staticPayload.item_name).trim();
    }

    // Active toggle: new items default to active; updates only change it when sent.
    const isActive = this.dynamicFields.parseBooleanFlag(staticPayload.is_active);
    if (isActive !== undefined) {
      item.isActive = isActive;
    } else if (isCreate) {
      item.isActive = true;
    }
  }

  /**
   * Form field `reporting_group` is a reporting *category* id (see module-seeds).
   * Returns undefined when the payload did not include a reporting assignment key.
   */
  private extractReportingCategoryIds(payload: Record<string, any>): number[] | undefined {
    const presentKey = REPORTING_CATEGORY_PAYLOAD_KEYS.find((key) =>
      Object.prototype.hasOwnProperty.call(payload, key),
    );
    if (!presentKey) return undefined;

    const raw = payload[presentKey];
    if (raw === null || raw === undefined || raw === '') return [];

    const values = Array.isArray(raw) ? raw : [raw];
    return [
      ...new Set(
        values
          .map((value) => {
            if (value && typeof value === 'object' && 'id' in value) {
              return Number((value as { id: unknown }).id);
            }
            return Number(value);
          })
          .filter((id) => Number.isFinite(id) && id > 0),
      ),
    ];
  }

  private async resolveReportingCategories(
    req: any,
    categoryIds: number[],
  ): Promise<ReportingCategory[]> {
    if (!categoryIds.length) return [];

    const categoryRepo = req.tenantConnection.getRepository(ReportingCategory) as Repository<ReportingCategory>;
    const categories = await categoryRepo.findBy({ id: In(categoryIds) });

    if (categories.length !== categoryIds.length) {
      const found = new Set(categories.map((category) => category.id));
      const missing = categoryIds.filter((id) => !found.has(id));
      throw new BadRequestException(
        `Reporting categor${missing.length === 1 ? 'y' : 'ies'} not found: ${missing.join(', ')}`,
      );
    }

    return categories;
  }

  /**
   * Prefer M2M assignment over stale dynamic `reporting_group` (e.g. after unassign from category).
   */
  private applyReportingGroupFromRelations(
    dynamicData: Record<string, any>,
    item: Item,
    context: DynamicSchemaContext,
  ): Record<string, any> {
    if (!item.reportingCategories) return dynamicData;

    const fieldId =
      context.fieldIdByCanonicalKey.get('reporting_group') ||
      this.dynamicFields.resolveFieldIdForDataKey(context, 'reporting_group');
    if (!fieldId) return dynamicData;

    const next = { ...dynamicData };
    const categoryId = item.reportingCategories[0]?.id ?? null;
    if (categoryId === null) {
      delete next[fieldId];
      delete next.reporting_group;
    } else {
      next[fieldId] = categoryId;
    }
    return next;
  }

  private buildItemResponse(
    item: Item,
    dynamicData: Record<string, any>,
    context: DynamicSchemaContext,
  ): Record<string, any> {
    const resolvedDynamic = this.applyReportingGroupFromRelations(dynamicData, item, context);
    return this.dynamicFields.buildResponse(
      context,
      {
        item_name: item.itemName,
        category_id: item.categoryId ?? null,
        is_active: item.isActive ?? true,
      },
      resolvedDynamic,
      {
        id: item.id,
        // Dropdown optionSource uses labelKey: 'name'.
        name: item.itemName,
        categoryId: item.categoryId ?? null,
        category: this.toCategorySummary(item.category),
        // Flat flag so dropdown/lookup consumers can hide inactive records client-side.
        is_active: item.isActive ?? true,
        created_at: item.createdAt,
        updated_at: item.updatedAt,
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

      const reportingCategoryIds = this.extractReportingCategoryIds(normalized);
      const reportingCategories =
        reportingCategoryIds !== undefined
          ? await this.resolveReportingCategories(req, reportingCategoryIds)
          : undefined;

      const categoryId = this.extractCategoryId({ ...normalized, ...staticPayload });
      if (categoryId !== undefined && categoryId !== null) {
        await this.assertCategoryAssignable(req, categoryId);
      }

      const entity = repo.create({
        createdBy: this.coerceId(body.createdBy) ?? actor,
        updatedBy: this.coerceId(body.updatedBy) ?? actor,
        categoryId: categoryId === undefined ? null : categoryId,
        ...(reportingCategories !== undefined ? { reportingCategories } : {}),
      });
      this.applyStaticPayloadToItem(entity, staticPayload, true);
      const saved = await repo.save(entity);
      const hydrated = await repo.findOne({
        where: { id: saved.id } as any,
        relations: ['reportingCategories', 'category'],
      });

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
        message: 'Item created successfully',
        tenant: req.tenantConnection.options.database,
        data: this.buildItemResponse(hydrated || saved, dynamicData, context),
      };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Item creation failed:', error);
      throw new InternalServerErrorException(`Failed to create item: ${(error as Error).message}`);
    }
  }

  async update(req: any, id: number, body: Record<string, any>): Promise<any> {
    try {
      const context = await this.getContext(req);
      const repo = this.getRepo(req);
      const actor = this.getActorId(req);

      const normalized = this.dynamicFields.resolvePayloadAliases(body, context.aliasToCanonicalMap, context);
      const reportingCategoryIds = this.extractReportingCategoryIds(normalized);

      const entity = await repo.findOne({
        where: { id } as any,
        relations: ['reportingCategories', 'category'],
      });
      if (!entity) {
        throw new NotFoundException(`Item with ID ${id} not found`);
      }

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

      const categoryId = this.extractCategoryId({ ...normalized, ...staticPayload });

      this.applyStaticPayloadToItem(entity, staticPayload, false);
      const updatedBy = this.coerceId(body.updatedBy) ?? actor;
      if (updatedBy !== null) entity.updatedBy = updatedBy;

      if (categoryId !== undefined) {
        if (categoryId !== null) {
          await this.assertCategoryAssignable(req, categoryId, entity.categoryId ?? null);
        }
        entity.categoryId = categoryId;
      }

      if (reportingCategoryIds !== undefined) {
        entity.reportingCategories = await this.resolveReportingCategories(req, reportingCategoryIds);
      }

      const saved = await repo.save(entity);
      const hydrated = await repo.findOne({
        where: { id: saved.id } as any,
        relations: ['reportingCategories', 'category'],
      });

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

      const dynamicData = await this.dynamicFields.loadDynamicRow(
        req,
        context.moduleId,
        (hydrated || saved).id,
        context,
      );

      return {
        success: true,
        message: 'Item updated successfully',
        tenant: req.tenantConnection.options.database,
        data: this.buildItemResponse(hydrated || saved, dynamicData, context),
      };
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof BadRequestException) throw error;
      console.error('Item update failed:', error);
      throw new InternalServerErrorException(`Failed to update item: ${(error as Error).message}`);
    }
  }

  /**
   * Loads the item <-> reporting category M2M for list rows so the default Reporting Group
   * field shows the assigned category (same as findOne), without changing the row query itself.
   */
  private async loadReportingCategoriesFor(repo: Repository<Item>, items: Item[]): Promise<void> {
    const ids = items.map((item) => item.id).filter((id) => id !== undefined && id !== null);
    if (!ids.length) return;
    const withRelations = await repo.find({
      where: { id: In(ids) } as any,
      relations: ['reportingCategories', 'category'],
    });
    const byId = new Map(
      withRelations.map((item) => [
        item.id,
        {
          reportingCategories: item.reportingCategories || [],
          category: item.category ?? null,
          categoryId: item.categoryId ?? null,
        },
      ]),
    );
    for (const item of items) {
      const related = byId.get(item.id);
      item.reportingCategories = related?.reportingCategories ?? [];
      item.category = related?.category ?? null;
      item.categoryId = related?.categoryId ?? item.categoryId ?? null;
    }
  }

  async paginate(
    req: any,
    page = 1,
    relations: string[] = [],
    limit?: number,
    filters: { category_id?: string | number; is_active?: string | boolean } = {},
  ): Promise<any> {
    try {
      const repo = this.getRepo(req);
      const parsedLimit = limit !== undefined ? Number(limit) : undefined;
      const currentPage = Math.max(Number(page) || 1, 1);
      const qb = repo.createQueryBuilder('item');

      const categoryId = this.coerceRelationId(
        filters?.category_id ?? (filters as any)?.categoryId ?? (filters as any)?.category,
      );
      if (categoryId !== null) {
        qb.andWhere('item.categoryId = :categoryId', { categoryId });
      }

      const activeFilter = this.dynamicFields.parseBooleanFlag(filters?.is_active);
      if (activeFilter !== undefined) {
        qb.andWhere('item.isActive = :isActive', { isActive: activeFilter });
      }

      qb.orderBy('item.id', 'DESC');

      let take: number | undefined;
      if (parsedLimit && parsedLimit > 0) {
        take = Math.min(Math.max(parsedLimit, 1), 100);
        qb.take(take).skip((currentPage - 1) * take);
      }

      const [data, total] = await qb.getManyAndCount();
      await this.loadReportingCategoriesFor(repo, data);
      const context = await this.getContext(req);
      const dynamicRows = await this.dynamicFields.loadDynamicRows(
        req,
        context.moduleId,
        data.map((item) => item.id),
        context,
      );

      return {
        success: true,
        tenant: req.tenantConnection.options.database,
        meta: {
          total,
          page: currentPage,
          lastPage: take ? Math.ceil(total / take) || 1 : 1,
        },
        data: data.map((item) => this.buildItemResponse(item, dynamicRows.get(item.id) || {}, context)),
      };
    } catch (error) {
      console.error('Item pagination failed:', error);
      throw new InternalServerErrorException('Failed to paginate items');
    }
  }

  async findOne(req: any, id: number): Promise<any> {
    try {
      const repo = this.getRepo(req);
      const entity = await repo.findOne({
        where: { id } as any,
        relations: ['reportingCategories', 'category'],
      });
      if (!entity) {
        throw new NotFoundException(`Item with ID ${id} not found`);
      }

      const context = await this.getContext(req);
      const dynamicData = await this.dynamicFields.loadDynamicRow(req, context.moduleId, entity.id, context);

      return {
        success: true,
        tenant: req.tenantConnection.options.database,
        data: this.buildItemResponse(entity, dynamicData, context),
      };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      console.error('Item findOne failed:', error);
      throw new InternalServerErrorException('Failed to retrieve item');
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
      const qb = repo.createQueryBuilder('item');

      const trueDynamicFilters: Record<string, string> = {};
      for (const [key, value] of Object.entries(rawFilters)) {
        const canonicalKey = this.dynamicFields.resolveCanonicalKey(context, key);
        if (canonicalKey === 'item_name') {
          qb.andWhere('item.itemName ILIKE :item_name', { item_name: `%${value}%` });
        } else if (canonicalKey === 'is_active') {
          const isActive = this.dynamicFields.parseBooleanFlag(value);
          if (isActive !== undefined) {
            qb.andWhere('item.isActive = :isActive', { isActive });
          }
        } else if (canonicalKey === 'category_id' || key === 'categoryId' || key === 'category') {
          const categoryId = this.coerceRelationId(value);
          if (categoryId !== null) {
            qb.andWhere('item.categoryId = :categoryId', { categoryId });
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
        qb.andWhere('item.id IN (:...dynamicIds)', { dynamicIds: matchedIds });
      }

      const items = await qb.orderBy('item.id', 'DESC').take(take).getMany();
      await this.loadReportingCategoriesFor(repo, items);
      const dynamicRows = await this.dynamicFields.loadDynamicRows(
        req,
        context.moduleId,
        items.map((item) => item.id),
        context,
      );

      const data = items.map((item) => this.buildItemResponse(item, dynamicRows.get(item.id) || {}, context));

      return {
        success: true,
        tenant: req.tenantConnection.options.database,
        count: data.length,
        data,
      };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Item search failed:', error);
      throw new InternalServerErrorException(`Failed to search items: ${(error as Error).message}`);
    }
  }

  async delete(req: any, id: number): Promise<any> {
    await this.assertNotLinkedToTemplates(req, [id], false);
    const context = await this.getContext(req);
    const result = await super.delete(req, id);
    await this.dynamicFields.deleteDynamicRow(req, context.moduleId, id);
    return result;
  }

  async bulkDelete(req: any, ids: number[]): Promise<any> {
    const uniqueIds = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isFinite(id)))];
    await this.assertNotLinkedToTemplates(req, uniqueIds, true);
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

  private normalizeTemplateId(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    if (value && typeof value === 'object') {
      return this.normalizeTemplateId((value as any).id);
    }
    return null;
  }

  private templateSchemaContainsItem(value: unknown, itemIds: Set<number>, visited = new Set<object>()): boolean {
    if (value === null || value === undefined) return false;
    if (Array.isArray(value)) {
      return value.some((child) => this.templateSchemaContainsItem(child, itemIds, visited));
    }
    if (typeof value !== 'object') return false;
    if (visited.has(value as object)) return false;
    visited.add(value as object);

    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const normalizedKey = key.replace(/[_-]/g, '').toLowerCase();
      if (
        normalizedKey === 'optionsource' &&
        typeof child === 'object' &&
        child !== null &&
        String((child as any).endpoint || '').toLowerCase() === 'items'
      ) {
        const field = value as Record<string, unknown>;
        for (const selectedKey of ['value', 'selectedValue', 'defaultValue']) {
          const selected = field[selectedKey];
          const candidates = Array.isArray(selected) ? selected : [selected];
          if (candidates.some((candidate) => {
            const id = this.normalizeTemplateId(candidate);
            return id !== null && itemIds.has(id);
          })) return true;
        }
      }

      if (['item', 'items', 'itemid', 'itemids', 'catalogitems'].includes(normalizedKey)) {
        const candidates = Array.isArray(child) ? child : [child];
        if (candidates.some((candidate) => {
          const id = this.normalizeTemplateId(candidate);
          return id !== null && itemIds.has(id);
        })) return true;
      }
      if (this.templateSchemaContainsItem(child, itemIds, visited)) return true;
    }
    return false;
  }

  private async assertNotLinkedToTemplates(req: any, itemIds: number[], isBulk: boolean): Promise<void> {
    if (!itemIds.length) return;
    const templateRepo = req.tenantConnection.getRepository(DataCollectionTemplate) as Repository<DataCollectionTemplate>;
    const templates = await templateRepo.find({ select: ['id', 'schema'] });
    const ids = new Set(itemIds);
    if (templates.some((template) => templateSchemaContainsReference(template.schema, 'items', itemIds))) {
      throw new ConflictException(
        isBulk
          ? 'These items cannot be deleted because they are linked to the Form Templates. Please remove the items from templates first.'
          : 'This item cannot be deleted because it is linked to the Form Template. Please remove this item from template first.',
      );
    }
  }
}
