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
  isSystemField?: boolean;
  systemMappingKey?: string | null;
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

/** Field key, DB column and payload key of the Active toggle on users, items and vendors. */
export const ACTIVE_FIELD_KEY = 'is_active';

/** Modules whose default form includes the Active toggle (their tables have an `is_active` column). */
export const ACTIVE_FIELD_MODULE_SLUGS: readonly string[] = ['users', 'items', 'vendors'];

/**
 * Stable, per-module field id (unlike the generated ids above) so the Active field can be
 * added to existing tenant schemas idempotently.
 */
function activeFieldId(moduleSlug: string): string {
  return `fld_is_active_${moduleSlug}`;
}

/** Active toggle: boolean, defaults to true, mapped to the entity's `is_active` column. */
function buildActiveFieldSeed(moduleSlug: string): FormBuilderFieldSeed {
  return {
    id: activeFieldId(moduleSlug),
    key: ACTIVE_FIELD_KEY,
    label: 'Active',
    name: ACTIVE_FIELD_KEY,
    type: 'toggle',
    isRequired: false,
    isEditable: false,
    isSystemField: true,
    systemMappingKey: ACTIVE_FIELD_KEY,
    defaultValue: true,
  };
}

/** Extra schema props for toggle fields (all other types return nothing). */
export function toggleFieldSchemaExtras(item: FormBuilderFieldSeed): Record<string, unknown> {
  return item.type === 'toggle' ? { defaultValue: item.defaultValue ?? true } : {};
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

  const seedId = activeFieldId(moduleSlug);
  const exists = fields.some(
    (field) =>
      field &&
      typeof field === 'object' &&
      (String(field.id || '').trim() === seedId ||
        [field.fieldKey, field.key, field.name, field.systemMappingKey].some(
          (value) => String(value || '').trim() === ACTIVE_FIELD_KEY,
        )),
  );
  if (exists) {
    return { fields, changed: false };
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
        defaultValue: true,
        ...(hasKey('sortOrder') ? { sortOrder: fields.length } : {}),
        ...(hasKey('order') ? { order: fields.length } : {}),
      },
    ],
  };
}


/** Items default field "Reporting Group" (dropdown of reporting categories, synced with the item <-> reporting category M2M). */
export const REPORTING_GROUP_FIELD_KEY = 'reporting_group';
export const REPORTING_GROUP_FIELD_ID = 'fld_reporting_group_items';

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
    optionSource: {
      type: 'dynamic',
      method: 'GET',
      endpoint: 'reporting-categories',
      response: {
        dataPath: 'data',
        labelKey: 'name',
        valueKey: 'id',
      },
    },
  };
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

  const exists = fields.some(
    (field) =>
      field &&
      typeof field === 'object' &&
      (String(field.id || '').trim() === REPORTING_GROUP_FIELD_ID ||
        fieldIdentityValues(field).includes(REPORTING_GROUP_FIELD_KEY) ||
        String(field.label || '').trim().toLowerCase() === 'reporting group'),
  );
  if (exists) {
    return { fields, changed: false };
  }

  const next = [...fields];
  const vendorIndex = next.findIndex((field) => fieldIdentityValues(field).includes('vendor_id'));
  const activeIndex = next.findIndex(
    (field) =>
      String(field?.id || '').trim() === 'fld_is_active_items' ||
      fieldIdentityValues(field).includes(ACTIVE_FIELD_KEY),
  );

  let insertAt = next.length;
  if (vendorIndex >= 0) {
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
      endpoint: 'reporting-categories',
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
