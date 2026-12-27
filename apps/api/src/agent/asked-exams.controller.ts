import { Controller, Get } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { RequirePermission } from '../authz/decorators';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { AskedExamsService } from './asked-exams.service';

/** Same gate as the Independent Students list: Support Agent and Academic Head
 *  hold this permission too, so the service also checks for a Super Admin. */
@Controller('admin/asked-exams')
export class AskedExamsController {
  constructor(private readonly asked: AskedExamsService) {}

  @Get()
  @RequirePermission('support.manage')
  list(@CurrentPrincipal() p: Principal) {
    return this.asked.list(p);
  }
}
