import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { addClassNoteSchema, markAttendanceSchema, type AddClassNoteInput, type MarkAttendanceInput } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { AttendanceService } from './attendance.service';

/** Roll call / attendance — AttendanceToday, AttendanceRegister,
 *  AttendanceReport, MarkAttendance screens. `attendance.mark` lets a
 *  Teacher mark their own sessions; `attendance.override` (checked inside
 *  the service, not the controller) is required additionally once a session
 *  is >24h past its end. */
@Controller('admin/attendance')
export class AdminAttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('today')
  @RequirePermission('attendance.view')
  today(@CurrentPrincipal() principal: Principal) {
    return this.attendance.today(principal);
  }

  @Get('sessions/:sessionId')
  @RequirePermission('attendance.view')
  sessionDetail(@CurrentPrincipal() principal: Principal, @Param('sessionId') sessionId: string) {
    return this.attendance.sessionDetail(principal, sessionId);
  }

  @Post('sessions/:sessionId/mark')
  @RequirePermission('attendance.mark')
  mark(@CurrentPrincipal() principal: Principal, @Param('sessionId') sessionId: string, @Body(new ZodValidationPipe(markAttendanceSchema)) dto: MarkAttendanceInput) {
    return this.attendance.mark(principal, sessionId, dto);
  }

  @Post('sessions/:sessionId/note')
  @RequirePermission('attendance.mark')
  addNote(@CurrentPrincipal() principal: Principal, @Param('sessionId') sessionId: string, @Body(new ZodValidationPipe(addClassNoteSchema)) dto: AddClassNoteInput) {
    return this.attendance.addNote(principal, sessionId, dto);
  }

  @Get('batches/:id/register')
  @RequirePermission('attendance.view')
  register(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Query('weekStart') weekStart: string) {
    return this.attendance.register(principal, id, weekStart);
  }

  @Get('batches/:id/report')
  @RequirePermission('attendance.view')
  report(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.attendance.report(principal, id);
  }

  /** Head-facing per-teacher activity summary (fix-note item 7c). */
  @Get('teachers/summary')
  @RequirePermission('reports.view')
  teacherActivitySummary(@CurrentPrincipal() principal: Principal) {
    return this.attendance.teacherActivitySummary(principal);
  }
}

/** TeacherHome / Teacher "Today" screen — a teacher's own sessions today.
 *  Always the caller's own data, so no scope check beyond holding the
 *  permission (every TEACHER already has attendance.view). */
@Controller('teacher')
export class TeacherController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('today')
  @RequirePermission('attendance.view')
  today(@CurrentPrincipal() principal: Principal) {
    return this.attendance.myToday(principal);
  }

  @Get('upcoming')
  @RequirePermission('attendance.view')
  upcoming(@CurrentPrincipal() principal: Principal) {
    return this.attendance.myUpcoming(principal);
  }

  @Get('timetable')
  @RequirePermission('attendance.view')
  timetable(@CurrentPrincipal() principal: Principal) {
    return this.attendance.myTimetable(principal);
  }

  @Get('batches')
  @RequirePermission('attendance.view')
  myBatches(@CurrentPrincipal() principal: Principal) {
    return this.attendance.myBatches(principal);
  }
}

/** Student-facing — "My batch" attendance heatmap. No permission decorator,
 *  same account-kind-gated-inline pattern as StudentBatchesController. */
@Controller('student/batches')
export class StudentAttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get(':id/attendance')
  myAttendance(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.attendance.myAttendance(principal, id);
  }

  @Get(':id/class-notes')
  myClassNotes(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.attendance.myClassNotes(principal, id);
  }

  @Get(':id/class-notes/:sessionId/file')
  downloadClassNoteFile(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Param('sessionId') sessionId: string) {
    return this.attendance.downloadClassNoteFile(principal, id, sessionId);
  }
}
