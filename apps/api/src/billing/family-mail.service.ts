import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ApiEnv } from '@rajyarank/config/env';
import { ENV } from '../config/config.module';
import { familyPaidEmail, familyRequestEmail } from '../notifications/email-templates/family';
import type { EmailLocale } from '../notifications/email-templates/layout';
import { NotifierService } from '../notifications/notifier.service';
import { PrismaService } from '../prisma/prisma.service';
import { firstNameOf } from '../student/parent-consent.util';

/** Emails to the person who runs a Family plan (SS-03). They may have no
 *  account, so these go to the address and not through notifications. */
@Injectable()
export class FamilyMailService {
  private readonly logger = new Logger(FamilyMailService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: NotifierService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  /** Never throws: the money has been taken and the plan is already on. */
  async paid(holderId: string): Promise<void> {
    await this.toManagers({ holderId }, (locale, max) => familyPaidEmail(locale, max, this.page(locale)));
  }

  async asked(familyIds: string[], childName: string | null): Promise<void> {
    await this.toManagers({ id: { in: familyIds } }, (locale) => familyRequestEmail(locale, firstNameOf(childName), this.page(locale)));
  }

  /** The manager's own copy of a reminder. */
  async send(to: string, locale: EmailLocale, email: { subject: string; html: string }): Promise<void> {
    await this.notifier.sendEmail({ to, locale, ...email });
  }

  page(locale: EmailLocale): string {
    return `${this.env.WEB_PUBLIC_URL}/${locale}/my-family`;
  }

  private async toManagers(where: { holderId: string } | { id: { in: string[] } }, build: (locale: EmailLocale, max: number) => { subject: string; html: string }) {
    try {
      const families = await this.prisma.studentFamily.findMany({ where: { ...where, managerEmail: { not: null } }, select: { managerEmail: true, maxChildren: true, holder: { select: { locale: true } } } });
      const sent = new Set<string>();
      for (const { managerEmail, maxChildren, holder } of families) {
        if (sent.has(managerEmail!)) continue;
        sent.add(managerEmail!);
        const locale = holder.locale === 'hi' ? 'hi' : 'en';
        await this.send(managerEmail!, locale, build(locale, maxChildren));
      }
    } catch (e) {
      this.logger.error(`Family email not sent: ${(e as Error).message}`);
    }
  }
}
