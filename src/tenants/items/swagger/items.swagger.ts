import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CreateItemDto, UpdateItemDto } from '../dto';

export const TenantItemsSwagger = {
  Tags: () => ApiTags('Item Management'),
  Auth: () => ApiBearerAuth('access-token'),

  Create: () =>
    applyDecorators(
      ApiOperation({ summary: 'Create item', description: 'Creates an item.' }),
      ApiBody({
        type: CreateItemDto,
        examples: {
          valid: {
            summary: 'Create item',
            value: {
              item_name: 'Beef Sirloin',
              is_active: true,
              vendor_id: 3,
              reporting_group: 7,
              createdBy: 1,
              updatedBy: 1,
            },
          },
        },
      } as any),
      ApiResponse({ status: 201, description: 'Item created successfully.' }),
      ApiResponse({ status: 400, description: 'Validation failed.' }),
    ),

  FindAll: () =>
    applyDecorators(
      ApiOperation({
        summary: 'List items',
        description:
          'Returns tenant items with optional pagination. Filter by `category_id` / `categoryId` (exact match on the Category FK) and `is_active`.',
      }),
      ApiQuery({ name: 'page', required: false, type: Number, example: 1 }),
      ApiQuery({ name: 'limit', required: false, type: Number, example: 15 }),
      ApiQuery({
        name: 'category_id',
        required: false,
        type: Number,
        example: 1,
        description: 'Filter by Category ID. Alias: categoryId.',
      }),
      ApiQuery({
        name: 'is_active',
        required: false,
        type: Boolean,
        example: true,
        description: 'Filter by Active toggle (true = active, false = inactive).',
      }),
      ApiResponse({ status: 200, description: 'Items fetched successfully.' }),
    ),

  Search: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Search items',
        description:
          'Filters items by item_name, is_active, and category_id / categoryId / category (exact Category FK match).',
      }),
      ApiQuery({ name: 'item_name', required: false, type: String, example: 'Orange' }),
      ApiQuery({
        name: 'category_id',
        required: false,
        type: Number,
        example: 1,
        description: 'Filter by Category ID. Aliases: categoryId, category.',
      }),
      ApiQuery({
        name: 'is_active',
        required: false,
        type: Boolean,
        example: true,
        description: 'Filter by Active toggle (true = active, false = inactive).',
      }),
      ApiQuery({ name: 'limit', required: false, type: Number, example: 15 }),
      ApiResponse({ status: 200, description: 'Matching items fetched successfully.' }),
    ),

  FindOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Get item by ID', description: 'Fetches one item by numeric ID.' }),
      ApiParam({ name: 'id', type: Number, example: 1 }),
      ApiResponse({ status: 200, description: 'Item fetched successfully.' }),
      ApiResponse({ status: 404, description: 'Item not found.' }),
    ),

  Update: () =>
    applyDecorators(
      ApiOperation({ summary: 'Update item', description: 'Updates item fields.' }),
      ApiParam({ name: 'id', type: Number, example: 1 }),
      ApiBody({
        type: UpdateItemDto,
        examples: {
          valid: {
            summary: 'Update item',
            value: {
              item_name: 'Beef Tenderloin',
              reporting_group: 7,
              updatedBy: 2,
            },
          },
        },
      } as any),
      ApiResponse({ status: 200, description: 'Item updated successfully.' }),
      ApiResponse({ status: 400, description: 'Validation failed.' }),
      ApiResponse({ status: 404, description: 'Item not found.' }),
    ),

  Delete: () =>
    applyDecorators(
      ApiOperation({ summary: 'Delete item', description: 'Deletes an item by ID.' }),
      ApiParam({ name: 'id', type: Number, example: 1 }),
      ApiResponse({ status: 200, description: 'Item deleted successfully.' }),
      ApiResponse({ status: 404, description: 'Item not found.' }),
    ),
};