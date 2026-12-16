import {
  ALL_PLAN_MODULE_KEYS,
  CORE_PLAN_MODULE_KEYS,
  normalizePlanModules,
  resolveModuleFromPath,
  serializePlanModules,
} from './plan-modules';

describe('plan-modules', () => {
  it('treats an empty list as all modules and always keeps dashboard + reporting-groups', () => {
    expect(normalizePlanModules([])).toEqual(ALL_PLAN_MODULE_KEYS);
    expect(normalizePlanModules(['users'])).toEqual(['dashboard', 'users', 'reporting-groups']);
  });

  it('includes form-builder and reporting-groups in the core modules seeded on every plan', () => {
    expect(CORE_PLAN_MODULE_KEYS).toContain('form-builder');
    expect(CORE_PLAN_MODULE_KEYS).toContain('reporting-groups');
    expect(ALL_PLAN_MODULE_KEYS).toContain('form-builder');
  });

  it('ignores unknown keys', () => {
    expect(normalizePlanModules(['users', 'not-a-module'])).toEqual([
      'dashboard',
      'users',
      'reporting-groups',
    ]);
  });

  it('keeps reporting-groups when items is enabled', () => {
    expect(normalizePlanModules(['items'])).toEqual(['dashboard', 'items', 'reporting-groups']);
  });

  it('maps tenant API paths to module keys', () => {
    expect(resolveModuleFromPath('/api/data-collection/assignments/my-work')).toBe('data-collection');
    expect(resolveModuleFromPath('/api/tenant/acme/items?page=1')).toBe('items');
    expect(resolveModuleFromPath('/api/modules')).toBe('form-builder');
    expect(resolveModuleFromPath('/api/forms/12')).toBe('form-builder');
    expect(resolveModuleFromPath('/api/reporting-categories')).toBe('reporting-groups');
    expect(resolveModuleFromPath('/api/departments')).toBe('jobpositions');
    expect(resolveModuleFromPath('/api/tenant/acme/departments/3')).toBe('jobpositions');
    expect(resolveModuleFromPath('/api/categories')).toBe('items');
    expect(resolveModuleFromPath('/api/tenant/acme/categories/3')).toBe('items');
    expect(resolveModuleFromPath('/api/login')).toBeNull();
  });

  it('serializes enabled flags for the Angular sidebar', () => {
    const modules = serializePlanModules(['dashboard', 'users']);
    expect(modules.find((module) => module.key === 'users')?.enabled).toBe(true);
    expect(modules.find((module) => module.key === 'data-collection')?.enabled).toBe(false);
  });
});
