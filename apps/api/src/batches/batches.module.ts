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
  // LiveClassesModule's import of this module.
  exports: [BatchesService],
})
export class BatchesModule {}
