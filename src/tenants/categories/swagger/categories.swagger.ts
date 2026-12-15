import { applyDecorators } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { BulkDeleteDto } from '../../../common/dto';
import { CreateCategoryDto, UpdateCategoryDto } from '../dto';

const categoryExample = {
  id: 1,
  name: 'Kitchen',
  description: 'Prepares and cooks all food for the restaurant.',
  is_active: true,
  item_count: 2,
  created_by: 1,
  updated_by: 1,
  created_at: '2026-12-10T08:00:00.000Z',
  updated_at: '2026-12-10T08:00:00.000Z',
};

const errorExample = (message: string | string[], error: string, statusCode: number) => ({
  schema: { example: { message, error, statusCode } },
});

export const TenantCategoriesSwagger = {
  Tags: () => ApiTags('Category Management'),
  Auth: () => ApiBearerAuth('access-token'),

  Create: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Create tenant category',
        description:
          'Creates a category for the current tenant. Category Name is required and must be unique (case-insensitive). ' +
          'Description is optional (max 5000 characters). Active defaults to true. Requires the `create-category` permission. ' +
          'Categories can then be linked to items through `categoryId`.',
      }),
      ApiBody({
        type: CreateCategoryDto,
        examples: {
          valid: {
            summary: 'Create category example',
            value: {
              name: 'Kitchen',
              description: 'Prepares and cooks all food for the restaurant.',
              is_active: true,
            },
          },
          inactive: {
            summary: 'Create an inactive category',
            value: { name: 'Seasonal Staff', is_active: false },
          },
        },
      } as any),
      ApiResponse({
        status: 201,
        description: 'Category created successfully.',
        schema: {
          example: {
            success: true,
            message: 'Category created successfully',
            tenant: 'tenant_brian',
            data: categoryExample,
          },
        },
      }),
      ApiResponse({
        status: 400,
        description:
          'Validation failed (for example Category Name is missing, or Description is not text or longer than 5000 characters).',
        ...errorExample(['Category Name is required.'], 'Bad Request', 400),
      }),
      ApiResponse({
        status: 401,
        description: 'Missing or invalid access token.',
        ...errorExample('Unauthorized', 'Unauthorized', 401),
      }),
      ApiResponse({
        status: 403,
        description: 'The user does not have the create-category permission.',
        ...errorExample('Forbidden resource', 'Forbidden', 403),
      }),
      ApiResponse({
        status: 409,
        description: 'A category with this name already exists.',
        ...errorExample('A category with this name already exists.', 'Conflict', 409),
      }),
    ),

  FindAll: () =>
    applyDecorators(
      ApiOperation({
        summary: 'List tenant categories',
        description:
          'Returns categories, newest first, with optional pagination, search (Category Name or Description) and Active filter. ' +
          'Each record includes `item_count`. Requires the `view-category` permission.',
      }),
      ApiQuery({
        name: 'page',
        required: false,
        type: Number,
        example: 1,
        description: 'Page number (defaults to 1). Only used together with `limit`.',
      }),
      ApiQuery({
        name: 'limit',
        required: false,
        type: Number,
        example: 10,
        description: 'Page size (1-100). When omitted, every matching category is returned.',
      }),
      ApiQuery({
        name: 'search',
        required: false,
        type: String,
        example: 'kit',
        description: 'Case-insensitive partial match on Category Name or Description.',
      }),
      ApiQuery({
        name: 'is_active',
        required: false,
        type: Boolean,
        example: true,
        description: 'Filter by Active (true = active only, false = inactive only). Omit for all.',
      }),
      ApiResponse({
        status: 200,
        description: 'Categories fetched successfully.',
        schema: {
          example: {
            success: true,
            tenant: 'tenant_brian',
            meta: { total: 1, page: 1, lastPage: 1 },
            data: [categoryExample],
          },
        },
      }),
      ApiResponse({
        status: 401,
        description: 'Missing or invalid access token.',
        ...errorExample('Unauthorized', 'Unauthorized', 401),
      }),
      ApiResponse({
        status: 403,
        description: 'The user does not have the view-category permission.',
        ...errorExample('Forbidden resource', 'Forbidden', 403),
      }),
    ),

  Search: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Search tenant categories',
        description:
          'Filters categories field by field. At least one filter is required, otherwise an empty list is returned. ' +
          'The name filter matches Category Name or Description; the description filter matches Description only. ' +
          'Custom form-builder fields can also be used as filters by their field key.',
      }),
      ApiQuery({
        name: 'name',
        required: false,
        type: String,
        example: 'kit',
        description: 'Filter by Category Name or Description (case-insensitive, partial match).',
      }),
      ApiQuery({
        name: 'description',
        required: false,
        type: String,
        example: 'cooks',
        description: 'Filter by Description (case-insensitive, partial match).',
      }),
      ApiQuery({
        name: 'is_active',
        required: false,
        type: Boolean,
        example: true,
        description: 'Filter by Active (true = active, false = inactive).',
      }),
      ApiQuery({
        name: 'limit',
        required: false,
        type: Number,
        example: 15,
        description: 'Maximum number of records to return (1-50). Default is 15.',
      }),
      ApiResponse({
        status: 200,
        description: 'Matching categories fetched successfully.',
        schema: {
          example: { success: true, tenant: 'tenant_brian', count: 1, data: [categoryExample] },
        },
      }),
      ApiResponse({
        status: 401,
        description: 'Missing or invalid access token.',
        ...errorExample('Unauthorized', 'Unauthorized', 401),
      }),
      ApiResponse({
        status: 403,
        description: 'The user does not have the view-category permission.',
        ...errorExample('Forbidden resource', 'Forbidden', 403),
      }),
    ),

  FindOne: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get tenant category by ID',
        description: 'Returns a single category by ID.',
      }),
      ApiParam({ name: 'id', type: Number, example: 1, description: 'Category ID' }),
      ApiResponse({
        status: 200,
        description: 'Category fetched successfully.',
        schema: { example: { success: true, tenant: 'tenant_brian', data: categoryExample } },
      }),
      ApiResponse({
        status: 404,
        description: 'Category not found.',
        ...errorExample('Category with ID 99 not found', 'Not Found', 404),
      }),
    ),

  Update: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Update tenant category',
        description:
          'Updates a category by ID. Only the sent fields change. Renaming keeps the name unique (case-insensitive). ' +
          'Description can be changed, or cleared by sending an empty string or null. ' +
          'Switching Active off keeps existing items linked, but the category is hidden from the Item dropdown ' +
          'and cannot be newly assigned.',
      }),
      ApiParam({ name: 'id', type: Number, example: 1, description: 'Category ID' }),
      ApiBody({
        type: UpdateCategoryDto,
        examples: {
          rename: { summary: 'Rename a category', value: { name: 'Kitchen & Prep' } },
          description: {
            summary: 'Change the description',
            value: { description: 'Hot and cold food preparation.' },
          },
          clearDescription: { summary: 'Clear the description', value: { description: null } },
          deactivate: { summary: 'Mark a category inactive', value: { is_active: false } },
        },
      } as any),
      ApiResponse({
        status: 200,
        description: 'Category updated successfully.',
        schema: {
          example: {
            success: true,
            message: 'Category updated successfully',
            tenant: 'tenant_brian',
            data: { ...categoryExample, name: 'Kitchen & Prep' },
          },
        },
      }),
      ApiResponse({
        status: 400,
        description:
          'Validation failed (for example Category Name is blank, or Description is not text or longer than 5000 characters).',
        ...errorExample(['Category Name is required.'], 'Bad Request', 400),
      }),
      ApiResponse({
        status: 404,
        description: 'Category not found.',
        ...errorExample('Category with ID 99 not found', 'Not Found', 404),
      }),
      ApiResponse({
        status: 409,
        description: 'Another category already uses this name.',
        ...errorExample('A category with this name already exists.', 'Conflict', 409),
      }),
    ),

  Delete: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Delete tenant category',
        description:
          'Deletes a category by ID. A category that is still linked to items cannot be deleted (409): ' +
          'remove it from those items first, or mark it inactive instead.',
      }),
      ApiParam({ name: 'id', type: Number, example: 1, description: 'Category ID' }),
      ApiResponse({
        status: 200,
        description: 'Category deleted successfully.',
        schema: {
          example: {
            success: true,
            message: 'Record deleted successfully',
            tenant: 'tenant_brian',
            deletedId: 1,
          },
        },
      }),
      ApiResponse({
        status: 404,
        description: 'Category not found.',
        ...errorExample('Record with ID 99 not found', 'Not Found', 404),
      }),
      ApiResponse({
        status: 409,
        description: 'The category is linked to items.',
        ...errorExample(
          'This category cannot be deleted because it is linked to items. Please remove this category from items first.',
          'Conflict',
          409,
        ),
      }),
    ),

  BulkDelete: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Bulk delete tenant categories',
        description:
          'Deletes several categories by ID. Every ID must exist, and none of them may be linked to items (409). ' +
          'Requires the delete-category permission.',
      }),
      ApiBody({
        type: BulkDeleteDto,
        examples: { valid: { summary: 'Delete two categories', value: { ids: [3, 4] } } },
      } as any),
      ApiResponse({
        status: 200,
        description: 'Categories deleted successfully.',
        schema: {
          example: {
            success: true,
            message: '2 record(s) deleted successfully',
            tenant: 'tenant_brian',
            data: { deletedIds: [3, 4], count: 2 },
          },
        },
      }),
      ApiResponse({
        status: 400,
        description: 'No valid IDs were sent (ids must be a non-empty array of unique integers).',
        ...errorExample('At least one valid ID is required', 'Bad Request', 400),
      }),
      ApiResponse({
        status: 401,
        description: 'Missing or invalid access token.',
        ...errorExample('Unauthorized', 'Unauthorized', 401),
      }),
      ApiResponse({
        status: 403,
        description: 'The user does not have the delete-category permission.',
        ...errorExample('Forbidden resource', 'Forbidden', 403),
      }),
      ApiResponse({
        status: 404,
        description: 'One or more categories were not found.',
        ...errorExample('Records not found for IDs: 99, 100', 'Not Found', 404),
      }),
      ApiResponse({
        status: 409,
        description: 'One or more categories are linked to items.',
        ...errorExample(
          'These categories cannot be deleted because they are linked to items. Please remove the categories from items first.',
          'Conflict',
          409,
        ),
      }),
    ),
};
