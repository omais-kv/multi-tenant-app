import { ISeeder } from '../interfaces/seeder.interface';
import { MasterDataSource } from '../datasource';
import { Permission } from '../../master/permission/entities';
import { resolvePermissionModuleName } from '../../common/utils/permission-module';

export class PermissionSeeder implements ISeeder {
  name = 'PermissionSeeder';

  async run() {
    const repo = MasterDataSource.getRepository(Permission);

    const modules = [
      {
        module: 'users',
        permissionModule: 'user',
        actions: ['create', 'view', 'edit', 'delete'],
      },
      {
        module: 'roles',
        permissionModule: 'role',
        actions: ['create', 'view', 'edit', 'delete'],
      },
      {
        module: 'roles',
        permissionModule: 'permission',
        actions: ['create', 'view', 'edit', 'delete'],
      },
      {
        module: 'tenants',
        permissionModule: 'tenant',
        actions: ['create', 'view', 'edit', 'delete'],
      },
      {
        module: 'jobpositions',
        permissionModule: 'job-position',
        actions: ['create', 'view', 'edit', 'delete'],
      },
      {
        module: 'departments',
        permissionModule: 'department',
        actions: ['create', 'view', 'edit', 'delete'],
      },
      {
        module: 'categories',
        permissionModule: 'category',
        actions: ['create', 'view', 'edit', 'delete'],
      },
      {
        module: 'locations',
        permissionModule: 'location',
        actions: ['create', 'view', 'edit', 'delete'],
      },
      {
        module: 'vendors',
        permissionModule: 'vendor',
        actions: ['create', 'view', 'edit', 'delete'],
      },
      {
        module: 'reporting-groups',
        permissionModule: 'reporting-group',
        actions: ['create', 'view', 'edit', 'delete'],
      },
      {
        module: 'items',
        permissionModule: 'item',
        actions: ['create', 'view', 'edit', 'delete'],
      },
    ];

    const allPermissions = modules.flatMap((mod) =>
      mod.actions.map((action) => ({
        name: `${action}-${mod.permissionModule}`,
        module: mod.module,
      })),
    );

    const existing = await repo.count();
    if (existing === 0) {
      await repo.save(allPermissions);
      console.log(`✅ Seeded ${allPermissions.length} permissions.`);
      return;
    }

    let inserted = 0;
    for (const permissionSeed of allPermissions) {
      let permission = await repo.findOne({ where: { name: permissionSeed.name } });
      if (!permission) {
        await repo.save(repo.create(permissionSeed));
        inserted += 1;
        continue;
      }
      if (!permission.module) {
        permission.module = permissionSeed.module || resolvePermissionModuleName(permission.name);
        await repo.save(permission);
      }
    }

    if (inserted > 0) {
      console.log(`✅ Inserted ${inserted} missing permission(s).`);
    } else {
      console.log('ℹ️  Permissions already up to date.');
    }
  }
}
