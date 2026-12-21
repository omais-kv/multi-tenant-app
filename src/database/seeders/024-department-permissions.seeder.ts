import { Repository } from 'typeorm';
import { getTenantDataSource, MasterDataSource } from '../datasource';
import { ISeeder } from '../interfaces/seeder.interface';
import { Tenant } from '../../master/tenants/entities';
import { Permission as MasterPermission } from '../../master/permission/entities';
import { Role as MasterRole } from '../../master/role/entities';
import { Permission as TenantPermission } from '../../tenants/permission/entities';
import { Role as TenantRole } from '../../tenants/role/entities';
import { JobPosition } from '../../tenants/job-positions/entities';
import { resolvePermissionModuleName } from '../../common/utils/permission-module';

/**
 * Ensures department RBAC exists for existing master/tenant DBs and grants it
 * to Admin (full CRUD), Employee (full CRUD), and matching job positions.
 * Session permissions come from the assigned job position when present, so JP
 * sync is required for Admin users who are linked to General Manager (etc.).
 */
export class DepartmentPermissionsSeeder implements ISeeder {
  name = 'DepartmentPermissionsSeeder';

  private readonly requiredPermissions = [
    'create-department',
    'view-department',
    'edit-department',
    'delete-department',
  ] as const;

  private readonly employeePermissionNames = this.requiredPermissions;

  async run() {
    await this.ensureMaster();
    await this.ensureTenants();
  }

  private async ensureMaster() {
    const permissionRepo = MasterDataSource.getRepository(MasterPermission);
    const roleRepo = MasterDataSource.getRepository(MasterRole);

    const ensured: MasterPermission[] = [];
    let inserted = 0;

    for (const name of this.requiredPermissions) {
      let permission = await permissionRepo.findOne({ where: { name } });
      if (!permission) {
        permission = await permissionRepo.save(
          permissionRepo.create({
            name,
            module: resolvePermissionModuleName(name),
          } as MasterPermission),
        );
        inserted += 1;
      } else if (!permission.module) {
        permission.module = resolvePermissionModuleName(name);
        await permissionRepo.save(permission);
      }
      ensured.push(permission);
    }

    const superAdmin = await roleRepo.findOne({
      where: { name: 'Super Admin' },
      relations: ['permissions'],
    });

    let granted = 0;
    if (superAdmin) {
      const existing = new Set((superAdmin.permissions || []).map((p) => p.name));
      for (const permission of ensured) {
        if (!existing.has(permission.name)) {
          superAdmin.permissions.push(permission);
          existing.add(permission.name);
          granted += 1;
        }
      }
      if (granted > 0) {
        await roleRepo.save(superAdmin);
      }
    }

    console.log(
      `✅ Department permissions (master): inserted ${inserted}, granted ${granted} to Super Admin.`,
    );
  }

  private async ensureTenants() {
    const tenantRepo = MasterDataSource.getRepository(Tenant);
    const tenants = await tenantRepo.find();

    if (!tenants.length) {
      console.log('⚠️  No tenants found. Skipping department permissions seeding.');
      return;
    }

    for (const tenant of tenants) {
      try {
        const tenantDataSource = await getTenantDataSource(tenant.dbName);
        const permissionRepo = tenantDataSource.getRepository(TenantPermission);
        const roleRepo = tenantDataSource.getRepository(TenantRole);

        await tenantDataSource.query(`
          SELECT setval(
            pg_get_serial_sequence('permissions', 'id'),
            COALESCE((SELECT MAX(id) FROM permissions), 0) + 1,
            false
          )
        `);

        const ensuredPermissions: TenantPermission[] = [];
        let inserted = 0;

        for (const permissionName of this.requiredPermissions) {
          let permission = await permissionRepo.findOne({ where: { name: permissionName } });
          if (!permission) {
            permission = await permissionRepo.save(
              permissionRepo.create({
                name: permissionName,
                module: resolvePermissionModuleName(permissionName),
              }),
            );
            inserted += 1;
          } else if (!permission.module) {
            permission.module = resolvePermissionModuleName(permissionName);
            await permissionRepo.save(permission);
          }
          ensuredPermissions.push(permission);
        }

        const adminRole = await roleRepo.findOne({
          where: { name: 'Admin' },
          relations: ['permissions'],
        });

        let granted = 0;
        if (!adminRole) {
          console.log(`⚠️  Tenant "${tenant.subdomain}" has no Admin role. Skipping Admin grant.`);
        } else {
          const existingNames = new Set((adminRole.permissions || []).map((p) => p.name));
          for (const permission of ensuredPermissions) {
            if (!existingNames.has(permission.name)) {
              adminRole.permissions.push(permission);
              existingNames.add(permission.name);
              granted += 1;
            }
          }
          if (granted > 0) {
            await roleRepo.save(adminRole);
          }
        }

        const employeePermissions = ensuredPermissions.filter((permission) =>
          (this.employeePermissionNames as readonly string[]).includes(permission.name),
        );

        let employeeRole = await roleRepo.findOne({
          where: { name: 'Employee' },
          relations: ['permissions'],
        });

        let employeeGranted = 0;
        if (!employeeRole) {
          employeeRole = roleRepo.create({
            name: 'Employee',
            permissions: employeePermissions,
          });
          await roleRepo.save(employeeRole);
          employeeGranted = employeePermissions.length;
          console.log(`✅ Tenant "${tenant.subdomain}": Employee role created.`);
        } else {
          const employeeExisting = new Set((employeeRole.permissions || []).map((p) => p.name));
          for (const permission of employeePermissions) {
            if (!employeeExisting.has(permission.name)) {
              employeeRole.permissions = [...(employeeRole.permissions || []), permission];
              employeeExisting.add(permission.name);
              employeeGranted += 1;
            }
          }
          if (employeeGranted > 0) {
            await roleRepo.save(employeeRole);
          }
        }

        const jobPositionGranted = await this.ensureJobPositions(
          tenantDataSource.getRepository(JobPosition),
          ensuredPermissions,
        );

        if (!inserted && !granted && !employeeGranted && !jobPositionGranted) {
          console.log(`⚠️  Tenant "${tenant.subdomain}": department permissions already assigned.`);
          continue;
        }

        console.log(
          `✅ Tenant "${tenant.subdomain}": department permissions ensured (created=${inserted}, adminAssigned=${granted}, employeeAssigned=${employeeGranted}, jobPositionsUpdated=${jobPositionGranted}).`,
        );
      } catch (error) {
        console.error(
          `❌ Failed to seed department permissions for tenant "${tenant.subdomain}": ${(error as Error).message}`,
        );
      }
    }
  }

  /**
   * Job-position sessions use JP permissions (not the Admin role set). Mirror
   * department access onto positions that already manage / view job positions.
   */
  private async ensureJobPositions(
    jobPositionRepo: Repository<JobPosition>,
    ensuredPermissions: TenantPermission[],
  ): Promise<number> {
    const jobPositions = await jobPositionRepo.find({ relations: ['permissions'] });
    if (!jobPositions.length) {
      return 0;
    }

    const byName = new Map(ensuredPermissions.map((permission) => [permission.name, permission]));
    const fullSet = this.requiredPermissions
      .map((name) => byName.get(name))
      .filter((permission): permission is TenantPermission => Boolean(permission));
    const viewOnly = byName.get('view-department');

    let updated = 0;

    for (const jobPosition of jobPositions) {
      const existingNames = new Set((jobPosition.permissions || []).map((p) => p.name));
      const hasJobPositionManage = existingNames.has('create-job-position');
      const hasJobPositionView = existingNames.has('view-job-position');

      const toGrant: TenantPermission[] = [];
      if (hasJobPositionManage) {
        for (const permission of fullSet) {
          if (!existingNames.has(permission.name)) {
            toGrant.push(permission);
          }
        }
      } else if (hasJobPositionView && viewOnly && !existingNames.has(viewOnly.name)) {
        toGrant.push(viewOnly);
      }

      if (!toGrant.length) {
        continue;
      }

      jobPosition.permissions = [...(jobPosition.permissions || []), ...toGrant];
      await jobPositionRepo.save(jobPosition);
      updated += 1;
    }

    return updated;
  }
}
