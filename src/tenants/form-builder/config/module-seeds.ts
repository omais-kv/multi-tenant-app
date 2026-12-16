type FieldOptionSourceSeed = {
  type: 'dynamic';
   method: string;
   endpoint: string;
  response: {
    dataPath: string;
    labelKey: string;
    valueKey: string;
  };
};

type FieldOptionSeed = {
  label: string;
  value: string;
  isDefault?: boolean;
};

/** Grid column span (1–12) applied to module default fields in form schemas. */
export const DEFAULT_SEED_FIELD_WIDTH = 4;

export type FormBuilderFieldSeed = {
  id?: string;
  key: string;
  label: string;
  name: string;
  type: string;
  isEditable?: boolean;
  isShow?: boolean;
  isRequired?: boolean;
  isUnique?: boolean;
  isReadonly?: boolean;
  isSystemField?: boolean;
  systemMappingKey?: string | null;
  /** Grid column span (1–12). Defaults to {@link DEFAULT_SEED_FIELD_WIDTH}. */
  width?: number;
  placeholder?: string | null;
  helpText?: string | null;
  /** Builder reference images for image fields (upload meta array). */
  referenceImages?: unknown[];
  /** @deprecated Prefer `referenceImages`. */
  referenceImage?: unknown;
  /**
   * Initial value for non-image fields (e.g. `true` for the `toggle` Active field).
   * For image fields this is a deprecated alias - prefer `referenceImages`.
   */
  defaultValue?: unknown;
  /** When true, allow multiple user uploads (see minFiles/maxFiles). */
  multiple?: boolean;
  minFiles?: number | null;
  maxFiles?: number | null;
  optionSource?: FieldOptionSourceSeed;
  options?: FieldOptionSeed[];
};

export type FormBuilderModuleType = 'dynamic' | 'static';

export type FormBuilderModuleSeed = {
  slug: string;
  name: string;
  /** dynamic = designed in form builder; static = lookup/reference module. */
  type: FormBuilderModuleType;
  defaultFields?: readonly FormBuilderFieldSeed[];
};

/**
 * Generates a field ID in the format: fld_<timestamp>_<randomstring>
 */
function generateFieldId(): string {
  const timestamp = Date.now();
  const randomString = Math.random().toString(36).substring(2, 9);
  return `fld_${timestamp}_${randomString}`;
}

/** Field key, DB column and payload key of the Active field on users, items, vendors, departments and categories. */
export const ACTIVE_FIELD_KEY = 'is_active';

/** Modules whose default form includes the Active toggle (their tables have an `is_active` column). */
export const ACTIVE_FIELD_MODULE_SLUGS: readonly string[] = [
  'users',
  'items',
  'vendors',
  'departments',
  'categories',
];

/**
 * Stable, per-module field id (unlike the generated ids above) so the Active field can be
 * added to existing tenant schemas idempotently.
 */
function activeFieldId(moduleSlug: string): string {
  return `fld_is_active_${moduleSlug}`;
}

/**
 * Active field: radio with Yes (true) / No (false), defaults to Yes, mapped to the entity's
 * `is_active` boolean column. Option values are the strings "true"/"false" because radio
 * inputs submit strings; the backend parses them with parseBooleanFlag.
 */
export const ACTIVE_FIELD_TYPE = 'radio';
export const ACTIVE_RADIO_OPTIONS: ReadonlyArray<{ label: string; value: string; isDefault: boolean }> = [
  { label: 'Yes', value: 'true', isDefault: true },
  { label: 'No', value: 'false', isDefault: false },
];

/** Resolves grid width for a seed field (defaults to {@link DEFAULT_SEED_FIELD_WIDTH}). */
export function resolveSeedFieldWidth(item?: Pick<FormBuilderFieldSeed, 'width'> | null): number {
  return item?.width ?? DEFAULT_SEED_FIELD_WIDTH;
}

function buildActiveFieldSeed(moduleSlug: string): FormBuilderFieldSeed {
  return {
    id: activeFieldId(moduleSlug),
    key: ACTIVE_FIELD_KEY,
    label: 'Active',
    name: ACTIVE_FIELD_KEY,
    type: ACTIVE_FIELD_TYPE,
    isRequired: false,
    isEditable: false,
    isSystemField: true,
    systemMappingKey: ACTIVE_FIELD_KEY,
    width: DEFAULT_SEED_FIELD_WIDTH,
    defaultValue: true,
    options: ACTIVE_RADIO_OPTIONS.map((option) => ({ ...option })),
  };
}

function activeRadioSchemaOptions(): Array<Record<string, unknown>> {
  return ACTIVE_RADIO_OPTIONS.map((option, sortOrder) => ({
    label: option.label,
    value: option.value,
    isDefault: option.isDefault,
    sortOrder,
  }));
}

/** Extra schema props for the Active radio field (all other fields return nothing). */
export function toggleFieldSchemaExtras(item: FormBuilderFieldSeed): Record<string, unknown> {
  return item.key === ACTIVE_FIELD_KEY && item.type === ACTIVE_FIELD_TYPE
    ? { defaultValue: item.defaultValue ?? true }
    : {};
}

function isActiveFieldEntry(field: any, moduleSlug: string): boolean {
  if (!field || typeof field !== 'object') return false;
  return (
    String(field.id || '').trim() === activeFieldId(moduleSlug) ||
    [field.fieldKey, field.key, field.name, field.systemMappingKey].some(
      (value) => String(value || '').trim() === ACTIVE_FIELD_KEY,
    )
  );
}

function isActiveRadioField(field: any): boolean {
  const type = String(field.fieldTypeName || field.type || '').trim().toLowerCase();
  if (type !== ACTIVE_FIELD_TYPE) return false;
  const values = (Array.isArray(field.options) ? field.options : []).map((option: any) =>
    String(option && typeof option === 'object' ? option.value ?? option.id : option)
      .trim()
      .toLowerCase(),
  );
  return values.includes('true') && values.includes('false');
}

/**
 * Adds the Active toggle to an existing form schema (existing tenants / published snapshots)
 * when the module should have it and the schema has no `is_active` field yet.
 * Empty schemas are left alone so custom/blank forms are never seeded implicitly.
 */
export function ensureActiveSeedField(
  fields: any[],
  moduleSlug: string,
): { fields: any[]; changed: boolean } {
  if (!ACTIVE_FIELD_MODULE_SLUGS.includes(moduleSlug) || !Array.isArray(fields) || !fields.length) {
    return { fields, changed: false };
  }

  const existingIndex = fields.findIndex((field) => isActiveFieldEntry(field, moduleSlug));
  if (existingIndex >= 0) {
    const existing = fields[existingIndex];
    // Already the radio version: nothing to do.
    if (isActiveRadioField(existing)) {
      return { fields, changed: false };
    }
    // Earlier version (toggle switch): convert in place, keeping id, position and other props.
    const migrated = [...fields];
    migrated[existingIndex] = {
      ...existing,
      fieldTypeName: ACTIVE_FIELD_TYPE,
      ...(Object.prototype.hasOwnProperty.call(existing, 'type') ? { type: ACTIVE_FIELD_TYPE } : {}),
      defaultValue: existing.defaultValue ?? true,
      options: activeRadioSchemaOptions(),
    };
    return { fields: migrated, changed: true };
  }

  const seed = buildActiveFieldSeed(moduleSlug);
  const last = fields[fields.length - 1];
  const hasKey = (key: string) => !!last && typeof last === 'object' && key in last;
  return {
    changed: true,
    fields: [
      ...fields,
      {
        id: seed.id,
        fieldKey: seed.key,
        label: seed.label,
        name: seed.name,
        fieldTypeName: seed.type,
        placeholder: '',
        helpText: null,
        isRequired: false,
        isEditable: false,
        isUnique: false,
        isReadonly: false,
        isSystemField: true,
        systemMappingKey: ACTIVE_FIELD_KEY,
        isShow: true,
        width: DEFAULT_SEED_FIELD_WIDTH,
        defaultValue: true,
        options: activeRadioSchemaOptions(),
        ...(hasKey('sortOrder') ? { sortOrder: fields.length } : {}),
        ...(hasKey('order') ? { order: fields.length } : {}),
      },
    ],
  };
}

/**
 * Last active is an API meta field on users (`last_active`), not a form-builder canvas field.
 * Older builds briefly seeded it into the Users schema; strip it so it does not appear on the form.
 */
export const LAST_ACTIVE_FIELD_KEY = 'last_active';
export const LAST_ACTIVE_FIELD_ID = 'fld_last_active_users';
export const LAST_ACTIVE_FIELD_MODULE_SLUG = 'users';

function isLastActiveFieldEntry(field: any): boolean {
  if (!field || typeof field !== 'object') return false;
  return (
    String(field.id || '').trim() === LAST_ACTIVE_FIELD_ID ||
    [field.fieldKey, field.key, field.name, field.systemMappingKey, field.label].some(
      (value) => {
        const normalized = String(value || '')
          .trim()
          .toLowerCase()
          .replace(/[\s-]+/g, '_');
        return normalized === LAST_ACTIVE_FIELD_KEY || normalized === 'last_active';
      },
    )
  );
}

/** Removes accidental Last active form fields from Users schemas. */
export function ensureLastActiveSeedField(
  fields: any[],
  moduleSlug: string,
): { fields: any[]; changed: boolean } {
  if (moduleSlug !== LAST_ACTIVE_FIELD_MODULE_SLUG || !Array.isArray(fields) || !fields.length) {
    return { fields, changed: false };
  }

  const next = fields.filter((field) => !isLastActiveFieldEntry(field));
  if (next.length === fields.length) {
    return { fields, changed: false };
  }

  return {
    changed: true,
    fields: next.map((field, index) => {
      if (!field || typeof field !== 'object') return field;
      const patched = { ...field };
      if ('sortOrder' in patched) patched.sortOrder = index;
      if ('order' in patched) patched.order = index;
      return patched;
    }),
  };
}


/**
 * Items default field "Reporting Group" (dropdown of reporting categories, synced with the item <-> reporting category M2M).
 * The dynamic source endpoint is the builder module slug reporting-groups so the Form Builder
 * "Select Module" shows Reporting Groups preselected. The frontend flattens that module's nested
 * categories into "Group / Category" options whose value is the reporting category id.
 */
export const REPORTING_GROUP_FIELD_KEY = 'reporting_group';
export const REPORTING_GROUP_FIELD_ID = 'fld_reporting_group_items';
export const REPORTING_GROUP_MODULE_SLUG = 'reporting-groups';

/** Items default field "Category": dropdown fed by `/api/categories`, mapped to `items.category_id`. */
export const ITEM_CATEGORY_FIELD_KEY = 'category_id';
export const ITEM_CATEGORY_FIELD_ID = 'fld_category_items';
export const ITEM_CATEGORY_MODULE_SLUG = 'categories';
const LEGACY_REPORTING_GROUP_ENDPOINTS = ['reporting-categories', 'reporting_categories', 'reportingcategories'];

function fieldIdentityValues(field: any): string[] {
  if (!field || typeof field !== 'object') return [];
  return [field.fieldKey, field.key, field.name, field.systemMappingKey].map((value) =>
    String(value || '').trim().toLowerCase(),
  );
}

function buildReportingGroupSchemaField(): Record<string, unknown> {
  return {
    id: REPORTING_GROUP_FIELD_ID,
    fieldKey: REPORTING_GROUP_FIELD_KEY,
    label: 'Reporting Group',
    name: REPORTING_GROUP_FIELD_KEY,
    fieldTypeName: 'dropdown',
    placeholder: 'Select reporting group',
    helpText: null,
    isRequired: false,
    isEditable: true,
    isUnique: false,
    isReadonly: false,
    isSystemField: false,
    systemMappingKey: null,
    isShow: true,
    width: DEFAULT_SEED_FIELD_WIDTH,
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: REPORTING_GROUP_MODULE_SLUG,
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  };
}

/**
 * Existing Reporting Group field: point a missing or legacy (reporting-categories) dynamic source
 * at the builder module slug reporting-groups. Other custom sources are left untouched.
 */
function fixReportingGroupOptionSource(
  fields: any[],
  index: number,
): { fields: any[]; changed: boolean } {
  const field = fields[index];
  const source = field.optionSource && typeof field.optionSource === 'object' ? field.optionSource : null;
  let endpoint = String(source?.endpoint || '').trim().toLowerCase().split('?')[0];
  while (endpoint.startsWith('/')) endpoint = endpoint.slice(1);
  while (endpoint.endsWith('/')) endpoint = endpoint.slice(0, -1);
  const isLegacy = !source || !endpoint || LEGACY_REPORTING_GROUP_ENDPOINTS.includes(endpoint);
  const isDynamic = !source || !source.type || String(source.type).toLowerCase() === 'dynamic';
  if (!isLegacy || !isDynamic) {
    return { fields, changed: false };
  }

  const seedSource = buildReportingGroupSchemaField().optionSource as Record<string, unknown>;
  const next = [...fields];
  next[index] = {
    ...field,
    optionSource: {
      ...(source || {}),
      ...seedSource,
      response: {
        ...((seedSource.response as Record<string, unknown>) || {}),
        ...((source && source.response) || {}),
      },
    },
  };
  return { fields: next, changed: true };
}

/**
 * Adds the Reporting Group dropdown to an existing Items form schema when it is missing
 * (existing tenants). Inserted right after the Vendor field, falling back to just before the
 * Active toggle, otherwise appended. Empty schemas are left alone. Idempotent.
 */
export function ensureReportingGroupSeedField(
  fields: any[],
  moduleSlug: string,
): { fields: any[]; changed: boolean } {
  if (moduleSlug !== 'items' || !Array.isArray(fields) || !fields.length) {
    return { fields, changed: false };
  }

  const existingIndex = fields.findIndex(
    (field) =>
      field &&
      typeof field === 'object' &&
      (String(field.id || '').trim() === REPORTING_GROUP_FIELD_ID ||
        fieldIdentityValues(field).includes(REPORTING_GROUP_FIELD_KEY) ||
        String(field.label || '').trim().toLowerCase() === 'reporting group'),
  );
  if (existingIndex >= 0) {
    return fixReportingGroupOptionSource(fields, existingIndex);
  }

  const next = [...fields];
  const categoryIndex = next.findIndex(
    (field) =>
      String(field?.id || '').trim() === ITEM_CATEGORY_FIELD_ID ||
      fieldIdentityValues(field).includes(ITEM_CATEGORY_FIELD_KEY),
  );
  const vendorIndex = next.findIndex((field) => fieldIdentityValues(field).includes('vendor_id'));
  const activeIndex = next.findIndex(
    (field) =>
      String(field?.id || '').trim() === 'fld_is_active_items' ||
      fieldIdentityValues(field).includes(ACTIVE_FIELD_KEY),
  );

  let insertAt = next.length;
  if (categoryIndex >= 0) {
    insertAt = categoryIndex + 1;
  } else if (vendorIndex >= 0) {
    insertAt = vendorIndex + 1;
  } else if (activeIndex >= 0) {
    insertAt = activeIndex;
  }

  const anchor = next[insertAt - 1] ?? next[insertAt];
  const reportingGroupField: Record<string, unknown> = buildReportingGroupSchemaField();
  if (anchor && typeof anchor === 'object') {
    if ('sortOrder' in anchor) reportingGroupField.sortOrder = insertAt;
    if ('order' in anchor) reportingGroupField.order = insertAt;
  }

  next.splice(insertAt, 0, reportingGroupField);
  return { fields: next, changed: true };
}

/**
 * Users default field "Department": dynamic dropdown fed by the Departments module
 * (`endpoint: 'departments'` so Form Builder "Select Module" shows Departments preselected).
 * Inserted immediately before Job Position. Stored as a non-system field (users have no
 * `department_id` column); job positions keep their own department link separately.
 */
export const USER_DEPARTMENT_FIELD_KEY = 'department';
export const USER_DEPARTMENT_FIELD_ID = 'fld_department_users';
export const USER_DEPARTMENT_MODULE_SLUG = 'departments';

function buildUserDepartmentSchemaField(): Record<string, unknown> {
  return {
    id: USER_DEPARTMENT_FIELD_ID,
    fieldKey: USER_DEPARTMENT_FIELD_KEY,
    label: 'Department',
    name: USER_DEPARTMENT_FIELD_KEY,
    fieldTypeName: 'dropdown',
    placeholder: 'Select department',
    helpText: null,
    isRequired: true,
    isEditable: false,
    isUnique: false,
    isReadonly: false,
    isSystemField: false,
    systemMappingKey: null,
    isShow: true,
    width: DEFAULT_SEED_FIELD_WIDTH,
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: USER_DEPARTMENT_MODULE_SLUG,
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  };
}

function isUserDepartmentField(field: any): boolean {
  return (
    field &&
    typeof field === 'object' &&
    (String(field.id || '').trim() === USER_DEPARTMENT_FIELD_ID ||
      fieldIdentityValues(field).includes(USER_DEPARTMENT_FIELD_KEY) ||
      String(field.label || '').trim().toLowerCase() === 'department')
  );
}

function isUserJobPositionField(field: any): boolean {
  if (!field || typeof field !== 'object') return false;
  const identities = fieldIdentityValues(field);
  return (
    identities.includes('jobposition') ||
    identities.includes('job_position') ||
    identities.includes('job_position_id') ||
    String(field.label || '').trim().toLowerCase() === 'job position'
  );
}

function reindexUserSchemaFieldOrder(fields: any[]): any[] {
  return fields.map((field, index) => {
    if (!field || typeof field !== 'object') return field;
    const patched = { ...field };
    if ('sortOrder' in patched) patched.sortOrder = index;
    if ('order' in patched) patched.order = index;
    return patched;
  });
}

function resolveUserDepartmentInsertIndex(fields: any[]): number {
  const jobPositionIndex = fields.findIndex((field) => isUserJobPositionField(field));
  if (jobPositionIndex >= 0) return jobPositionIndex;

  const activeIndex = fields.findIndex(
    (field) =>
      String(field?.id || '').trim() === 'fld_is_active_users' ||
      fieldIdentityValues(field).includes(ACTIVE_FIELD_KEY),
  );
  if (activeIndex >= 0) return activeIndex;

  return fields.length;
}

/**
 * Adds the Department dropdown to an existing Users form schema when it is missing
 * (existing tenants), or moves it immediately before Job Position when it already exists
 * elsewhere (e.g. previously appended at the end). Falls back to just before Active, then
 * append. Reindexes sortOrder/order so the Form Builder canvas does not leave it last.
 * Empty schemas are left alone. Idempotent when already correctly placed.
 */
export function ensureUserDepartmentSeedField(
  fields: any[],
  moduleSlug: string,
): { fields: any[]; changed: boolean } {
  if (moduleSlug !== 'users' || !Array.isArray(fields) || !fields.length) {
    return { fields, changed: false };
  }

  const existingIndex = fields.findIndex((field) => isUserDepartmentField(field));
  const desiredIndex = resolveUserDepartmentInsertIndex(
    existingIndex >= 0 ? fields.filter((_, index) => index !== existingIndex) : fields,
  );

  if (existingIndex >= 0) {
    // Already immediately before Job Position / Active target — only reindex if
    // stale sortOrder/order would still render the field at the end of the canvas.
    if (existingIndex === desiredIndex) {
      const needsReindex = fields.some(
        (field, index) =>
          field &&
          typeof field === 'object' &&
          (('sortOrder' in field && field.sortOrder !== index) ||
            ('order' in field && field.order !== index)),
      );
      if (!needsReindex) {
        return { fields, changed: false };
      }
      return { fields: reindexUserSchemaFieldOrder(fields), changed: true };
    }

    const next = [...fields];
    const [departmentField] = next.splice(existingIndex, 1);
    const insertAt = resolveUserDepartmentInsertIndex(next);
    next.splice(insertAt, 0, departmentField);
    return { fields: reindexUserSchemaFieldOrder(next), changed: true };
  }

  const next = [...fields];
  const insertAt = resolveUserDepartmentInsertIndex(next);
  const anchor = next[insertAt] ?? next[insertAt - 1];
  const departmentField: Record<string, unknown> = buildUserDepartmentSchemaField();
  if (anchor && typeof anchor === 'object') {
    if ('sortOrder' in anchor) departmentField.sortOrder = insertAt;
    if ('order' in anchor) departmentField.order = insertAt;
  }

  next.splice(insertAt, 0, departmentField);
  return { fields: reindexUserSchemaFieldOrder(next), changed: true };
}

/**
 * Departments default field "Description": optional textarea mapped to the `description` text column,
 * placed right after Department Name and before Active.
 */
export const DEPARTMENT_DESCRIPTION_FIELD_KEY = 'description';
export const DEPARTMENT_DESCRIPTION_FIELD_ID = 'fld_description_departments';

function buildDepartmentDescriptionSchemaField(): Record<string, unknown> {
  return {
    id: DEPARTMENT_DESCRIPTION_FIELD_ID,
    fieldKey: DEPARTMENT_DESCRIPTION_FIELD_KEY,
    label: 'Description',
    name: DEPARTMENT_DESCRIPTION_FIELD_KEY,
    fieldTypeName: 'textarea',
    placeholder: 'Enter Description',
    helpText: null,
    isRequired: false,
    isEditable: true,
    isUnique: false,
    isReadonly: false,
    isSystemField: true,
    systemMappingKey: DEPARTMENT_DESCRIPTION_FIELD_KEY,
    isShow: true,
    width: DEFAULT_SEED_FIELD_WIDTH,
  };
}

function isDepartmentNameField(field: any): boolean {
  return (
    fieldIdentityValues(field).includes('name') ||
    String(field?.label || '').trim().toLowerCase() === 'department name'
  );
}

function isDepartmentDescriptionField(field: any): boolean {
  if (!field || typeof field !== 'object') return false;
  return (
    String(field.id || '').trim() === DEPARTMENT_DESCRIPTION_FIELD_ID ||
    fieldIdentityValues(field).includes(DEPARTMENT_DESCRIPTION_FIELD_KEY)
  );
}

/**
 * Adds the Description textarea to an existing Departments form schema when it is missing
 * (existing tenants). Inserted right after Department Name; if there is no name field, just
 * before the Active field, otherwise appended. If Description already exists it is left as is,
 * unless it sits directly before Department Name, in which case it is moved right after it.
 * Empty schemas are left alone. Idempotent.
 */
export function ensureDepartmentDescriptionSeedField(
  fields: any[],
  moduleSlug: string,
): { fields: any[]; changed: boolean } {
  if (moduleSlug !== 'departments' || !Array.isArray(fields) || !fields.length) {
    return { fields, changed: false };
  }

  const existingIndex = fields.findIndex((field) => isDepartmentDescriptionField(field));
  if (existingIndex >= 0) {
    const nameIndex = fields.findIndex((field) => isDepartmentNameField(field));
    if (nameIndex >= 0 && existingIndex === nameIndex - 1) {
      const moved = [...fields];
      const [description] = moved.splice(existingIndex, 1);
      moved.splice(nameIndex, 0, description);
      return { fields: moved, changed: true };
    }
    return { fields, changed: false };
  }

  const next = [...fields];
  const nameIndex = next.findIndex((field) => isDepartmentNameField(field));
  const activeIndex = next.findIndex(
    (field) =>
      String(field?.id || '').trim() === 'fld_is_active_departments' ||
      fieldIdentityValues(field).includes(ACTIVE_FIELD_KEY),
  );

  let insertAt = next.length;
  if (nameIndex >= 0) {
    insertAt = nameIndex + 1;
  } else if (activeIndex >= 0) {
    insertAt = activeIndex;
  }

  const anchor = next[insertAt - 1] ?? next[insertAt];
  const descriptionField: Record<string, unknown> = buildDepartmentDescriptionSchemaField();
  if (anchor && typeof anchor === 'object') {
    if ('sortOrder' in anchor) descriptionField.sortOrder = insertAt;
    if ('order' in anchor) descriptionField.order = insertAt;
  }

  next.splice(insertAt, 0, descriptionField);
  return { fields: next, changed: true };
}

/**
 * Categories default field "Description": optional textarea mapped to the `description` text column,
 * placed right after Category Name and before Active.
 */
export const CATEGORY_DESCRIPTION_FIELD_KEY = 'description';
export const CATEGORY_DESCRIPTION_FIELD_ID = 'fld_description_categories';

function buildCategoryDescriptionSchemaField(): Record<string, unknown> {
  return {
    id: CATEGORY_DESCRIPTION_FIELD_ID,
    fieldKey: CATEGORY_DESCRIPTION_FIELD_KEY,
    label: 'Description',
    name: CATEGORY_DESCRIPTION_FIELD_KEY,
    fieldTypeName: 'textarea',
    placeholder: 'Enter Description',
    helpText: null,
    isRequired: false,
    isEditable: true,
    isUnique: false,
    isReadonly: false,
    isSystemField: true,
    systemMappingKey: CATEGORY_DESCRIPTION_FIELD_KEY,
    isShow: true,
    width: DEFAULT_SEED_FIELD_WIDTH,
  };
}

function isCategoryNameField(field: any): boolean {
  return (
    fieldIdentityValues(field).includes('name') ||
    String(field?.label || '').trim().toLowerCase() === 'category name'
  );
}

function isCategoryDescriptionField(field: any): boolean {
  if (!field || typeof field !== 'object') return false;
  return (
    String(field.id || '').trim() === CATEGORY_DESCRIPTION_FIELD_ID ||
    fieldIdentityValues(field).includes(CATEGORY_DESCRIPTION_FIELD_KEY)
  );
}

/**
 * Adds the Description textarea to an existing Categories form schema when it is missing
 * (existing tenants). Inserted right after Category Name; if there is no name field, just
 * before the Active field, otherwise appended. Empty schemas are left alone. Idempotent.
 */
export function ensureCategoryDescriptionSeedField(
  fields: any[],
  moduleSlug: string,
): { fields: any[]; changed: boolean } {
  if (moduleSlug !== 'categories' || !Array.isArray(fields) || !fields.length) {
    return { fields, changed: false };
  }

  const existingIndex = fields.findIndex((field) => isCategoryDescriptionField(field));
  if (existingIndex >= 0) {
    const nameIndex = fields.findIndex((field) => isCategoryNameField(field));
    if (nameIndex >= 0 && existingIndex === nameIndex - 1) {
      const moved = [...fields];
      const [description] = moved.splice(existingIndex, 1);
      moved.splice(nameIndex, 0, description);
      return { fields: moved, changed: true };
    }
    return { fields, changed: false };
  }

  const next = [...fields];
  const nameIndex = next.findIndex((field) => isCategoryNameField(field));
  const activeIndex = next.findIndex(
    (field) =>
      String(field?.id || '').trim() === 'fld_is_active_categories' ||
      fieldIdentityValues(field).includes(ACTIVE_FIELD_KEY),
  );

  let insertAt = next.length;
  if (nameIndex >= 0) {
    insertAt = nameIndex + 1;
  } else if (activeIndex >= 0) {
    insertAt = activeIndex;
  }

  const anchor = next[insertAt - 1] ?? next[insertAt];
  const descriptionField: Record<string, unknown> = buildCategoryDescriptionSchemaField();
  if (anchor && typeof anchor === 'object') {
    if ('sortOrder' in anchor) descriptionField.sortOrder = insertAt;
    if ('order' in anchor) descriptionField.order = insertAt;
  }

  next.splice(insertAt, 0, descriptionField);
  return { fields: next, changed: true };
}

function buildItemCategorySchemaField(): Record<string, unknown> {
  return {
    id: ITEM_CATEGORY_FIELD_ID,
    fieldKey: ITEM_CATEGORY_FIELD_KEY,
    label: 'Category',
    name: ITEM_CATEGORY_FIELD_KEY,
    fieldTypeName: 'dropdown',
    placeholder: 'Select category',
    helpText: null,
    isRequired: false,
    isEditable: true,
    isUnique: false,
    isReadonly: false,
    isSystemField: true,
    systemMappingKey: ITEM_CATEGORY_FIELD_KEY,
    isShow: true,
    width: DEFAULT_SEED_FIELD_WIDTH,
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: ITEM_CATEGORY_MODULE_SLUG,
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  };
}

function isItemCategoryField(field: any): boolean {
  return (
    field &&
    typeof field === 'object' &&
    (String(field.id || '').trim() === ITEM_CATEGORY_FIELD_ID ||
      fieldIdentityValues(field).includes(ITEM_CATEGORY_FIELD_KEY) ||
      String(field.label || '').trim().toLowerCase() === 'category')
  );
}

/**
 * Adds the Category dropdown to an existing Items form schema when it is missing
 * (existing tenants). Inserted right after Vendor, else before Reporting Group / Active.
 * Empty schemas are left alone. Idempotent.
 */
export function ensureItemCategorySeedField(
  fields: any[],
  moduleSlug: string,
): { fields: any[]; changed: boolean } {
  if (moduleSlug !== 'items' || !Array.isArray(fields) || !fields.length) {
    return { fields, changed: false };
  }

  if (fields.some((field) => isItemCategoryField(field))) {
    return { fields, changed: false };
  }

  const next = [...fields];
  const vendorIndex = next.findIndex((field) => fieldIdentityValues(field).includes('vendor_id'));
  const reportingIndex = next.findIndex(
    (field) =>
      String(field?.id || '').trim() === REPORTING_GROUP_FIELD_ID ||
      fieldIdentityValues(field).includes(REPORTING_GROUP_FIELD_KEY),
  );
  const activeIndex = next.findIndex(
    (field) =>
      String(field?.id || '').trim() === 'fld_is_active_items' ||
      fieldIdentityValues(field).includes(ACTIVE_FIELD_KEY),
  );

  let insertAt = next.length;
  if (vendorIndex >= 0) {
    insertAt = vendorIndex + 1;
  } else if (reportingIndex >= 0) {
    insertAt = reportingIndex;
  } else if (activeIndex >= 0) {
    insertAt = activeIndex;
  }

  const anchor = next[insertAt - 1] ?? next[insertAt];
  const categoryField: Record<string, unknown> = buildItemCategorySchemaField();
  if (anchor && typeof anchor === 'object') {
    if ('sortOrder' in anchor) categoryField.sortOrder = insertAt;
    if ('order' in anchor) categoryField.order = insertAt;
  }

  next.splice(insertAt, 0, categoryField);
  return { fields: next, changed: true };
}

const userDefaultFields: readonly FormBuilderFieldSeed[] = [
  {
    id: generateFieldId(),
    key: 'name',
    label: 'Name',
    name: 'name',
    type: 'text',
    isRequired: true,
    isEditable: false,
    isSystemField: true,
    systemMappingKey: 'name',
    placeholder: 'Enter name',
  },
  {
    id: generateFieldId(),
    key: 'email',
    label: 'Email',
    name: 'email',
    type: 'email',
    isRequired: true,
    isEditable: false,
    isUnique: true,
    isSystemField: true,
    systemMappingKey: 'email',
    placeholder: 'Enter email',
  },
  {
    id: generateFieldId(),
    key: 'password',
    label: 'Password',
    name: 'password',
    type: 'password',
    isRequired: true,
    isEditable: false,
    isSystemField: true,
    systemMappingKey: 'password',
    placeholder: 'Enter password',
  },
  {
    id: generateFieldId(),
    key: 'phoneNumber',
    label: 'Phone Number',
    name: 'phoneNumber',
    type: 'text',
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'phone_number',
    placeholder: 'Enter phone number',
  },
  {
    id: generateFieldId(),
    key: 'address',
    label: 'Address',
    name: 'address',
    type: 'text',
    isEditable: true,
    placeholder: 'Enter address',
  },
  {
    id: generateFieldId(),
    key: 'username',
    label: 'Username',
    name: 'username',
    type: 'text',
    isEditable: true,
    placeholder: 'Enter username',
  },
  {
    id: generateFieldId(),
    key: 'role',
    label: 'Role',
    name: 'role',
    type: 'dropdown',
    isRequired: true,
    isEditable: false,
    isSystemField: true,
    systemMappingKey: 'role_id',
    placeholder: 'Select role',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'roles',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: USER_DEPARTMENT_FIELD_ID,
    key: USER_DEPARTMENT_FIELD_KEY,
    label: 'Department',
    name: USER_DEPARTMENT_FIELD_KEY,
    type: 'dropdown',
    isRequired: true,
    isEditable: false,
    placeholder: 'Select department',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: USER_DEPARTMENT_MODULE_SLUG,
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: generateFieldId(),
    key: 'jobPosition',
    label: 'Job Position',
    name: 'jobPosition',
    type: 'dropdown',
    isRequired: true,
    isEditable: false,
    isSystemField: true,
    systemMappingKey: 'job_position_id',
    placeholder: 'Select job position',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'jobpositions',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: generateFieldId(),
    key: 'location',
    label: 'Location',
    name: 'location',
    type: 'dropdown',
    isEditable: true,
    placeholder: 'Select location',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'locations',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: generateFieldId(),
    key: 'availabilityDays',
    label: 'Availability Days',
    name: 'availabilityDays',
    type: 'checkbox',
    isEditable: true,
    placeholder: 'Select availability days',
    options: [
      { label: 'Monday', value: 'monday' },
      { label: 'Tuesday', value: 'tuesday' },
      { label: 'Wednesday', value: 'wednesday' },
      { label: 'Thursday', value: 'thursday' },
      { label: 'Friday', value: 'friday' },
      { label: 'Saturday', value: 'saturday' },
      { label: 'Sunday', value: 'sunday' },
    ],
  },
  buildActiveFieldSeed('users'),
];

const itemsDefaultFields: readonly FormBuilderFieldSeed[] = [
  {
    id: generateFieldId(),
    key: 'item_name',
    label: 'Item Name',
    name: 'item_name',
    type: 'text',
    isRequired: true,
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'item_name',
    placeholder: 'Enter item name',
  },
  {
    id: generateFieldId(),
    key: 'item_no',
    label: 'Item #',
    name: 'item_no',
    type: 'text',
    isEditable: true,
    placeholder: 'Enter item number',
  },
  {
    id: generateFieldId(),
    key: 'size',
    label: 'Size',
    name: 'size',
    type: 'text',
    isEditable: true,
    placeholder: 'Enter size',
  },
  {
    id: generateFieldId(),
    key: 'cost',
    label: 'Cost',
    name: 'cost',
    type: 'number',
    isEditable: true,
    placeholder: 'Enter cost',
  },
  {
    id: generateFieldId(),
    key: 'data_enter',
    label: 'Data Enter',
    name: 'data_enter',
    type: 'text',
    isEditable: true,
    placeholder: 'Enter data',
  },
  {
    id: generateFieldId(),
    key: 'par',
    label: 'Par',
    name: 'par',
    type: 'number',
    isEditable: true,
    placeholder: 'Enter par',
  },
  {
    id: generateFieldId(),
    key: 'vendor_id',
    label: 'Vendor',
    name: 'vendor_id',
    type: 'dropdown',
    isEditable: true,
    placeholder: 'Select vendor',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'vendors',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: ITEM_CATEGORY_FIELD_ID,
    key: ITEM_CATEGORY_FIELD_KEY,
    label: 'Category',
    name: ITEM_CATEGORY_FIELD_KEY,
    type: 'dropdown',
    isEditable: true,
    isSystemField: true,
    systemMappingKey: ITEM_CATEGORY_FIELD_KEY,
    placeholder: 'Select category',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: ITEM_CATEGORY_MODULE_SLUG,
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: generateFieldId(),
    key: 'reporting_group',
    label: 'Reporting Group',
    name: 'reporting_group',
    type: 'dropdown',
    isEditable: true,
    placeholder: 'Select reporting group',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: REPORTING_GROUP_MODULE_SLUG,
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: 'fld_image_upload_seed',
    key: 'image_upload',
    label: 'Upload Images',
    name: 'image_upload',
    type: 'image',
    isEditable: true,
    isRequired: false,
    isShow: true,
    multiple: true,
    minFiles: 1,
    maxFiles: 5,
    helpText: 'Local test field — reference uses the bundled eusocial logo.',
    referenceImages: [],
  },
  buildActiveFieldSeed('items'),
];

const vendorDefaultFields: readonly FormBuilderFieldSeed[] = [
  {
    id: generateFieldId(),
    key: 'vendor_name',
    label: 'Vendor Name',
    name: 'vendor_name',
    type: 'text',
    isRequired: true,
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'vendor_name',
    placeholder: 'Enter Vendor Name',
  },
  {
    id: generateFieldId(),
    key: 'address',
    label: 'Address',
    name: 'address',
    type: 'text',
    isEditable: true,
    placeholder: 'Enter Address',
  },
  {
    id: generateFieldId(),
    key: 'country_id',
    label: 'Country',
    name: 'country_id',
    type: 'dropdown',
    isEditable: true,
    placeholder: 'Choose Country',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'countries',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: generateFieldId(),
    key: 'state_id',
    label: 'State',
    name: 'state_id',
    type: 'dropdown',
    isEditable: true,
    placeholder: 'Choose State',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'states',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: generateFieldId(),
    key: 'city_id',
    label: 'City',
    name: 'city_id',
    type: 'dropdown',
    isEditable: true,
    placeholder: 'Choose City',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'cities',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: generateFieldId(),
    key: 'phone_number',
    label: 'Phone Number',
    name: 'phone_number',
    type: 'text',
    isEditable: true,
    placeholder: 'Enter Phone Number',
  },
  {
    id: generateFieldId(),
    key: 'email',
    label: 'Email',
    name: 'email',
    type: 'email',
    isEditable: true,
    placeholder: 'Enter Email',
  },
  // {
  //   id: generateFieldId(),
  //   key: 'contact_person',
  //   label: 'Contact Person',
  //   name: 'contact_person',
  //   type: 'text',
  //   isEditable: true,
  //   placeholder: 'Contact Person',
  // },
  // {
  //   id: generateFieldId(),
  //   key: 'contact_phone',
  //   label: 'Phone Number',
  //   name: 'contact_phone',  
  //   type: 'text',
  //   isEditable: true,
  //   placeholder: 'Phone Number',
  // },
  // {
  //   id: generateFieldId(),
  //   key: 'contact_email',
  //   label: 'Email Address',
  //   name: 'contact_email',
  //   type: 'email',
  //   isEditable: true,
  //   placeholder: 'Email Address',
  // },
  // {
  //   id: generateFieldId(),
  //   key: 'website',
  //   label: 'Website',
  //   name: 'website',
  //   type: 'text',
  //   isEditable: true,
  //   placeholder: 'Website',
  // },
  // {
  //   id: generateFieldId(),
  //   key: 'username',
  //   label: 'User Name',
  //   name: 'username',
  //   type: 'text',
  //   isEditable: true,
  //   placeholder: 'User Name',
  // },
  {
    id: generateFieldId(),
    key: 'min_order',
    label: 'Min Order',
    name: 'min_order',
    type: 'number',
    isEditable: true,
    placeholder: 'Enter Min Order',
  },
  {
    id: generateFieldId(),
    key: 'order_deadline_days',
    label: 'Order Deadline',
    name: 'order_deadline_days',
    type: 'checkbox',
    isEditable: true,
    placeholder: 'Select order deadline days',
    options: [
      { label: 'Monday', value: 'monday' },
      { label: 'Tuesday', value: 'tuesday' },
      { label: 'Wednesday', value: 'wednesday' },
      { label: 'Thursday', value: 'thursday' },
      { label: 'Friday', value: 'friday' },
      { label: 'Saturday', value: 'saturday' },
      { label: 'Sunday', value: 'sunday' },
    ],
  },
  {
    id: generateFieldId(),
    key: 'instructions',
    label: 'Instructions',
    name: 'instructions',
    type: 'textarea',
    isEditable: true,
    placeholder: 'Enter Instructions',
  },
  buildActiveFieldSeed('vendors'),
];

/**
 * Departments default form: Department Name (required, mapped to the `name` column) and Active
 * (radio, default Yes, mapped to `is_active`). Job Positions link to a department through their own
 * `department_id` column, so the Job Position page offers a Department select fed by the departments API.
 */
const departmentDefaultFields: readonly FormBuilderFieldSeed[] = [
  {
    id: generateFieldId(),
    key: 'name',
    label: 'Department Name',
    name: 'name',
    type: 'text',
    isRequired: true,
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'name',
    placeholder: 'Enter Department Name',
  },
  {
    id: DEPARTMENT_DESCRIPTION_FIELD_ID,
    key: DEPARTMENT_DESCRIPTION_FIELD_KEY,
    label: 'Description',
    name: DEPARTMENT_DESCRIPTION_FIELD_KEY,
    type: 'textarea',
    isRequired: false,
    isEditable: true,
    isSystemField: true,
    systemMappingKey: DEPARTMENT_DESCRIPTION_FIELD_KEY,
    placeholder: 'Enter Description',
  },
  buildActiveFieldSeed('departments'),
];

/**
 * Categories default form: Category Name, Description and Active.
 * Items link to a category through `category_id` and show a Category dropdown fed by this module.
 */
const categoryDefaultFields: readonly FormBuilderFieldSeed[] = [
  {
    id: generateFieldId(),
    key: 'name',
    label: 'Category Name',
    name: 'name',
    type: 'text',
    isRequired: true,
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'name',
    placeholder: 'Enter Category Name',
  },
  {
    id: CATEGORY_DESCRIPTION_FIELD_ID,
    key: CATEGORY_DESCRIPTION_FIELD_KEY,
    label: 'Description',
    name: CATEGORY_DESCRIPTION_FIELD_KEY,
    type: 'textarea',
    isRequired: false,
    isEditable: true,
    isSystemField: true,
    systemMappingKey: CATEGORY_DESCRIPTION_FIELD_KEY,
    placeholder: 'Enter Description',
  },
  buildActiveFieldSeed('categories'),
];

const locationDefaultFields: readonly FormBuilderFieldSeed[] = [
  {
    id: generateFieldId(),
    key: 'name',
    label: 'Name',
    name: 'name',
    type: 'text',
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'name',
    placeholder: 'Enter name',
  },
  {
    id: generateFieldId(),
    key: 'address',
    label: 'Address',
    name: 'address',
    type: 'text',
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'address',
    placeholder: 'Enter address',
  },
  {
    id: generateFieldId(),
    key: 'country_id',
    label: 'Country',
    name: 'country_id',
    type: 'dropdown',
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'country_id',
    placeholder: 'Select country',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'countries',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: generateFieldId(),
    key: 'state_id',
    label: 'State',
    name: 'state_id',
    type: 'dropdown',
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'state_id',
    placeholder: 'Select state',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'states',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: generateFieldId(),
    key: 'city_id',
    label: 'City',
    name: 'city_id',
    type: 'dropdown',
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'city_id',
    placeholder: 'Select city',
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'cities',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  },
  {
    id: generateFieldId(),
    key: 'postalCode',
    label: 'Postal Code',
    name: 'postalCode',
    type: 'text',
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'postalCode',
    placeholder: 'Enter postal code',
  },
  {
    id: generateFieldId(),
    key: 'latitude',
    label: 'Latitude',
    name: 'latitude',
    type: 'text',
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'latitude',
    placeholder: 'Enter latitude',
  },
  {
    id: generateFieldId(),
    key: 'longitude',
    label: 'Longitude',
    name: 'longitude',
    type: 'text',
    isEditable: true,
    isSystemField: true,
    systemMappingKey: 'longitude',
    placeholder: 'Enter longitude',
  },
];

export const FORM_BUILDER_MODULE_SEEDS: readonly FormBuilderModuleSeed[] = [
  { slug: 'users', name: 'Users', type: 'dynamic', defaultFields: userDefaultFields },
  { slug: 'items', name: 'Items', type: 'dynamic', defaultFields: itemsDefaultFields },
  { slug: 'vendors', name: 'Vendors', type: 'dynamic', defaultFields: vendorDefaultFields },
  { slug: 'departments', name: 'Departments', type: 'dynamic', defaultFields: departmentDefaultFields },
  { slug: 'categories', name: 'Categories', type: 'dynamic', defaultFields: categoryDefaultFields },
  { slug: 'jobpositions', name: 'Job Positions', type: 'static' },
  { slug: 'locations', name: 'Locations', type: 'static' },
  { slug: 'reporting-groups', name: 'Reporting Groups', type: 'static' },
  { slug: 'countries', name: 'Countries', type: 'static' },
  { slug: 'states', name: 'States', type: 'static' },
  { slug: 'cities', name: 'Cities', type: 'static' },
  { slug: 'roles', name: 'Roles', type: 'static' },
];

const moduleTypeBySlug = new Map(
  FORM_BUILDER_MODULE_SEEDS.map((seed) => [seed.slug, seed.type]),
);

/** Custom / unknown modules default to dynamic (they are form-builder forms). */
export function resolveFormBuilderModuleType(slug?: string | null): FormBuilderModuleType {
  if (!slug) {
    return 'static';
  }
  return moduleTypeBySlug.get(slug) ?? 'dynamic';
}
