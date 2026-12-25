import { Module } from '@nestjs/common';
import { StudentModule } from '../student/student.module';
import { SelfLearningController } from './self-learning.controller';
import { AdminSelfLearningController } from './admin-self-learning.controller';
import { SelfLearningService } from './self-learning.service';
import { StudentStartController } from './student-start.controller';
import { StudentStartService } from './student-start.service';

@Module({
  imports: [StudentModule], // StudyPlanService.generate() — self-learning's StudyPlan branch
  controllers: [SelfLearningController, AdminSelfLearningController, StudentStartController],
  providers: [SelfLearningService, StudentStartService],
})
export class SelfLearningModule {}
