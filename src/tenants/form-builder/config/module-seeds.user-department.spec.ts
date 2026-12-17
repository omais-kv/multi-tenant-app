import {
  FORM_BUILDER_MODULE_SEEDS,
  USER_DEPARTMENT_FIELD_ID,
  USER_DEPARTMENT_FIELD_KEY,
  ensureUserDepartmentSeedField,
} from './module-seeds';

describe('Department default field on Users', () => {
  it('is seeded once on the users module as a departments dropdown, right before Job Position', () => {
    const seed = FORM_BUILDER_MODULE_SEEDS.find((m) => m.slug === 'users');
    const fields: any[] = [...(seed?.defaultFields || [])];
    const matches = fields.filter((f) => f.key === USER_DEPARTMENT_FIELD_KEY);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      id: USER_DEPARTMENT_FIELD_ID,
      label: 'Department',
      type: 'dropdown',
      isRequired: true,
      isEditable: false,
      optionSource: { type: 'dynamic', endpoint: 'departments' },
    });
    const jobPositionIndex = fields.findIndex((f) => f.key === 'jobPosition');
    expect(jobPositionIndex).toBeGreaterThan(0);
    expect(fields.indexOf(matches[0])).toBe(jobPositionIndex - 1);
  });

  it('omits Address, Phone Number and Location, and locks Username', () => {
    const seed = FORM_BUILDER_MODULE_SEEDS.find((m) => m.slug === 'users');
    const keys = (seed?.defaultFields || []).map((f) => f.key);
    expect(keys).not.toContain('address');
    expect(keys).not.toContain('phoneNumber');
    expect(keys).not.toContain('location');

    const username = (seed?.defaultFields || []).find((f) => f.key === 'username');
    expect(username).toMatchObject({ isEditable: false });
  });

  describe('ensureUserDepartmentSeedField', () => {
    const legacy = () => [
      { id: 'fld_name', fieldKey: 'name', name: 'name', sortOrder: 0 },
      { id: 'fld_role', fieldKey: 'role', name: 'role', systemMappingKey: 'role_id', sortOrder: 1 },
      {
        id: 'fld_job',
        fieldKey: 'jobPosition',
        name: 'jobPosition',
        systemMappingKey: 'job_position_id',
        sortOrder: 2,
      },
      { id: 'fld_is_active_users', fieldKey: 'is_active', name: 'is_active', sortOrder: 3 },
    ];

    it('inserts the dropdown right before Job Position in a legacy users schema', () => {
      const { fields, changed } = ensureUserDepartmentSeedField(legacy(), 'users');
      expect(changed).toBe(true);
      expect(fields.map((f: any) => f.fieldKey)).toEqual([
        'name',
        'role',
        'department',
        'jobPosition',
        'is_active',
      ]);
      expect(fields[2]).toMatchObject({
        id: USER_DEPARTMENT_FIELD_ID,
        label: 'Department',
        fieldTypeName: 'dropdown',
        isRequired: true,
        isSystemField: false,
        optionSource: {
          type: 'dynamic',
          endpoint: 'departments',
          response: { dataPath: 'data', labelKey: 'name', valueKey: 'id' },
        },
      });
    });

    it('is idempotent once the department field exists in the right place', () => {
      const first = ensureUserDepartmentSeedField(legacy(), 'users');
      expect(first.changed).toBe(true);
      const second = ensureUserDepartmentSeedField(first.fields, 'users');
      expect(second.changed).toBe(false);
      expect(second.fields.filter((f: any) => f.fieldKey === USER_DEPARTMENT_FIELD_KEY)).toHaveLength(1);
    });

    it('moves a department field that was previously appended at the end', () => {
      const misplaced = [
        ...legacy(),
        {
          id: USER_DEPARTMENT_FIELD_ID,
          fieldKey: USER_DEPARTMENT_FIELD_KEY,
          name: USER_DEPARTMENT_FIELD_KEY,
          label: 'Department',
          sortOrder: 99,
        },
      ];
      const { fields, changed } = ensureUserDepartmentSeedField(misplaced, 'users');
      expect(changed).toBe(true);
      expect(fields.map((f: any) => f.fieldKey)).toEqual([
        'name',
        'role',
        'department',
        'jobPosition',
        'is_active',
      ]);
      expect(fields.map((f: any) => f.sortOrder)).toEqual([0, 1, 2, 3, 4]);
    });

    it('reindexes when department is already before job position but sortOrder is stale', () => {
      const stale = [
        { id: 'fld_name', fieldKey: 'name', name: 'name', sortOrder: 0 },
        { id: 'fld_role', fieldKey: 'role', name: 'role', sortOrder: 1 },
        {
          id: USER_DEPARTMENT_FIELD_ID,
          fieldKey: USER_DEPARTMENT_FIELD_KEY,
          name: USER_DEPARTMENT_FIELD_KEY,
          sortOrder: 99,
        },
        {
          id: 'fld_job',
          fieldKey: 'jobPosition',
          name: 'jobPosition',
          systemMappingKey: 'job_position_id',
          sortOrder: 2,
        },
      ];
      const { fields, changed } = ensureUserDepartmentSeedField(stale, 'users');
      expect(changed).toBe(true);
      expect(fields.map((f: any) => f.fieldKey)).toEqual(['name', 'role', 'department', 'jobPosition']);
      expect(fields.map((f: any) => f.sortOrder)).toEqual([0, 1, 2, 3]);
    });

    it('inserts before Active when Job Position is missing', () => {
      const withoutJob = [
        { id: 'fld_name', fieldKey: 'name', name: 'name' },
        { id: 'fld_is_active_users', fieldKey: 'is_active', name: 'is_active' },
      ];
      const { fields, changed } = ensureUserDepartmentSeedField(withoutJob, 'users');
      expect(changed).toBe(true);
      expect(fields.map((f: any) => f.fieldKey)).toEqual(['name', 'department', 'is_active']);
    });

    it('ignores non-users modules and empty schemas', () => {
      expect(ensureUserDepartmentSeedField(legacy(), 'items').changed).toBe(false);
      expect(ensureUserDepartmentSeedField([], 'users')).toEqual({ fields: [], changed: false });
    });
  });
});
