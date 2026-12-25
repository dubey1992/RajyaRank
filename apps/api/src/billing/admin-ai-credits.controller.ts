import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { editSchema, upsertAiCreditPackSchema, type UpsertAiCreditPack } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { AiCreditsService } from './ai-credits.service';

/** Super Admin's AI Credits tab on Manage Plans — the top-up pack catalog
 *  (previously seed.ts-only) and the platform-wide transaction ledger.
 *  Same org.manage gate as BillingController's institute-plan routes, which
 *  this screen sits alongside. */
@Controller('admin/ai-credits')
export class AdminAiCreditsController {
  constructor(private readonly aiCredits: AiCreditsService) {}

  @Get('packs')
  @RequirePermission('org.manage')
  listPacks() {
    return this.aiCredits.adminListPacks();
  }

  @Post('packs')
  @RequirePermission('org.manage')
  createPack(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(upsertAiCreditPackSchema)) body: UpsertAiCreditPack,
  ) {
    return this.aiCredits.adminCreatePack(principal, body);
  }

  @Patch('packs/:id')
  @RequirePermission('org.manage')
  updatePack(
    @CurrentPrincipal() principal: Principal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(editSchema(upsertAiCreditPackSchema))) body: Partial<UpsertAiCreditPack>,
  ) {
    return this.aiCredits.adminUpdatePack(principal, id, body);
  }

  @Get('transactions')
  @RequirePermission('org.manage')
  listTransactions(@Query('orgId') orgId?: string) {
    return this.aiCredits.adminListTransactions(orgId);
  }
}
