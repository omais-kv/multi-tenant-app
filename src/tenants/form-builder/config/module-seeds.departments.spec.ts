import {
  ACTIVE_FIELD_KEY,
  FORM_BUILDER_MODULE_SEEDS,
  ensureActiveSeedField,
  ensureDepartmentDescriptionSeedField,
  resolveFormBuilderModuleType,
} from './module-seeds';

describe('Departments module seed', () => {
  const seed = FORM_BUILDER_MODULE_SEEDS.find((m) => m.slug === 'departments');

  it('is registered as a dynamic form-builder module named Departments', () => {
    expect(seed).toMatchObject({ slug: 'departments', name: 'Departments', type: 'dynamic' });
    expect(resolveFormBuilderModuleType('departments')).toBe('dynamic');
  });

  it('has a required Department Name system field mapped to `name`', () => {
    const name = (seed?.defaultFields || []).find((f) => f.key === 'name');
    expect(name).toMatchObject({
      label: 'Department Name',
      name: 'name',
      type: 'text',
      isRequired: true,
      isSystemField: true,
      systemMappingKey: 'name',
    });
  });

  it('has the Active radio (Yes default) with the stable id fld_is_active_departments', () => {
    const active = (seed?.defaultFields || []).find((f) => f.key === ACTIVE_FIELD_KEY);
    expect(active).toMatchObject({
      id: 'fld_is_active_departments',
      label: 'Active',
      type: 'radio',
      isSystemField: true,
      systemMappingKey: 'is_active',
      defaultValue: true,
    });
    expect((active as any).options).toEqual([
      { label: 'Yes', value: 'true', isDefault: true },
      { label: 'No', value: 'false', isDefault: false },
    ]);
  });

  it('has an optional Description textarea mapped to `description`, between Department Name and Active', () => {
    const fields = seed?.defaultFields || [];
    expect(fields.map((f) => f.key)).toEqual(['name', 'description', ACTIVE_FIELD_KEY]);
    expect(fields[1]).toMatchObject({
      id: 'fld_description_departments',
      label: 'Description',
      name: 'description',
      type: 'textarea',
      isRequired: false,
      isSystemField: true,
      systemMappingKey: 'description',
    });
  });

  it('backfills Active into an existing departments form exactly once', () => {
    const existing = [{ id: 'fld_name', fieldKey: 'name', name: 'name', systemMappingKey: 'name' }];
    const first = ensureActiveSeedField(existing, 'departments');
    expect(first.changed).toBe(true);
    expect(first.fields.find((f: any) => f.id === 'fld_is_active_departments')).toBeTruthy();
    expect(ensureActiveSeedField(first.fields, 'departments').changed).toBe(false);
  });
});

describe('Department Description backfill (existing tenants)', () => {
  const legacy = [
    { id: 'fld_name', fieldKey: 'name', name: 'name', label: 'Department Name', systemMappingKey: 'name' },
    { id: 'fld_is_active_departments', fieldKey: 'is_active', name: 'is_active', systemMappingKey: 'is_active' },
  ];

  it('inserts Description right after Department Name and before Active, only once', () => {
    const first = ensureDepartmentDescriptionSeedField(legacy, 'departments');
    expect(first.changed).toBe(true);
    expect(first.fields.map((f: any) => f.id)).toEqual(['fld_name', 'fld_description_departments', 'fld_is_active_departments']);
    expect(first.fields[1]).toMatchObject({
      fieldKey: 'description',
      fieldTypeName: 'textarea',
      isRequired: false,
      isSystemField: true,
      systemMappingKey: 'description',
    });

    const second = ensureDepartmentDescriptionSeedField(first.fields, 'departments');
    expect(second.changed).toBe(false);
    expect(second.fields.filter((f: any) => f.fieldKey === 'description')).toHaveLength(1);
  });

  it('does not duplicate a Description field the tenant already added, but moves it after Department Name if it was before', () => {
    const custom = [{ id: 'fld_custom_desc', fieldKey: 'description', label: 'Description' }, ...legacy];
    const moved = ensureDepartmentDescriptionSeedField(custom, 'departments');
    expect(moved.changed).toBe(true);
    expect(moved.fields.map((f: any) => f.id)).toEqual(['fld_name', 'fld_custom_desc', 'fld_is_active_departments']);

    const elsewhere = [legacy[0], legacy[1], { id: 'fld_custom_desc', fieldKey: 'description' }];
    const kept = ensureDepartmentDescriptionSeedField(elsewhere, 'departments');
    expect(kept.changed).toBe(false);
    expect(kept.fields).toBe(elsewhere);
  });

  it('falls back to just before Active when there is no name field, and ignores other modules and empty schemas', () => {
    const noName = ensureDepartmentDescriptionSeedField([legacy[1]], 'departments');
    expect(noName.fields.map((f: any) => f.id)).toEqual(['fld_description_departments', 'fld_is_active_departments']);

    expect(ensureDepartmentDescriptionSeedField(legacy, 'vendors').changed).toBe(false);
    expect(ensureDepartmentDescriptionSeedField([], 'departments').changed).toBe(false);
  });
});
