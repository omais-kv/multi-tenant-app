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
import { CreateDepartmentDto, UpdateDepartmentDto } from '../dto';

const departmentExample = {
  id: 1,
  name: 'Kitchen',
  description: 'Prepares and cooks all food for the restaurant.',
  is_active: true,
  job_position_count: 2,
  created_by: 1,
  updated_by: 1,
  created_at: '2026-12-10T08:00:00.000Z',
  updated_at: '2026-12-10T08:00:00.000Z',
};

const errorExample = (message: string | string[], error: string, statusCode: number) => ({
  schema: { example: { message, error, statusCode } },
});

export const TenantDepartmentsSwagger = {
  Tags: () => ApiTags('Department Management'),
  Auth: () => ApiBearerAuth('access-token'),

  Create: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Create tenant department',
        description:
          'Creates a department for the current tenant. Department Name is required and must be unique (case-insensitive). ' +
          'Description is optional (max 5000 characters). Active defaults to true. Requires the `create-department` permission. ' +
          'Departments can then be linked to job positions through `departmentId`.',
      }),
      ApiBody({
        type: CreateDepartmentDto,
        examples: {
          valid: {
            summary: 'Create department example',
            value: {
              name: 'Kitchen',
              description: 'Prepares and cooks all food for the restaurant.',
              is_active: true,
            },
          },
          inactive: {
            summary: 'Create an inactive department',
            value: { name: 'Seasonal Staff', is_active: false },
          },
        },
      } as any),
      ApiResponse({
        status: 201,
        description: 'Department created successfully.',
        schema: {
          example: {
            success: true,
            message: 'Department created successfully',
            tenant: 'tenant_brian',
            data: departmentExample,
          },
        },
      }),
      ApiResponse({
        status: 400,
        description:
          'Validation failed (for example Department Name is missing, or Description is not text or longer than 5000 characters).',
        ...errorExample(['Department Name is required.'], 'Bad Request', 400),
      }),
      ApiResponse({
        status: 401,
        description: 'Missing or invalid access token.',
        ...errorExample('Unauthorized', 'Unauthorized', 401),
      }),
      ApiResponse({
        status: 403,
        description: 'The user does not have the create-department permission.',
        ...errorExample('Forbidden resource', 'Forbidden', 403),
      }),
      ApiResponse({
        status: 409,
        description: 'A department with this name already exists.',
        ...errorExample('A department with this name already exists.', 'Conflict', 409),
      }),
    ),

  FindAll: () =>
    applyDecorators(
      ApiOperation({
        summary: 'List tenant departments',
        description:
          'Returns departments, newest first, with optional pagination, search (Department Name or Description) and Active filter. ' +
          'Each record includes `job_position_count`. Requires the `view-department` permission.',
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
        description: 'Page size (1-100). When omitted, every matching department is returned.',
      }),
      ApiQuery({
        name: 'search',
        required: false,
        type: String,
        example: 'kit',
        description: 'Case-insensitive partial match on Department Name or Description.',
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
        description: 'Departments fetched successfully.',
        schema: {
          example: {
            success: true,
            tenant: 'tenant_brian',
            meta: { total: 1, page: 1, lastPage: 1 },
            data: [departmentExample],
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
        description: 'The user does not have the view-department permission.',
        ...errorExample('Forbidden resource', 'Forbidden', 403),
      }),
    ),

  Search: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Search tenant departments',
        description:
          'Filters departments field by field. At least one filter is required, otherwise an empty list is returned. ' +
          'The name filter matches Department Name or Description; the description filter matches Description only. ' +
          'Custom form-builder fields can also be used as filters by their field key.',
      }),
      ApiQuery({
        name: 'name',
        required: false,
        type: String,
        example: 'kit',
        description: 'Filter by Department Name or Description (case-insensitive, partial match).',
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
        description: 'Matching departments fetched successfully.',
        schema: {
          example: { success: true, tenant: 'tenant_brian', count: 1, data: [departmentExample] },
        },
      }),
      ApiResponse({
        status: 401,
        description: 'Missing or invalid access token.',
        ...errorExample('Unauthorized', 'Unauthorized', 401),
      }),
      ApiResponse({
        status: 403,
        description: 'The user does not have the view-department permission.',
        ...errorExample('Forbidden resource', 'Forbidden', 403),
      }),
    ),

  FindOne: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Get tenant department by ID',
        description: 'Returns a single department by ID.',
      }),
      ApiParam({ name: 'id', type: Number, example: 1, description: 'Department ID' }),
      ApiResponse({
        status: 200,
        description: 'Department fetched successfully.',
        schema: { example: { success: true, tenant: 'tenant_brian', data: departmentExample } },
      }),
      ApiResponse({
        status: 404,
        description: 'Department not found.',
        ...errorExample('Department with ID 99 not found', 'Not Found', 404),
      }),
    ),

  Update: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Update tenant department',
        description:
          'Updates a department by ID. Only the sent fields change. Renaming keeps the name unique (case-insensitive). ' +
          'Description can be changed, or cleared by sending an empty string or null. ' +
          'Switching Active off keeps existing job positions linked, but the department is hidden from the Job Position dropdown ' +
          'and cannot be newly assigned.',
      }),
      ApiParam({ name: 'id', type: Number, example: 1, description: 'Department ID' }),
      ApiBody({
        type: UpdateDepartmentDto,
        examples: {
          rename: { summary: 'Rename a department', value: { name: 'Kitchen & Prep' } },
          description: {
            summary: 'Change the description',
            value: { description: 'Hot and cold food preparation.' },
          },
          clearDescription: { summary: 'Clear the description', value: { description: null } },
          deactivate: { summary: 'Mark a department inactive', value: { is_active: false } },
        },
      } as any),
      ApiResponse({
        status: 200,
        description: 'Department updated successfully.',
        schema: {
          example: {
            success: true,
            message: 'Department updated successfully',
            tenant: 'tenant_brian',
            data: { ...departmentExample, name: 'Kitchen & Prep' },
          },
        },
      }),
      ApiResponse({
        status: 400,
        description:
          'Validation failed (for example Department Name is blank, or Description is not text or longer than 5000 characters).',
        ...errorExample(['Department Name is required.'], 'Bad Request', 400),
      }),
      ApiResponse({
        status: 404,
        description: 'Department not found.',
        ...errorExample('Department with ID 99 not found', 'Not Found', 404),
      }),
      ApiResponse({
        status: 409,
        description: 'Another department already uses this name.',
        ...errorExample('A department with this name already exists.', 'Conflict', 409),
      }),
    ),

  Delete: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Delete tenant department',
        description:
          'Deletes a department by ID. A department that is still linked to job positions cannot be deleted (409): ' +
          'remove it from those job positions first, or mark it inactive instead.',
      }),
      ApiParam({ name: 'id', type: Number, example: 1, description: 'Department ID' }),
      ApiResponse({
        status: 200,
        description: 'Department deleted successfully.',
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
        description: 'Department not found.',
        ...errorExample('Record with ID 99 not found', 'Not Found', 404),
      }),
      ApiResponse({
        status: 409,
        description: 'The department is linked to job positions.',
        ...errorExample(
          'This department cannot be deleted because it is linked to job positions. Please remove this department from job positions first.',
          'Conflict',
          409,
        ),
      }),
    ),

  BulkDelete: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Bulk delete tenant departments',
        description:
          'Deletes several departments by ID. Every ID must exist, and none of them may be linked to job positions (409). ' +
          'Requires the delete-department permission.',
      }),
      ApiBody({
        type: BulkDeleteDto,
        examples: { valid: { summary: 'Delete two departments', value: { ids: [3, 4] } } },
      } as any),
      ApiResponse({
        status: 200,
        description: 'Departments deleted successfully.',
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
        description: 'The user does not have the delete-department permission.',
        ...errorExample('Forbidden resource', 'Forbidden', 403),
      }),
      ApiResponse({
        status: 404,
        description: 'One or more departments were not found.',
        ...errorExample('Records not found for IDs: 99, 100', 'Not Found', 404),
      }),
      ApiResponse({
        status: 409,
        description: 'One or more departments are linked to job positions.',
        ...errorExample(
          'These departments cannot be deleted because they are linked to job positions. Please remove the departments from job positions first.',
          'Conflict',
          409,
        ),
      }),
    ),
};
