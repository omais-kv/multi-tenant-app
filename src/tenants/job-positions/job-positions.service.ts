import {BadRequestException, ConflictException, Injectable, InternalServerErrorException, NotFoundException} from '@nestjs/common';
import {DataSource, In, Not} from 'typeorm';
import {JobPosition} from './entities';
import {TenantAbstractService} from '../../common/abstract';
import {Permission} from '../permission/entities';
import {Department} from '../departments/entities';
import {CreateJobPositionDto, UpdateJobPositionDto} from './dto';
import {groupPermissionsByModule} from '../../common/utils/permission-module';
import {PermissionSessionSyncService} from '../auth/permission-session-sync.service';
import {User} from '../users/entities';
import {
    DataCollectionAssignment,
    DataCollectionTemplate,
    TemplateStatus,
} from '../data-collection/entities';
import {templateSchemaContainsReference} from '../../common/utils/template-reference.util';
import {parseExclusiveAssignReportTargets} from '../data-collection/utils/assignment-completion.util';

@Injectable()
export class JobPositionsService extends TenantAbstractService<JobPosition> {
    constructor(
        private readonly dataSource: DataSource,
        private readonly permissionSessionSync: PermissionSessionSyncService,
    ) {
        super(dataSource.getRepository(JobPosition));
    }

    private async findUserIdsByJobPosition(req: any, jobPositionId: number): Promise<number[]> {
        const users = await req.tenantConnection.getRepository(User).find({
            where: {jobPosition: {id: jobPositionId}} as any,
            select: ['id'],
        });
        return users.map((user: User) => user.id);
    }

    /** Users currently assigned to each job position (listing "People" column). */
    private async countPeopleByJobPosition(
        req: any,
        jobPositionIds: number[],
    ): Promise<Map<number, number>> {
        const counts = new Map<number, number>();
        if (!jobPositionIds.length) return counts;

        const rows = await req.tenantConnection
            .getRepository(User)
            .createQueryBuilder('user')
            .innerJoin('user.jobPosition', 'jobPosition')
            .select('jobPosition.id', 'jobPositionId')
            .addSelect('COUNT(*)', 'count')
            .where('jobPosition.id IN (:...jobPositionIds)', {jobPositionIds})
            .groupBy('jobPosition.id')
            .getRawMany();

        for (const row of rows) {
            counts.set(Number(row.jobPositionId), Number(row.count));
        }
        return counts;
    }

    /**
     * Distinct data-collection templates that assign work to each job position
     * (`schema.assign.jobPosition`). Archived templates are excluded.
     */
    private async countFormsAssignedByJobPosition(
        req: any,
        jobPositionIds: number[],
    ): Promise<Map<number, number>> {
        const counts = new Map<number, number>();
        if (!jobPositionIds.length) return counts;

        const idSet = new Set(jobPositionIds);
        for (const id of jobPositionIds) counts.set(id, 0);

        const templates = await req.tenantConnection.getRepository(DataCollectionTemplate).find({
            where: {status: Not(TemplateStatus.ARCHIVED)} as any,
            select: ['id', 'schema'],
        });

        for (const template of templates) {
            const assign = parseExclusiveAssignReportTargets(template.schema?.assign);
            if (!assign.hasJobPositions) continue;
            const seen = new Set<number>();
            for (const jobPositionId of assign.jobPosition) {
                if (!idSet.has(jobPositionId) || seen.has(jobPositionId)) continue;
                seen.add(jobPositionId);
                counts.set(jobPositionId, (counts.get(jobPositionId) || 0) + 1);
            }
        }

        return counts;
    }

    private async withListingCounts<T extends {id: number}>(
        req: any,
        jobPositions: T[],
    ): Promise<Array<T & {people_count: number; forms_assigned_count: number}>> {
        const ids = jobPositions.map((jobPosition) => jobPosition.id);
        const [peopleCounts, formsCounts] = await Promise.all([
            this.countPeopleByJobPosition(req, ids),
            this.countFormsAssignedByJobPosition(req, ids),
        ]);

        return jobPositions.map((jobPosition) => ({
            ...jobPosition,
            people_count: peopleCounts.get(jobPosition.id) || 0,
            forms_assigned_count: formsCounts.get(jobPosition.id) || 0,
        }));
    }

    private async resolvePermissions(req: any, permissionIds: number[] = []): Promise<Permission[]> {
        if (!permissionIds.length) return [];

        const repo = this.getRepo(req).manager.getRepository(Permission);
        const permissions = await repo.find({where: {id: In(permissionIds)}});

        if (permissions.length !== permissionIds.length) {
            throw new BadRequestException('One or more permission IDs are invalid.');
        }

        return permissions;
    }

    /** Department shown on job position responses: id, name and its Active flag. */
    private toDepartmentSummary(department?: Department | null) {
        if (!department) return null;
        return {id: department.id, name: department.name, is_active: department.isActive ?? true};
    }

    /**
     * A department can be newly assigned only while it exists and is active. Keeping the department a
     * position already has is always allowed, even if the department was deactivated afterwards.
     */
    private async assertDepartmentAssignable(
        req: any,
        departmentId: number,
        currentDepartmentId: number | null = null,
    ): Promise<void> {
        const department = await req.tenantConnection.getRepository(Department).findOne({
            where: {id: departmentId} as any,
        });
        if (!department) {
            throw new BadRequestException('The selected department does not exist.');
        }
        if (!department.isActive && departmentId !== currentDepartmentId) {
            throw new BadRequestException(
                'The selected department is inactive. Please choose an active department.',
            );
        }
    }

    private withGroupedPermissions<
        T extends {id: number; permissions?: Permission[] | null; department?: Department | null},
    >(
        jobPosition: T | null,
    ):
        | (Omit<T, 'permissions' | 'department'> & {
              id: number;
              permissions: ReturnType<typeof groupPermissionsByModule>;
              department: ReturnType<JobPositionsService['toDepartmentSummary']>;
          })
        | null {
        if (!jobPosition) return null;
        return {
            ...jobPosition,
            department: this.toDepartmentSummary(jobPosition.department),
            permissions: groupPermissionsByModule(jobPosition.permissions || []),
        };
    }

    private withGroupedPermissionsList<
        T extends {id: number; permissions?: Permission[] | null; department?: Department | null},
    >(
        jobPositions: T[],
    ) {
        return jobPositions.map(
            (jobPosition) => this.withGroupedPermissions(jobPosition) as NonNullable<
                ReturnType<JobPositionsService['withGroupedPermissions']>
            >,
        );
    }

    async create(req: any, data: CreateJobPositionDto): Promise<any> {
        try {
            const repo = this.getRepo(req);
            const existing = await repo.findOne({where: {name: data.name} as any});
            if (existing) {
                throw new BadRequestException('A job position with this name already exists.');
            }

            const departmentId = data.departmentId ?? null;
            if (departmentId !== null) {
                await this.assertDepartmentAssignable(req, departmentId);
            }

            const permissions = await this.resolvePermissions(req, data.permissionIds || []);
            const entity = repo.create({
                name: data.name,
                description: data.description ?? null,
                departmentId,
                permissions,
            });

            const saved = await repo.save(entity);
            const hydrated = await repo.findOne({
                where: {id: saved.id} as any,
                relations: ['permissions', 'department'],
            });

            const grouped = this.withGroupedPermissions(hydrated);
            const [withCounts] = grouped ? await this.withListingCounts(req, [grouped]) : [null];

            return {
                success: true,
                message: 'Record created successfully',
                tenant: req.tenantConnection.options.database,
                data: withCounts,
            };
        } catch (error) {
            if (error instanceof BadRequestException) throw error;
            console.error('Create job position failed:', error);
            throw new InternalServerErrorException('Failed to create record');
        }
    }

    async findAll(req: any): Promise<any> {
        const result = await super.findAll(req, ['permissions', 'department']);
        const grouped = this.withGroupedPermissionsList(result.data || []);
        return {
            ...result,
            data: await this.withListingCounts(req, grouped),
        };
    }

    async paginate(
        req: any,
        page = 1,
        relations: string[] = ['permissions', 'department'],
        limit?: number,
    ): Promise<any> {
        const result = await super.paginate(req, page, relations, limit);
        const grouped = this.withGroupedPermissionsList(result.data || []);
        return {
            ...result,
            data: await this.withListingCounts(req, grouped),
        };
    }

    async findOne(req: any, id: number): Promise<any> {
        const result = await super.findOne(req, id, ['permissions', 'department']);
        const grouped = this.withGroupedPermissions(result.data);
        if (!grouped) {
            return {...result, data: grouped};
        }
        const [withCounts] = await this.withListingCounts(req, [grouped]);
        return {
            ...result,
            data: withCounts,
        };
    }

    async update(req: any, id: number, data: UpdateJobPositionDto): Promise<any> {
        try {
            const repo = this.getRepo(req);
            const entity = await repo.findOne({
                where: {id} as any,
                relations: ['permissions'],
            });

            if (!entity) {
                throw new NotFoundException(`Record with ID ${id} not found`);
            }

            if (data.name && data.name !== entity.name) {
                const duplicate = await repo.findOne({where: {name: data.name} as any});
                if (duplicate && duplicate.id !== id) {
                    throw new BadRequestException('A job position with this name already exists.');
                }
                entity.name = data.name;
            }

            if (data.description !== undefined) {
                entity.description = data.description ?? null;
            }

            if (data.departmentId !== undefined) {
                const nextDepartmentId = data.departmentId ?? null;
                if (nextDepartmentId !== null) {
                    await this.assertDepartmentAssignable(req, nextDepartmentId, entity.departmentId ?? null);
                }
                entity.departmentId = nextDepartmentId;
            }

            const permissionsChanged = data.permissionIds !== undefined;
            if (permissionsChanged) {
                entity.permissions = await this.resolvePermissions(req, data.permissionIds);
            }

            const saved = await repo.save(entity);
            const hydrated = await repo.findOne({
                where: {id: saved.id} as any,
                relations: ['permissions', 'department'],
            });

            if (permissionsChanged) {
                const userIds = await this.findUserIdsByJobPosition(req, saved.id);
                await this.permissionSessionSync.syncUsers(req, userIds, {
                    reason: 'job_position_permissions_updated',
                    jobPositionId: saved.id,
                });
            }

            const grouped = this.withGroupedPermissions(hydrated);
            const [withCounts] = grouped ? await this.withListingCounts(req, [grouped]) : [null];

            return {
                success: true,
                message: 'Record updated successfully',
                tenant: req.tenantConnection.options.database,
                data: withCounts,
            };
        } catch (error) {
            if (error instanceof BadRequestException || error instanceof NotFoundException) throw error;
            console.error('Update job position failed:', error);
            throw new InternalServerErrorException('Failed to update record');
        }
    }

    async search(
        req: any,
        limit = 15,
        filters?: {
            name?: string;
            description?: string;
            permissionId?: number;
            departmentId?: number;
        },
    ): Promise<any> {
        try {
            const repo = this.getRepo(req);
            const parsedLimit = Number(limit);
            const take = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 50) : 15;
            const name = filters?.name?.trim();
            const description = filters?.description?.trim();
            const permissionId = filters?.permissionId;
            const departmentId = filters?.departmentId;
            const hasFilters = Boolean(name || description || permissionId || departmentId);

            if (!hasFilters) {
                return {
                    success: true,
                    tenant: req.tenantConnection.options.database,
                    count: 0,
                    data: [],
                };
            }

            const qb = repo
                .createQueryBuilder('jobPosition')
                .leftJoinAndSelect('jobPosition.permissions', 'permission')
                .leftJoinAndSelect('jobPosition.department', 'department');

            if (name) {
                qb.andWhere('jobPosition.name ILIKE :name', {name: `%${name}%`});
            }

            if (description) {
                qb.andWhere('jobPosition.description ILIKE :description', {
                    description: `%${description}%`,
                });
            }

            if (permissionId) {
                qb.andWhere('permission.id = :permissionId', {permissionId});
            }

            if (departmentId) {
                qb.andWhere('jobPosition.departmentId = :departmentId', {departmentId});
            }

            const data = await qb.orderBy('jobPosition.id', 'DESC').take(take).getMany();
            const grouped = this.withGroupedPermissionsList(data);

            return {
                success: true,
                tenant: req.tenantConnection.options.database,
                count: data.length,
                data: await this.withListingCounts(req, grouped),
            };
        } catch (error) {
            console.error('Tenant job position search failed:', error);
            throw new InternalServerErrorException('Failed to search job positions');
        }
    }

    async delete(req: any, id: number): Promise<any> {
        const userIds = await this.findUserIdsByJobPosition(req, id);
        if (userIds.length) {
            throw new ConflictException(
                'This job position cannot be deleted because it is linked to the user module. Please remove the job position from users first.',
            );
        }
        await this.assertNotLinkedToTemplates(req, [id]);
        return super.delete(req, id);
    }

    async bulkDelete(req: any, ids: number[]): Promise<any> {
        const uniqueIds = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isFinite(id)))];
        const linked: Array<{ id: number; userCount: number }> = [];
        for (const id of uniqueIds) {
            const userIds = await this.findUserIdsByJobPosition(req, id);
            if (userIds.length) linked.push({id, userCount: userIds.length});
        }
        if (linked.length) {
            const references = linked.map((item) => `${item.id} (${item.userCount} user(s))`).join(', ');
            throw new ConflictException(
                'These job positions cannot be deleted because they are linked to the user module. Please remove the job positions from users first.',
            );
        }
        await this.assertNotLinkedToTemplates(req, uniqueIds);
        return super.bulkDelete(req, ids);
    }

    private async assertNotLinkedToTemplates(req: any, jobPositionIds: number[]): Promise<void> {
        if (!jobPositionIds.length) return;
        const assignmentRepo = req.tenantConnection.getRepository(DataCollectionAssignment);
        // Soft-deleted templates leave cancelled assignment rows; only live templates block delete.
        const assignments = await assignmentRepo
            .createQueryBuilder('assignment')
            .innerJoin('assignment.template', 'template')
            .where('assignment.jobPositionId IN (:...jobPositionIds)', { jobPositionIds })
            .andWhere('template.deletedAt IS NULL')
            .select(['assignment.id', 'assignment.templateId', 'assignment.jobPositionId'])
            .getMany();
        const templateIds = new Set(assignments.map((row) => row.templateId));

        const templateRepo = req.tenantConnection.getRepository(DataCollectionTemplate);
        const templates = await templateRepo.find();
        const templateLinked = templates.some((template) =>
            templateSchemaContainsReference(template.schema, 'jobpositions', jobPositionIds),
        );
        if (templateLinked) {
            throw new ConflictException(
                jobPositionIds.length === 1
                    ? 'This job position cannot be deleted because it is linked to the Form Template. Please remove this job position from template first.'
                    : 'These job positions cannot be deleted because they are linked to the Form Templates. Please remove the job positions from templates first.',
            );
        }

        if (templateIds.size) {
            throw new ConflictException(
                `This job position cannot be deleted because it is linked to data collection template(s): ${[...templateIds].join(', ')}.`,
            );
        }
    }

    private async assertDeletionLinks(req: any, jobPositionIds: number[], isBulk: boolean): Promise<void> {
        const linkedUserIds = new Set<number>();
        for (const id of jobPositionIds) {
            const userIds = await this.findUserIdsByJobPosition(req, id);
            userIds.forEach((userId) => linkedUserIds.add(userId));
        }

        const assignmentRepo = req.tenantConnection.getRepository(DataCollectionAssignment);
        const assignments = await assignmentRepo
            .createQueryBuilder('assignment')
            .innerJoin('assignment.template', 'template')
            .where('assignment.jobPositionId IN (:...jobPositionIds)', { jobPositionIds })
            .andWhere('template.deletedAt IS NULL')
            .getCount();
        const templateRepo = req.tenantConnection.getRepository(DataCollectionTemplate);
        const templates = await templateRepo.find();
        const linkedToTemplate =
            assignments > 0 ||
            templates.some((template) => templateSchemaContainsReference(template.schema, 'jobpositions', jobPositionIds));

        if (linkedUserIds.size && linkedToTemplate) {
            throw new ConflictException(
                isBulk
                    ? 'These job positions cannot be deleted because they are linked to users and Form Templates. Please remove the job positions from users and templates first.'
                    : 'This job position cannot be deleted because it is linked to the user module and the Form Template. Please remove this job position from users and the template first.',
            );
        }
        if (linkedUserIds.size) {
            throw new ConflictException(
                isBulk
                    ? 'These job positions cannot be deleted because they are linked to the user module. Please remove the job positions from users first.'
                    : 'This job position cannot be deleted because it is linked to the user module. Please remove this job position from users first.',
            );
        }
        if (linkedToTemplate) {
            throw new ConflictException(
                isBulk
                    ? 'These job positions cannot be deleted because they are linked to Form Templates. Please remove the job positions from templates first.'
                    : 'This job position cannot be deleted because it is linked to the Form Template. Please remove this job position from the template first.',
            );
        }
    }
}
