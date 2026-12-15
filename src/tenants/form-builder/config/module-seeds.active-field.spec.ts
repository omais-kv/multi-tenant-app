import { BadRequestException } from '@nestjs/common';
import {
  ACTIVE_FIELD_KEY,
  ACTIVE_FIELD_MODULE_SLUGS,
  FORM_BUILDER_MODULE_SEEDS,
  ensureActiveSeedField,
  toggleFieldSchemaExtras,
} from './module-seeds';
import { DynamicFieldsService } from '../services/dynamic-fields.service';

describe('Active (is_active) default field', () => {
  it('is seeded as a system radio Yes/No (default Yes) in users, items, vendors and departments', () => {
    for (const slug of ACTIVE_FIELD_MODULE_SLUGS) {
      const seed = FORM_BUILDER_MODULE_SEEDS.find((m) => m.slug === slug);
      const active = (seed?.defaultFields || []).filter((f: any) => f.key === ACTIVE_FIELD_KEY || f.name === ACTIVE_FIELD_KEY);
      expect(active).toHaveLength(1);
      expect(active[0]).toMatchObject({ label: 'Active', type: 'radio' });
      expect((active[0] as any).options).toEqual([
        { label: 'Yes', value: 'true', isDefault: true },
        { label: 'No', value: 'false', isDefault: false },
      ]);
      expect(toggleFieldSchemaExtras(active[0] as any)).toEqual({ defaultValue: true });
    }
    expect([...ACTIVE_FIELD_MODULE_SLUGS].sort()).toEqual([
      'categories',
      'departments',
      'items',
      'users',
      'vendors',
    ]);
  });

  it('toggleFieldSchemaExtras only applies to the Active radio field', () => {
    expect(toggleFieldSchemaExtras({ type: 'text' } as any)).toEqual({});
    expect(toggleFieldSchemaExtras({ key: 'is_active', type: 'radio', defaultValue: false } as any)).toEqual({
      defaultValue: false,
    });
  });

  describe('ensureActiveSeedField', () => {
    const legacy = () => [{ id: 'fld_a', fieldKey: 'a', name: 'a', sortOrder: 1 }];

    it('appends the Active radio (Yes/No) to a legacy schema for each module', () => {
      for (const slug of ACTIVE_FIELD_MODULE_SLUGS) {
        const { fields, changed } = ensureActiveSeedField(legacy(), slug);
        expect(changed).toBe(true);
        expect(fields).toHaveLength(2);
        expect(fields[1]).toMatchObject({
          id: `fld_is_active_${slug}`,
          fieldKey: 'is_active',
          label: 'Active',
          fieldTypeName: 'radio',
          isSystemField: true,
          systemMappingKey: 'is_active',
          isShow: true,
          defaultValue: true,
          isRequired: false,
        });
      }
    });

    it('is idempotent', () => {
      const first = ensureActiveSeedField(legacy(), 'vendors');
      const second = ensureActiveSeedField(first.fields, 'vendors');
      expect(second.changed).toBe(false);
      expect(second.fields).toHaveLength(2);
    });

    it('converts an earlier toggle Active field to radio in place (same id and position)', () => {
      const existing = [
        { id: 'fld_a', fieldKey: 'a', name: 'a' },
        {
          id: 'fld_is_active_users',
          fieldKey: 'is_active',
          name: 'is_active',
          fieldTypeName: 'toggle',
          isSystemField: true,
          systemMappingKey: 'is_active',
          defaultValue: true,
        },
        { id: 'fld_b', fieldKey: 'b', name: 'b' },
      ];
      const { fields, changed } = ensureActiveSeedField(existing, 'users');
      expect(changed).toBe(true);
      expect(fields.map((f: any) => f.id)).toEqual(['fld_a', 'fld_is_active_users', 'fld_b']);
      expect(fields[1]).toMatchObject({
        fieldTypeName: 'radio',
        isSystemField: true,
        systemMappingKey: 'is_active',
        defaultValue: true,
      });
      expect(fields[1].options.map((o: any) => [o.label, o.value])).toEqual([
        ['Yes', 'true'],
        ['No', 'false'],
      ]);

      const again = ensureActiveSeedField(fields, 'users');
      expect(again.changed).toBe(false);
    });

    it('does not duplicate, and upgrades to radio, when a field with the same key exists under another id', () => {
      const existing = [{ id: 'fld_custom', fieldKey: 'is_active', name: 'is_active' }];
      const { fields, changed } = ensureActiveSeedField(existing, 'items');
      expect(changed).toBe(true);
      expect(fields).toHaveLength(1);
      expect(fields[0]).toMatchObject({ id: 'fld_custom', fieldTypeName: 'radio' });
    });

    it('skips other modules and empty schemas', () => {
      expect(ensureActiveSeedField(legacy(), 'locations').changed).toBe(false);
      expect(ensureActiveSeedField([], 'users').changed).toBe(false);
      expect(ensureActiveSeedField(undefined as any, 'users').changed).toBe(false);
    });
  });

  describe('DynamicFieldsService.parseBooleanFlag', () => {
    const svc = new DynamicFieldsService();

    it('returns undefined for empty values', () => {
      expect(svc.parseBooleanFlag(undefined)).toBeUndefined();
      expect(svc.parseBooleanFlag(null)).toBeUndefined();
      expect(svc.parseBooleanFlag('')).toBeUndefined();
    });

    it('accepts booleans, 0/1 and common strings', () => {
      expect(svc.parseBooleanFlag(true)).toBe(true);
      expect(svc.parseBooleanFlag(false)).toBe(false);
      expect(svc.parseBooleanFlag(1)).toBe(true);
      expect(svc.parseBooleanFlag(0)).toBe(false);
      for (const v of ['true', 'TRUE', '1', 'yes', 'on']) expect(svc.parseBooleanFlag(v)).toBe(true);
      for (const v of ['false', 'False', '0', 'no', 'off']) expect(svc.parseBooleanFlag(v)).toBe(false);
    });

    it('rejects anything else with a 400', () => {
      try {
        svc.parseBooleanFlag('maybe');
        throw new Error('expected parseBooleanFlag to throw');
      } catch (e: any) {
        expect(e).toBeInstanceOf(BadRequestException);
        expect(e.getResponse()).toMatchObject({ message: ['Active must be true or false.'], statusCode: 400 });
      }
      expect(() => svc.parseBooleanFlag(2)).toThrow();
      expect(() => svc.parseBooleanFlag({})).toThrow();
    });
  });
});