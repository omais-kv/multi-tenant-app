import {
  FORM_BUILDER_MODULE_SEEDS,
  REPORTING_GROUP_FIELD_ID,
  REPORTING_GROUP_FIELD_KEY,
  ensureReportingGroupSeedField,
} from './module-seeds';

describe('Reporting Group default field on Items', () => {
  it('is seeded once on the items module as a reporting-groups dropdown, right after Vendor', () => {
    const seed = FORM_BUILDER_MODULE_SEEDS.find((m) => m.slug === 'items');
    const fields: any[] = [...(seed?.defaultFields || [])];
    const matches = fields.filter((f) => f.key === REPORTING_GROUP_FIELD_KEY);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      label: 'Reporting Group',
      type: 'dropdown',
      isEditable: false,
      optionSource: { type: 'dynamic', endpoint: 'reporting-groups' },
    });
    const vendorIndex = fields.findIndex((f) => f.key === 'vendor_id');
    const categoryIndex = fields.findIndex((f) => f.key === 'category_id');
    // Category sits between Vendor and Reporting Group on the default Items form.
    expect(categoryIndex).toBe(vendorIndex + 1);
    expect(fields.indexOf(matches[0])).toBe(categoryIndex + 1);
  });

  describe('ensureReportingGroupSeedField', () => {
    const legacy = () => [
      { id: 'fld_name', fieldKey: 'item_name', name: 'item_name', sortOrder: 0 },
      { id: 'fld_vendor', fieldKey: 'vendor_id', name: 'vendor_id', sortOrder: 1 },
      { id: 'fld_img', fieldKey: 'image_upload', name: 'image_upload', sortOrder: 2 },
      { id: 'fld_is_active_items', fieldKey: 'is_active', name: 'is_active', sortOrder: 3 },
    ];

    it('inserts the dropdown right after Vendor in a legacy items schema', () => {
      const { fields, changed } = ensureReportingGroupSeedField(legacy(), 'items');
      expect(changed).toBe(true);
      expect(fields.map((f: any) => f.fieldKey)).toEqual([
        'item_name',
        'vendor_id',
        'reporting_group',
        'image_upload',
        'is_active',
      ]);
      expect(fields[2]).toMatchObject({
        id: REPORTING_GROUP_FIELD_ID,
        label: 'Reporting Group',
        fieldTypeName: 'dropdown',
        isRequired: false,
        isEditable: false,
        isSystemField: false,
        optionSource: {
          type: 'dynamic',
          endpoint: 'reporting-groups',
          response: { dataPath: 'data', labelKey: 'name', valueKey: 'id' },
        },
        sortOrder: 2,
      });
    });

    it('falls back to before the Active toggle when there is no Vendor field', () => {
      const fields = legacy().filter((f) => f.fieldKey !== 'vendor_id');
      const result = ensureReportingGroupSeedField(fields, 'items');
      expect(result.fields.map((f: any) => f.fieldKey)).toEqual([
        'item_name',
        'image_upload',
        'reporting_group',
        'is_active',
      ]);
    });

    it('is idempotent and does not duplicate a seeded field with a random id', () => {
      const seeded = [
        { id: 'fld_vendor', fieldKey: 'vendor_id' },
        {
          id: 'fld_1767000000_abc123',
          fieldKey: 'reporting_group',
          label: 'Reporting Group',
          optionSource: { type: 'dynamic', endpoint: 'reporting-groups' },
        },
      ];
      const first = ensureReportingGroupSeedField(seeded, 'items');
      expect(first.changed).toBe(false);
      expect(first.fields).toHaveLength(2);

      const added = ensureReportingGroupSeedField(legacy(), 'items');
      const second = ensureReportingGroupSeedField(added.fields, 'items');
      expect(second.changed).toBe(false);
      expect(second.fields).toHaveLength(5);
    });

    it('detects an existing field by label only', () => {
      const fields = [
        {
          id: 'fld_x',
          label: 'Reporting Group',
          fieldKey: 'custom_rg',
          optionSource: { type: 'dynamic', endpoint: 'reporting-groups' },
        },
      ];
      expect(ensureReportingGroupSeedField(fields, 'items').changed).toBe(false);
    });

    it('repoints an existing Reporting Group field from the legacy reporting-categories source', () => {
      const fields = [
        { id: 'fld_vendor', fieldKey: 'vendor_id' },
        {
          id: 'fld_rg',
          fieldKey: 'reporting_group',
          label: 'Reporting Group',
          fieldTypeName: 'dropdown',
          optionSource: {
            type: 'dynamic',
            method: 'GET',
            endpoint: 'reporting-categories',
            response: { dataPath: 'data', labelKey: 'name', valueKey: 'id' },
          },
        },
      ];
      const { fields: next, changed } = ensureReportingGroupSeedField(fields, 'items');
      expect(changed).toBe(true);
      expect(next).toHaveLength(2);
      expect(next[1].optionSource).toEqual({
        type: 'dynamic',
        method: 'GET',
        endpoint: 'reporting-groups',
        response: { dataPath: 'data', labelKey: 'name', valueKey: 'id' },
      });
      expect(ensureReportingGroupSeedField(next, 'items').changed).toBe(false);
    });

    it('adds the reporting-groups source when an existing Reporting Group field has none', () => {
      const fields = [{ id: 'fld_rg', fieldKey: 'reporting_group' }];
      const { fields: next, changed } = ensureReportingGroupSeedField(fields, 'items');
      expect(changed).toBe(true);
      expect(next[0].optionSource).toMatchObject({ type: 'dynamic', endpoint: 'reporting-groups' });
    });

    it('keeps a custom non-legacy source on an existing Reporting Group field', () => {
      const fields = [
        { id: 'fld_rg', fieldKey: 'reporting_group', optionSource: { type: 'dynamic', endpoint: 'locations' } },
      ];
      expect(ensureReportingGroupSeedField(fields, 'items').changed).toBe(false);
    });

    it('leaves other modules and empty schemas alone', () => {
      expect(ensureReportingGroupSeedField(legacy(), 'vendors').changed).toBe(false);
      expect(ensureReportingGroupSeedField(legacy(), 'users').changed).toBe(false);
      expect(ensureReportingGroupSeedField([], 'items')).toEqual({ fields: [], changed: false });
    });
  });
});