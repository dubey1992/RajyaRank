import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CoursesController } from './courses.controller';
import { CoursesService } from './courses.service';
import { CoursePricingController } from './course-pricing.controller';
import { CouponsController } from './coupons.controller';
import { CoursePricingService } from './course-pricing.service';
import { CourseChangesController } from './course-changes.controller';
import { CourseChangesService } from './course-changes.service';

@Module({
  imports: [AuthModule], // for TokenService (course-preview tokens)
  controllers: [CoursesController, CoursePricingController, CouponsController, CourseChangesController],
  providers: [CoursesService, CoursePricingService, CourseChangesService],
  exports: [CoursesService],
})
export class CoursesModule {}
