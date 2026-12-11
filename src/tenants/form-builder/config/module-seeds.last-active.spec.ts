import {
  FORM_BUILDER_MODULE_SEEDS,
  LAST_ACTIVE_FIELD_ID,
  LAST_ACTIVE_FIELD_KEY,
  ensureLastActiveSeedField,
} from './module-seeds';

describe('users Last active is API-only (not a form field)', () => {
  const seed = FORM_BUILDER_MODULE_SEEDS.find((module) => module.slug === 'users');

  it('does not include Last active in the users default field seed', () => {
    expect(seed).toBeDefined();
    const lastActive = (seed?.defaultFields || []).find((field) => field.key === LAST_ACTIVE_FIELD_KEY);
    expect(lastActive).toBeUndefined();
  });

  it('strips a previously seeded Last active field from users schemas', () => {
    const existing = [
      { id: 'fld_name', fieldKey: 'name', name: 'name', label: 'Name', sortOrder: 0 },
      {
        id: LAST_ACTIVE_FIELD_ID,
        fieldKey: LAST_ACTIVE_FIELD_KEY,
        name: LAST_ACTIVE_FIELD_KEY,
        label: 'Last active',
        sortOrder: 1,
      },
      { id: 'fld_is_active_users', fieldKey: 'is_active', name: 'is_active', sortOrder: 2 },
    ];

    const first = ensureLastActiveSeedField(existing, 'users');
    expect(first.changed).toBe(true);
    expect(first.fields.map((field) => field.id)).toEqual(['fld_name', 'fld_is_active_users']);
    expect(first.fields[1].sortOrder).toBe(1);
    expect(ensureLastActiveSeedField(first.fields, 'users').changed).toBe(false);
  });

  it('ignores non-users modules and empty schemas', () => {
    expect(ensureLastActiveSeedField([{ id: 'a', label: 'Last active' }], 'items').changed).toBe(false);
    expect(ensureLastActiveSeedField([], 'users').changed).toBe(false);
  });
});
