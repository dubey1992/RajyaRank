import { Controller, Get, Header } from '@nestjs/common';
import { INSTITUTE_TRIAL_DAYS, type InstitutePricingView } from '@rajyarank/contracts';
import { Public } from '../common/decorators/public.decorator';
import { PublicPage } from '../common/decorators/public-page.decorator';
import { PrismaService } from '../prisma/prisma.service';

/** Institute prices for the public website, read from the same rows the
 *  checkout charges from. */
@Controller()
export class InstitutePricingController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @PublicPage()
  @Get('institute-pricing')
  @Header('Cache-Control', 'public, max-age=60')
  async pricing(): Promise<InstitutePricingView> {
    const [plans, trial, packs] = await Promise.all([
      this.prisma.subscriptionPlan.findMany({
        where: { active: true },
        orderBy: { sequence: 'asc' },
        select: { code: true, nameHi: true, nameEn: true, priceMonthlyMinor: true, maxActiveStudents: true, maxStaffSeats: true, aiCreditsMonthly: true },
      }),
      this.prisma.subscriptionPlan.findUnique({ where: { code: 'FREE_TRIAL' }, select: { maxActiveStudents: true } }),
      this.prisma.product.findMany({
        where: { kind: 'AI_CREDIT_PACK', active: true, aiCreditAmount: { not: null } },
        orderBy: { priceMinor: 'asc' },
        select: { priceMinor: true, aiCreditAmount: true },
      }),
    ]);
    return {
      plans,
      trial: trial && { days: INSTITUTE_TRIAL_DAYS, maxStudents: trial.maxActiveStudents },
      creditPacks: packs.map((p) => ({ priceMinor: p.priceMinor, credits: p.aiCreditAmount! })),
    };
  }
}
