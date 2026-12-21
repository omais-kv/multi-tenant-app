import { DataSource } from 'typeorm';
import { tenantDatabaseConfig } from '../../config/tenant-database.config';
import { installTenantAuditTriggers } from '../helpers/tenant-audit';
import { DEFAULT_TENANT_PERMISSION_NAMES } from '../../tenants/permission/default-tenant-permissions';

export const tenantConnections: Record<string, DataSource> = {};

export async function getTenantDataSource(dbName: string): Promise<DataSource> {
  const existing = tenantConnections[dbName];
  if (existing?.isInitialized) {
    return existing;
  }

  const dataSource = new DataSource(tenantDatabaseConfig(dbName));
  await dataSource.initialize();

  // Retroactively mark any bootstrap admin users created before the isSystem column existed.
  // Safe to run on every fresh connection — only affects rows that are not yet flagged.
  try {
    await dataSource.query(`
      UPDATE users u
      SET is_system = true
      FROM roles r
      WHERE u.role_id = r.id
        AND r.name = 'Admin'
        AND u.email LIKE 'admin@%.com'
        AND u.is_system = false
    `);
  } catch {
    // Column may not exist yet on very first sync; TypeORM synchronize will add it on next init.
  }

  // Backfill permission.module for rows created before the column existed.
  try {
    await dataSource.query(`
      ALTER TABLE permissions
      ADD COLUMN IF NOT EXISTS module VARCHAR(100)
    `);
    await dataSource.query(`
      UPDATE permissions
      SET module = CASE
        WHEN name ~ '(^|-)dc-' THEN 'data-collection'
        WHEN name LIKE '%-form' OR name LIKE '%-form-%' THEN 'form-builder'
        WHEN name LIKE '%-reporting-category' OR name LIKE '%-reporting-group' THEN 'reporting-groups'
        WHEN name LIKE '%-job-position' THEN 'jobpositions'
        WHEN name LIKE '%-department' THEN 'departments'
        WHEN name LIKE '%-reporting-category' THEN 'reporting-groups'
        WHEN name LIKE '%-category' THEN 'categories'
        WHEN name LIKE '%-permission' THEN 'roles'
        WHEN name LIKE '%-role' THEN 'roles'
        WHEN name LIKE '%-user' THEN 'users'
        WHEN name LIKE '%-location' THEN 'locations'
        WHEN name LIKE '%-vendor' THEN 'vendors'
        WHEN name LIKE '%-item' THEN 'items'
        WHEN name LIKE '%-plan'
          OR name LIKE '%-subscription'
          OR name LIKE '%-invoice' THEN 'billing'
        WHEN name LIKE '%-tenant' THEN 'tenants'
        WHEN name LIKE '%-mail' OR name LIKE '%email-template%' THEN 'mail'
        ELSE 'general'
      END
      WHERE module IS NULL
    `);
  } catch {
    // Table may not exist yet on very first sync.
  }

  // Departments module: add its permissions to tenants created before the module existed.
  // Only newly inserted permission rows are granted (Admin and Employee get all four),
  // so a role that later has them removed on purpose is not re-granted on every connection.
  try {
    await dataSource.query(`
      WITH inserted AS (
        INSERT INTO permissions (name, module)
        SELECT v.name, 'departments'
        FROM (VALUES
          ('create-department'),
          ('view-department'),
          ('edit-department'),
          ('delete-department')
        ) AS v(name)
        WHERE NOT EXISTS (SELECT 1 FROM permissions p WHERE p.name = v.name)
        RETURNING id, name
      )
      INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, i.id
      FROM inserted i
      JOIN roles r ON r.name = 'Admin'
      UNION
      SELECT r.id, i.id
      FROM inserted i
      JOIN roles r ON r.name = 'Employee'
    `);
  } catch {
    // Tables may not exist yet on very first sync, or a parallel connection already inserted the rows.
  }

  // Categories module: add its permissions to tenants created before the module existed.
  try {
    await dataSource.query(`
      WITH inserted AS (
        INSERT INTO permissions (name, module)
        SELECT v.name, 'categories'
        FROM (VALUES
          ('create-category'),
          ('view-category'),
          ('edit-category'),
          ('delete-category')
        ) AS v(name)
        WHERE NOT EXISTS (SELECT 1 FROM permissions p WHERE p.name = v.name)
        RETURNING id, name
      )
      INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, i.id
      FROM inserted i
      JOIN roles r ON r.name = 'Admin'
      UNION
      SELECT r.id, i.id
      FROM inserted i
      JOIN roles r ON r.name = 'Employee'
    `);
  } catch {
    // Tables may not exist yet on very first sync, or a parallel connection already inserted the rows.
  }

  // Existing tenants still have the old limited Employee role until this backfill runs.
  // Users forms call GET /roles, which requires view-role.
  try {
    const defaultPermissionNames = DEFAULT_TENANT_PERMISSION_NAMES.map(
      (name) => `'${name.replace(/'/g, "''")}'`,
    ).join(', ');
    await dataSource.query(`
      INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, p.id
      FROM roles r
      CROSS JOIN permissions p
      WHERE r.name IN ('Admin', 'Employee')
        AND p.name IN (${defaultPermissionNames})
        AND NOT EXISTS (
          SELECT 1
          FROM role_permissions rp
          WHERE rp.role_id = r.id
            AND rp.permission_id = p.id
        )
    `);
  } catch {
    // Tables may not exist yet on very first sync.
  }

  await installTenantAuditTriggers(dataSource);

  tenantConnections[dbName] = dataSource;
  console.log(`✅ Tenant DB connected: ${dbName}`);

  return dataSource;
}
