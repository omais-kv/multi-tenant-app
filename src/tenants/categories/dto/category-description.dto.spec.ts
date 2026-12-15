import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCategoryDto, CATEGORY_DESCRIPTION_MAX_LENGTH } from './create-category.dto';
import { UpdateCategoryDto } from './update-category.dto';

describe('Category description DTO', () => {
  it('is optional on create', async () => {
    const dto = plainToInstance(CreateCategoryDto, { name: 'Kitchen' });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('trims the description and turns blank strings into null', async () => {
    const trimmed = plainToInstance(CreateCategoryDto, { name: 'Kitchen', description: '  Cooks food  ' });
    expect(trimmed.description).toBe('Cooks food');
    expect(await validate(trimmed)).toHaveLength(0);

    const blank = plainToInstance(UpdateCategoryDto, { description: '   ' });
    expect(blank.description).toBeNull();
    expect(await validate(blank)).toHaveLength(0);
  });

  it('accepts null to clear the description', async () => {
    const dto = plainToInstance(UpdateCategoryDto, { description: null });
    expect(dto.description).toBeNull();
    expect(await validate(dto)).toHaveLength(0);
  });

  it('rejects non-text and descriptions longer than the limit', async () => {
    const notText = plainToInstance(CreateCategoryDto, { name: 'Kitchen', description: 42 });
    expect((await validate(notText)).some((e) => e.property === 'description')).toBe(true);

    const tooLong = plainToInstance(CreateCategoryDto, {
      name: 'Kitchen',
      description: 'x'.repeat(CATEGORY_DESCRIPTION_MAX_LENGTH + 1),
    });
    expect((await validate(tooLong)).some((e) => e.property === 'description')).toBe(true);
  });
});
