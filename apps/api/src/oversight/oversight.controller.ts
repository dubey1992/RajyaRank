import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@rajyarank/auth';
import { oversightPageSchema, oversightStudentsQuerySchema, oversightTestsQuerySchema, type OversightPageQuery, type OversightStudentsQuery, type OversightTestsQuery } from '@rajyarank/contracts';
import { RequirePermission } from '../authz/decorators';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireFeature } from '../feature-flags/feature.guard';
import { OversightStudentsService } from './oversight-students.service';
import { OversightTestsService } from './oversight-tests.service';

const STUDENTS = new ZodValidationPipe<OversightStudentsQuery>(oversightStudentsQuerySchema as never);
const TESTS = new ZodValidationPipe<OversightTestsQuery>(oversightTestsQuerySchema as never);
const PAGE = new ZodValidationPipe<OversightPageQuery>(oversightPageSchema as never);

/** Every institute's students and tests, for Super Admins. Only GET routes:
 *  the institute keeps control of its own students and tests. The role is
 *  checked as well as the code, because Roles & Permissions can give a code to
 *  any role. */
@Controller('admin/oversight')
@RequirePermission('oversight.view', { roles: ['SUPER_ADMIN'] })
@RequireFeature('super_admin_oversight')
export class OversightController {
  constructor(
    private readonly students: OversightStudentsService,
    private readonly tests: OversightTestsService,
  ) {}

  @Get('choices')
  choices() {
    return this.students.choices();
  }

  @Get('students')
  listStudents(@Query(STUDENTS) query: OversightStudentsQuery) {
    return this.students.list(query);
  }

  @Get('students/export')
  async exportStudents(@CurrentPrincipal() p: Principal, @Query(STUDENTS) query: OversightStudentsQuery, @Res() res: Response) {
    await send(res, 'all-students.csv', await this.students.csv(p, query));
  }

  @Get('students/:id')
  student(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Query(PAGE) { page }: OversightPageQuery) {
    return this.students.detail(p, id, page);
  }

  @Get('tests')
  listTests(@Query(TESTS) query: OversightTestsQuery) {
    return this.tests.list(query);
  }

  @Get('tests/export')
  async exportTests(@CurrentPrincipal() p: Principal, @Query(TESTS) query: OversightTestsQuery, @Res() res: Response) {
    await send(res, 'all-tests.csv', await this.tests.csv(p, query));
  }

  @Get('tests/:id')
  test(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Query(PAGE) { page }: OversightPageQuery) {
    return this.tests.detail(p, id, page);
  }
}

/** Sent in parts, so a long list never sits in memory at once. */
async function send(res: Response, filename: string, parts: AsyncGenerator<string>) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  try {
    for await (const part of parts) {
      if (res.destroyed) return;
      if (!res.write(part)) await new Promise<void>((go) => { res.once('drain', go); res.once('close', go); });
    }
    res.end();
  } catch (err) {
    res.destroy(err as Error); // a cut-off download must not look complete
  }
}
