import {
  FORM_BUILDER_MODULE_SEEDS,
  resolveFormBuilderModuleType,
} from './module-seeds';

describe('Timezones module seed', () => {
  const seed = FORM_BUILDER_MODULE_SEEDS.find((m) => m.slug === 'timezones');

  it('is registered as a static lookup module named Timezones', () => {
    expect(seed).toMatchObject({ slug: 'timezones', name: 'Timezones', type: 'static' });
    expect(resolveFormBuilderModuleType('timezones')).toBe('static');
  });

  it('does not define form-builder default fields (options come from GET /timezones)', () => {
    expect(seed?.defaultFields).toBeUndefined();
  });

  it('uses the same slug as the timezone lookup API so Select Module can load options', () => {
    expect(seed?.slug).toBe('timezones');
  });
});
