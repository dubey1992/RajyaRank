import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { updateStudentMenuGridSchema, type StudentAgeGroup, type StudentMenuItemKey, type UpdateStudentMenuGrid } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { StudentMenuGridService } from './student-menu.service';

@Controller('admin/student-menu-grid')
export class StudentMenuGridController {
  constructor(private readonly grid: StudentMenuGridService) {}

  @Get()
  @RequirePermission('org.manage', { roles: ['SUPER_ADMIN'] })
  view() {
    return this.grid.view();
  }

  @Put()
  @RequirePermission('org.manage', { assurance: 'AAL2', roles: ['SUPER_ADMIN'] })
  update(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(updateStudentMenuGridSchema)) body: UpdateStudentMenuGrid) {
    return this.grid.update(principal, body as Record<StudentMenuItemKey, readonly StudentAgeGroup[]>);
  }

  @Post('reset')
  @RequirePermission('org.manage', { assurance: 'AAL2', roles: ['SUPER_ADMIN'] })
  reset(@CurrentPrincipal() principal: Principal) {
    return this.grid.reset(principal);
  }
}
