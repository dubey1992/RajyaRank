import { Module } from '@nestjs/common';
import { StudentModule } from '../student/student.module';
import { SelfLearningController } from './self-learning.controller';
import { AdminSelfLearningController } from './admin-self-learning.controller';
import { SelfLearningService } from './self-learning.service';

@Module({
  imports: [StudentModule], // StudyPlanService.generate() — self-learning's StudyPlan branch
  controllers: [SelfLearningController, AdminSelfLearningController],
  providers: [SelfLearningService],
})
export class SelfLearningModule {}
