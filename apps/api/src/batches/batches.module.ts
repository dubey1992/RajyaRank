import { Module } from '@nestjs/common';
import { AdminBatchesController, AdminBatchMatchTemplatesController, AdminLeaveRequestsController, StudentBatchesController, TeacherLeaveRequestsController } from './batches.controller';
import { AdminAttendanceController, StudentAttendanceController, TeacherController } from './attendance.controller';
import { BatchesService } from './batches.service';
import { AttendanceService } from './attendance.service';

@Module({
  controllers: [
    AdminBatchesController,
    AdminBatchMatchTemplatesController,
    StudentBatchesController,
    AdminAttendanceController,
    StudentAttendanceController,
    TeacherController,
    TeacherLeaveRequestsController,
    AdminLeaveRequestsController,
  ],
  providers: [BatchesService, AttendanceService],
  // BatchesService's scope-check helpers (assertScope/courseScope) are reused
  // by LiveClassesService for the teacher "go live" flow (Phase 2) — see
  // LiveClassesModule's import of this module. AttendanceService is exported
  // for AT-06's get_my_batch tutor tool (AgentModule imports this module).
  exports: [BatchesService, AttendanceService],
})
export class BatchesModule {}
