import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { ConceptsModule } from '../concepts/concepts.module';
import { CatalogueController, CatalogueAdminController } from './catalogue.controller';
import { CatalogueAdminService } from './catalogue-admin.service';

@Module({
  imports: [CoursesModule, ConceptsModule], // CoursesModule for CoursesService.previewData; ConceptsModule for the public syllabus page (AT-01)
  controllers: [CatalogueController, CatalogueAdminController],
  providers: [CatalogueAdminService],
})
export class CatalogueModule {}
