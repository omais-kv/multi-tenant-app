import { Module } from '@nestjs/common';
import { DynamicFieldsService } from '../form-builder/services';
import { CategoriesController } from './categories.controller';
import { CategoriesService } from './categories.service';

@Module({
  controllers: [CategoriesController],
  providers: [CategoriesService, DynamicFieldsService],
  exports: [CategoriesService],
})
export class CategoriesModule {}
