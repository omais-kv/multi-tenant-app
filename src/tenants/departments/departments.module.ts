import { Module } from '@nestjs/common';
import { DynamicFieldsService } from '../form-builder/services';
import { DepartmentsController } from './departments.controller';
import { DepartmentsService } from './departments.service';

@Module({
  controllers: [DepartmentsController],
  providers: [DepartmentsService, DynamicFieldsService],
  exports: [DepartmentsService],
})
export class DepartmentsModule {}
