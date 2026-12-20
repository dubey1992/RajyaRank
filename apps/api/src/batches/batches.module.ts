import { Module } from '@nestjs/common';
import { AdminBatchesController, StudentBatchesController } from './batches.controller';
import { AdminAttendanceController, StudentAttendanceController, TeacherController } from './attendance.controller';
import { BatchesService } from './batches.service';
import { AttendanceService } from './attendance.service';

@Module({
  controllers: [AdminBatchesController, StudentBatchesController, AdminAttendanceController, StudentAttendanceController, TeacherController],
  providers: [BatchesService, AttendanceService],
})
export class BatchesModule {}
