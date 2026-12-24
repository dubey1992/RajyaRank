import { Controller, Get } from '@nestjs/common';
import { RequirePermission } from '../authz/decorators';
import { SelfLearningService } from './self-learning.service';

/** School-content readiness (SL-02) — gated `course.manage`, the same gate
 *  every other curriculum-authoring admin screen uses. */
@Controller('admin/self-learning')
export class AdminSelfLearningController {
  constructor(private readonly selfLearning: SelfLearningService) {}

  @Get('readiness')
  @RequirePermission('course.manage')
  readiness() {
    return this.selfLearning.adminReadiness();
  }
}
