import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, Req } from '@nestjs/common';
import { TenantAccess } from '../../common/decorators/tenant-access.decorator';
import { DepartmentsService } from './departments.service';
import { BulkDeleteDto } from '../../common/dto';
import { TenantDepartmentsSwagger } from './swagger';

@TenantDepartmentsSwagger.Tags()
@TenantDepartmentsSwagger.Auth()
@Controller(['departments', 'tenant/:tenantId/departments'])
export class DepartmentsController {
  constructor(private readonly departmentsService: DepartmentsService) {}

  @TenantAccess('create-department')
  @Post()
  @TenantDepartmentsSwagger.Create()
  create(@Req() req, @Body() body: any) {
    return this.departmentsService.create(req, body);
  }

  @TenantAccess('view-department')
  @Get()
  @TenantDepartmentsSwagger.FindAll()
  findAll(
    @Req() req,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('search') search?: string,
    @Query('is_active') isActive?: string,
  ) {
    const parsedPage = Number(page);
    const parsedLimit = limit === undefined ? undefined : Number(limit);

    return this.departmentsService.paginate(
      req,
      Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
      [],
      Number.isFinite(parsedLimit) ? parsedLimit : undefined,
      { search, is_active: isActive },
    );
  }

  @TenantAccess('view-department')
  @Get('search')
  @TenantDepartmentsSwagger.Search()
  search(@Req() req, @Query() query: Record<string, any>) {
    const limit = query?.limit !== undefined ? Number(query.limit) : undefined;
    const { limit: _limit, ...filters } = query || {};
    return this.departmentsService.search(req, Number.isFinite(limit) ? limit : undefined, filters);
  }

  @TenantAccess('view-department')
  @Get(':id')
  @TenantDepartmentsSwagger.FindOne()
  findOne(@Req() req, @Param('id', ParseIntPipe) id: number) {
    return this.departmentsService.findOne(req, id);
  }

  @TenantAccess('edit-department')
  @Put(':id')
  @TenantDepartmentsSwagger.Update()
  update(@Req() req, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.departmentsService.update(req, id, body);
  }

  @TenantAccess('delete-department')
  @Delete('bulk')
  @TenantDepartmentsSwagger.BulkDelete()
  bulkRemove(@Req() req, @Body() dto: BulkDeleteDto) {
    return this.departmentsService.bulkDelete(req, dto.ids);
  }

  @TenantAccess('delete-department')
  @Delete(':id')
  @TenantDepartmentsSwagger.Delete()
  remove(@Req() req, @Param('id', ParseIntPipe) id: number) {
    return this.departmentsService.delete(req, id);
  }
}