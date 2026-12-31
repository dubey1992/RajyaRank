import { Module } from '@nestjs/common';
import { StudentPlansModule } from '../student-plans/student-plans.module';
import { OversightController } from './oversight.controller';
import { OversightStudentsService } from './oversight-students.service';
import { OversightTestsService } from './oversight-tests.service';

@Module({
  imports: [StudentPlansModule],
  controllers: [OversightController],
  providers: [OversightStudentsService, OversightTestsService],
})
export class OversightModule {}
