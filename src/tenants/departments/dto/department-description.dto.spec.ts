import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateDepartmentDto, DEPARTMENT_DESCRIPTION_MAX_LENGTH } from './create-department.dto';
import { UpdateDepartmentDto } from './update-department.dto';

describe('Department description DTO', () => {
  it('is optional on create', async () => {
    const dto = plainToInstance(CreateDepartmentDto, { name: 'Kitchen' });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('trims the description and turns blank strings into null', async () => {
    const trimmed = plainToInstance(CreateDepartmentDto, { name: 'Kitchen', description: '  Cooks food  ' });
    expect(trimmed.description).toBe('Cooks food');
    expect(await validate(trimmed)).toHaveLength(0);

    const blank = plainToInstance(UpdateDepartmentDto, { description: '   ' });
    expect(blank.description).toBeNull();
    expect(await validate(blank)).toHaveLength(0);
  });

  it('accepts null to clear the description', async () => {
    const dto = plainToInstance(UpdateDepartmentDto, { description: null });
    expect(dto.description).toBeNull();
    expect(await validate(dto)).toHaveLength(0);
  });

  it('rejects non-text and descriptions longer than the limit', async () => {
    const notText = plainToInstance(CreateDepartmentDto, { name: 'Kitchen', description: 42 });
    expect((await validate(notText)).some((e) => e.property === 'description')).toBe(true);

    const tooLong = plainToInstance(CreateDepartmentDto, {
      name: 'Kitchen',
      description: 'x'.repeat(DEPARTMENT_DESCRIPTION_MAX_LENGTH + 1),
    });
    expect((await validate(tooLong)).some((e) => e.property === 'description')).toBe(true);
  });
});
