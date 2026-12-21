import { getTenantDataSource, MasterDataSource } from '../datasource';
import { ISeeder } from '../interfaces/seeder.interface';
import { Tenant } from '../../master/tenants/entities';
import { Permission } from '../../tenants/permission/entities';
import { Role } from '../../tenants/role/entities';
import { JobPosition } from '../../tenants/job-positions/entities';

/**
 * Grants every tenant permission to the Employee role and to the default
 * Employee job positions so existing tenants match the new bootstrap defaults.
 */
export class EmployeeFullPermissionsSeeder implements ISeeder {
  name = 'EmployeeFullPermissionsSeeder';

  private readonly employeeJobPositionNames = ['Kitchen Staff', 'Kitchen Manager'] as const;

  async run() {
    const tenantRepo = MasterDataSource.getRepository(Tenant);
    const tenants = await tenantRepo.find();

    if (!tenants.length) {
      console.log('⚠️  No tenants found. Skipping Employee full-permission seeding.');
      return;
    }

    for (const tenant of tenants) {
      try {
        const tenantDataSource = await getTenantDataSource(tenant.dbName);
        const permissionRepo = tenantDataSource.getRepository(Permission);
        const roleRepo = tenantDataSource.getRepository(Role);
        const jobPositionRepo = tenantDataSource.getRepository(JobPosition);

        const permissions = await permissionRepo.find();
        if (!permissions.length) {
          console.log(`⚠️  Tenant "${tenant.subdomain}": no permissions found.`);
          continue;
        }

        let employeeRole = await roleRepo.findOne({
          where: { name: 'Employee' },
          relations: ['permissions'],
        });

        let employeeGranted = 0;
        if (!employeeRole) {
          employeeRole = await roleRepo.save(
            roleRepo.create({
              name: 'Employee',
              permissions,
            }),
          );
          employeeGranted = permissions.length;
        } else {
          const merged = this.mergeMissing(employeeRole.permissions || [], permissions);
          employeeGranted = merged.granted;
          if (employeeGranted > 0) {
            employeeRole.permissions = merged.permissions;
            await roleRepo.save(employeeRole);
          }
        }

        const jobPositions = await jobPositionRepo.find({
          relations: ['permissions'],
        });
        let jobPositionsUpdated = 0;
        for (const jobPosition of jobPositions) {
          if (
            !(this.employeeJobPositionNames as readonly string[]).includes(jobPosition.name)
          ) {
            continue;
          }
          const merged = this.mergeMissing(jobPosition.permissions || [], permissions);
          if (merged.granted > 0) {
            jobPosition.permissions = merged.permissions;
            await jobPositionRepo.save(jobPosition);
            jobPositionsUpdated += 1;
          }
        }

        if (!employeeGranted && !jobPositionsUpdated) {
          console.log(
            `⚠️  Tenant "${tenant.subdomain}": Employee role already has all permissions.`,
          );
          continue;
        }

        console.log(
          `✅ Tenant "${tenant.subdomain}": Employee permissions ensured (roleGranted=${employeeGranted}, jobPositionsUpdated=${jobPositionsUpdated}).`,
        );
      } catch (error) {
        console.error(
          `❌ Failed to seed Employee permissions for tenant "${tenant.subdomain}": ${(error as Error).message}`,
        );
      }
    }
  }

  private mergeMissing(
    current: Permission[],
    allPermissions: Permission[],
  ): { permissions: Permission[]; granted: number } {
    const existing = new Set(current.map((permission) => permission.name));
    const merged = [...current];
    let granted = 0;
    for (const permission of allPermissions) {
      if (!existing.has(permission.name)) {
        merged.push(permission);
        existing.add(permission.name);
        granted += 1;
      }
    }
    return { permissions: merged, granted };
  }
}
