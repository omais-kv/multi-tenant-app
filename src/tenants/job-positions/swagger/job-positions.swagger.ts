import {applyDecorators} from '@nestjs/common';
import {ApiBearerAuth, ApiBody, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags} from '@nestjs/swagger';
import {CreateJobPositionDto, UpdateJobPositionDto} from '../dto';

export const TenantJobPositionsSwagger = {
    Tags: () => ApiTags('Job Position Management'),
    Auth: () => ApiBearerAuth('access-token'),

    Create: () =>
        applyDecorators(
            ApiOperation({
                summary: 'Create tenant job position',
                description:
                    'Creates a job position for the current tenant, including optional description, department and permission mapping. ' +
                    'departmentId must be an existing, active department (see Department Management).',
            }),
            ApiBody({
                type: CreateJobPositionDto,
                examples: {
                    valid: {
                        summary: 'Create job position',
                        value: {
                            name: 'Shift Manager',
                            description: 'Supervises day-to-day floor operations.',
                            departmentId: 1,
                            permissionIds: [1, 2, 5],
                        },
                    },
                },
            } as any),
            ApiResponse({
                status: 201,
                description: 'Job position created successfully.',
            }),
            ApiResponse({
                status: 400,
                description:
                    'Validation failed, duplicate name, invalid permission IDs, or the selected department does not exist / is inactive.',
            }),
        ),

    FindAll: () =>
        applyDecorators(
            ApiOperation({
                summary: 'List tenant job positions',
                description:
                    'Returns tenant job positions with optional pagination. Each position includes its `department` ({ id, name, is_active } or null) and `departmentId`. ' +
                    'Also includes `people_count` (users with this position) and `forms_assigned_count` (non-archived data-collection templates that assign to this position). ' +
                    'Permissions are grouped by module (same shape as create/update responses and the permissions API).',
            }),
            ApiQuery({
                name: 'page',
                required: false,
                type: Number,
                example: 1,
                description: 'Optional page number. Defaults to 1 when provided as invalid.',
            }),
            ApiQuery({
                name: 'limit',
                required: false,
                type: Number,
                example: 10,
                description: 'Optional page size. Defaults to 15 when omitted; use limit=0 to return all records.',
            }),
            ApiResponse({
                status: 200,
                description: 'Job positions fetched successfully.',
                schema: {
                    example: {
                        success: true,
                        data: [
                            {
                                id: 1,
                                name: 'Shift Manager',
                                description: 'Supervises day-to-day floor operations.',
                                departmentId: 1,
                                department: {id: 1, name: 'Kitchen', is_active: true},
                                people_count: 3,
                                forms_assigned_count: 2,
                                permissions: [
                                    {
                                        module: { name: 'User' },
                                        permissions: [
                                            { id: 1, name: 'Create' },
                                            { id: 32, name: 'View' },
                                        ],
                                    },
                                    {
                                        module: { name: 'Task' },
                                        permissions: [
                                            { id: 46, name: 'View' },
                                            { id: 47, name: 'Submit' },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                },
            }),
        ),

    Search: () =>
        applyDecorators(
            ApiOperation({
                summary: 'Search tenant job positions',
                description: 'Filters tenant job positions using explicit field-by-field filters.',
            }),
            ApiQuery({
                name: 'name',
                required: false,
                type: String,
                example: 'Manager',
                description: 'Filter by job position name.',
            }),
            ApiQuery({
                name: 'description',
                required: false,
                type: String,
                example: 'floor operations',
                description: 'Filter by description.',
            }),
            ApiQuery({
                name: 'permission_id',
                required: false,
                type: Number,
                example: 5,
                description: 'Filter by permission ID (snake_case). Alias of permissionId.',
            }),
            ApiQuery({
                name: 'permissionId',
                required: false,
                type: Number,
                example: 5,
                description: 'Filter by permission ID (camelCase). Alias of permission_id.',
            }),
            ApiQuery({
                name: 'department_id',
                required: false,
                type: Number,
                example: 1,
                description: 'Filter by department ID (snake_case). Alias of departmentId.',
            }),
            ApiQuery({
                name: 'departmentId',
                required: false,
                type: Number,
                example: 1,
                description: 'Filter by department ID (camelCase). Alias of department_id.',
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
                description: 'Matching job positions fetched successfully.',
            }),
        ),

    FindOne: () =>
        applyDecorators(
            ApiOperation({
                summary: 'Get tenant job position by ID',
                description:
                    'Fetches one tenant job position by numeric ID with related permissions and its department ({ id, name, is_active } or null).',
            }),
            ApiParam({
                name: 'id',
                type: Number,
                example: 1,
                description: 'Job position ID.',
            }),
            ApiResponse({
                status: 200,
                description: 'Job position fetched successfully.',
            }),
            ApiResponse({
                status: 404,
                description: 'Job position not found.',
            }),
        ),

    Update: () =>
        applyDecorators(
            ApiOperation({
                summary: 'Update tenant job position',
                description:
                    'Updates tenant job position fields, department and permission assignments. Send departmentId: null to clear the department. ' +
                    'A newly selected department must exist and be active; keeping the current department is always accepted.',
            }),
            ApiParam({
                name: 'id',
                type: Number,
                example: 1,
                description: 'Job position ID.',
            }),
            ApiBody({
                type: UpdateJobPositionDto,
                examples: {
                    valid: {
                        summary: 'Update job position',
                        value: {
                            name: 'Senior Shift Manager',
                            description: 'Leads shift operations and coaching.',
                            departmentId: 2,
                            permissionIds: [1, 4, 6],
                        },
                    },
                },
            } as any),
            ApiResponse({
                status: 200,
                description: 'Job position updated successfully.',
            }),
            ApiResponse({
                status: 400,
                description:
                    'Validation failed, invalid permission IDs, or the selected department does not exist / is inactive.',
            }),
            ApiResponse({
                status: 404,
                description: 'Job position not found.',
            }),
        ),

    Delete: () =>
        applyDecorators(
            ApiOperation({
                summary: 'Delete tenant job position',
                description: 'Deletes a tenant job position by ID.',
            }),
            ApiParam({
                name: 'id',
                type: Number,
                example: 1,
                description: 'Job position ID.',
            }),
            ApiResponse({
                status: 200,
                description: 'Job position deleted successfully.',
            }),
            ApiResponse({
                status: 404,
                description: 'Job position not found.',
            }),
        ),
};
