import {
  ACTIVE_FIELD_KEY,
  FORM_BUILDER_MODULE_SEEDS,
  ITEM_CATEGORY_FIELD_ID,
  ITEM_CATEGORY_FIELD_KEY,
  ensureActiveSeedField,
  ensureCategoryDescriptionSeedField,
  ensureItemCategorySeedField,
  resolveFormBuilderModuleType,
} from './module-seeds';

describe('Categories module seed', () => {
  const seed = FORM_BUILDER_MODULE_SEEDS.find((m) => m.slug === 'categories');

  it('is registered as a dynamic form-builder module named Categories', () => {
    expect(seed).toMatchObject({ slug: 'categories', name: 'Categories', type: 'dynamic' });
    expect(resolveFormBuilderModuleType('categories')).toBe('dynamic');
  });

  it('has a required Category Name system field mapped to `name`', () => {
    const name = (seed?.defaultFields || []).find((f) => f.key === 'name');
    expect(name).toMatchObject({
      label: 'Category Name',
      name: 'name',
      type: 'text',
      isRequired: true,
      isSystemField: true,
      systemMappingKey: 'name',
    });
  });

  it('has Description and Active between Category Name and Active', () => {
    const fields = seed?.defaultFields || [];
    expect(fields.map((f) => f.key)).toEqual(['name', 'description', ACTIVE_FIELD_KEY]);
    expect(fields[1]).toMatchObject({
      id: 'fld_description_categories',
      label: 'Description',
      type: 'textarea',
      isSystemField: true,
      systemMappingKey: 'description',
    });
    expect(fields[2]).toMatchObject({
      id: 'fld_is_active_categories',
      label: 'Active',
      type: 'radio',
      systemMappingKey: 'is_active',
    });
  });

  it('backfills Active into an existing categories form exactly once', () => {
    const existing = [{ id: 'fld_name', fieldKey: 'name', name: 'name', systemMappingKey: 'name' }];
    const first = ensureActiveSeedField(existing, 'categories');
    expect(first.changed).toBe(true);
    expect(first.fields.find((f: any) => f.id === 'fld_is_active_categories')).toBeTruthy();
    expect(ensureActiveSeedField(first.fields, 'categories').changed).toBe(false);
  });
});

describe('Category Description backfill (existing tenants)', () => {
  const legacy = [
    { id: 'fld_name', fieldKey: 'name', name: 'name', label: 'Category Name', systemMappingKey: 'name' },
    { id: 'fld_is_active_categories', fieldKey: 'is_active', name: 'is_active', systemMappingKey: 'is_active' },
  ];

  it('inserts Description right after Category Name and before Active, only once', () => {
    const first = ensureCategoryDescriptionSeedField(legacy, 'categories');
    expect(first.changed).toBe(true);
    expect(first.fields.map((f: any) => f.id)).toEqual([
      'fld_name',
      'fld_description_categories',
      'fld_is_active_categories',
    ]);
    expect(ensureCategoryDescriptionSeedField(first.fields, 'categories').changed).toBe(false);
  });

  it('ignores other modules and empty schemas', () => {
    expect(ensureCategoryDescriptionSeedField(legacy, 'departments').changed).toBe(false);
    expect(ensureCategoryDescriptionSeedField([], 'categories').changed).toBe(false);
  });
});

describe('Items Category dropdown seed', () => {
  const itemsSeed = FORM_BUILDER_MODULE_SEEDS.find((m) => m.slug === 'items');

  it('includes Category dropdown after Vendor by default', () => {
    const keys = (itemsSeed?.defaultFields || []).map((f) => f.key);
    expect(keys).toContain(ITEM_CATEGORY_FIELD_KEY);
    expect(keys.indexOf(ITEM_CATEGORY_FIELD_KEY)).toBeGreaterThan(keys.indexOf('vendor_id'));
    expect(keys.indexOf(ITEM_CATEGORY_FIELD_KEY)).toBeLessThan(keys.indexOf('reporting_group'));

    const category = (itemsSeed?.defaultFields || []).find((f) => f.key === ITEM_CATEGORY_FIELD_KEY);
    expect(category).toMatchObject({
      id: ITEM_CATEGORY_FIELD_ID,
      label: 'Category',
      type: 'dropdown',
      isRequired: true,
      isEditable: false,
      isSystemField: true,
      systemMappingKey: ITEM_CATEGORY_FIELD_KEY,
      optionSource: {
        type: 'dynamic',
        method: 'GET',
        endpoint: 'categories',
        response: { dataPath: 'data', labelKey: 'name', valueKey: 'id' },
      },
    });

    const itemName = (itemsSeed?.defaultFields || []).find((f) => f.key === 'item_name');
    expect(itemName).toMatchObject({ isEditable: false, isSystemField: true });
  });

  it('backfills Category onto a legacy items form after Vendor', () => {
    const legacy = [
      { id: 'fld_vendor', fieldKey: 'vendor_id', name: 'vendor_id' },
      { id: 'fld_reporting_group_items', fieldKey: 'reporting_group', name: 'reporting_group' },
      { id: 'fld_is_active_items', fieldKey: 'is_active', name: 'is_active' },
    ];
    const first = ensureItemCategorySeedField(legacy, 'items');
    expect(first.changed).toBe(true);
    expect(first.fields.map((f: any) => f.fieldKey || f.name)).toEqual([
      'vendor_id',
      ITEM_CATEGORY_FIELD_KEY,
      'reporting_group',
      'is_active',
    ]);
    expect(ensureItemCategorySeedField(first.fields, 'items').changed).toBe(false);
    expect(first.fields.find((f: any) => f.fieldKey === ITEM_CATEGORY_FIELD_KEY)).toMatchObject({
      isRequired: true,
      isEditable: false,
    });
    expect(ensureItemCategorySeedField(legacy, 'vendors').changed).toBe(false);
  });
});

describe('Vendors default field locks', () => {
  it('locks Vendor Name by default', () => {
    const seed = FORM_BUILDER_MODULE_SEEDS.find((m) => m.slug === 'vendors');
    const vendorName = (seed?.defaultFields || []).find((f) => f.key === 'vendor_name');
    expect(vendorName).toMatchObject({
      label: 'Vendor Name',
      isEditable: false,
      isSystemField: true,
      systemMappingKey: 'vendor_name',
    });
  });
});
