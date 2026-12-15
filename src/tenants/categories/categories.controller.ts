import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, Req } from '@nestjs/common';
import { TenantAccess } from '../../common/decorators/tenant-access.decorator';
import { CategoriesService } from './categories.service';
import { BulkDeleteDto } from '../../common/dto';
import { TenantCategoriesSwagger } from './swagger';

@TenantCategoriesSwagger.Tags()
@TenantCategoriesSwagger.Auth()
@Controller(['categories', 'tenant/:tenantId/categories'])
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @TenantAccess('create-category')
  @Post()
  @TenantCategoriesSwagger.Create()
  create(@Req() req, @Body() body: any) {
    return this.categoriesService.create(req, body);
  }

  @TenantAccess('view-category')
  @Get()
  @TenantCategoriesSwagger.FindAll()
  findAll(
    @Req() req,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('search') search?: string,
    @Query('is_active') isActive?: string,
  ) {
    const parsedPage = Number(page);
    const parsedLimit = limit === undefined ? undefined : Number(limit);

    return this.categoriesService.paginate(
      req,
      Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
      [],
      Number.isFinite(parsedLimit) ? parsedLimit : undefined,
      { search, is_active: isActive },
    );
  }

  @TenantAccess('view-category')
  @Get('search')
  @TenantCategoriesSwagger.Search()
  search(@Req() req, @Query() query: Record<string, any>) {
    const limit = query?.limit !== undefined ? Number(query.limit) : undefined;
    const { limit: _limit, ...filters } = query || {};
    return this.categoriesService.search(req, Number.isFinite(limit) ? limit : undefined, filters);
  }

  @TenantAccess('view-category')
  @Get(':id')
  @TenantCategoriesSwagger.FindOne()
  findOne(@Req() req, @Param('id', ParseIntPipe) id: number) {
    return this.categoriesService.findOne(req, id);
  }

  @TenantAccess('edit-category')
  @Put(':id')
  @TenantCategoriesSwagger.Update()
  update(@Req() req, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.categoriesService.update(req, id, body);
  }

  @TenantAccess('delete-category')
  @Delete('bulk')
  @TenantCategoriesSwagger.BulkDelete()
  bulkRemove(@Req() req, @Body() dto: BulkDeleteDto) {
    return this.categoriesService.bulkDelete(req, dto.ids);
  }

  @TenantAccess('delete-category')
  @Delete(':id')
  @TenantCategoriesSwagger.Delete()
  remove(@Req() req, @Param('id', ParseIntPipe) id: number) {
    return this.categoriesService.delete(req, id);
  }
}
