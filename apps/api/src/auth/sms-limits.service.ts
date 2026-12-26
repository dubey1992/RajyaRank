import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { ApiEnv } from '@rajyarank/config/env';
import { isIndianPhone } from '@rajyarank/contracts';
import { ENV } from '../config/config.module';
import { AppError } from '../common/errors/app-error';
import { NotificationService } from '../notifications/notification.service';
import { SMS_DAY_SECONDS, SMS_WARN_AT, smsDayKey } from '../notifications/notifier.service';
import { RedisService } from '../redis/redis.service';

/**
 * Daily limits on text messages (SEC-05). Each one costs money, and fraudsters
 * are paid for messages to numbers they own, so limits per address are not
 * enough: they use thousands of addresses. Days change at midnight UTC.
 */
@Injectable()
export class SmsLimitsService {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly redis: RedisService,
    private readonly notifications: NotificationService,
  ) {}

  /** Counts one code to this number, or refuses it. */
  async take(phone: string): Promise<void> {
    const full = isIndianPhone(phone) ? `+91${phone}` : phone;
    const abroad = !isIndianPhone(phone);
    if (this.blocked().some((start) => full.startsWith(start))) throw this.refused();

    const day = smsDayKey();
    const perNumber = abroad ? this.env.SMS_PER_NUMBER_ABROAD_DAILY : this.env.SMS_PER_NUMBER_DAILY;
    if (!(await this.redis.allow(`${day}:to:${full}`, perNumber, SMS_DAY_SECONDS))) throw this.refused();
    // Numbers abroad have their own smaller budget, so using it up can't stop
    // students in India from signing in.
    if (abroad && !(await this.redis.allow(`${day}:abroad`, this.env.SMS_ABROAD_DAILY_BUDGET, SMS_DAY_SECONDS))) {
      await this.warn('abroad', this.env.SMS_ABROAD_DAILY_BUDGET, true);
      throw this.refused();
    }
    const within = await this.redis.allow(day, this.env.SMS_DAILY_BUDGET, SMS_DAY_SECONDS);
    if (!within || (await this.redis.peek(day)) >= this.env.SMS_DAILY_BUDGET * SMS_WARN_AT) await this.warn('all', this.env.SMS_DAILY_BUDGET, !within);
    if (!within) throw this.refused();
  }

  private blocked(): string[] {
    return this.env.SMS_BLOCKED_PREFIXES.split(',').map((p) => p.replace(/[^\d+]/g, '')).filter((p) => /^\+\d+$/.test(p));
  }

  private refused() {
    return new AppError('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'We can’t text a code to this number right now. Use your email instead, or try again tomorrow.');
  }

  /** Tells Super Admins once a day per budget and stage. Never stops a sign-in. */
  private async warn(which: 'all' | 'abroad', budget: number, reached: boolean): Promise<void> {
    if (!(await this.redis.allow(`${smsDayKey()}:told:${which}:${reached}`, 1, SMS_DAY_SECONDS))) return;
    const [hi, en] = which === 'all' ? ['SMS', 'text messages'] : ['विदेशी नंबरों के SMS', 'text messages to numbers outside India'];
    await this.notifications
      .tellSuperAdmins({
        category: 'SECURITY',
        titleHi: reached ? 'आज की SMS सीमा पूरी हो गई' : 'आज की SMS सीमा का 80% इस्तेमाल हो गया',
        titleEn: reached ? 'Today’s SMS limit is used up' : '80% of today’s SMS limit is used',
        bodyHi: `आज की सीमा: ${budget} ${hi}। ${reached ? 'अब कोई कोड SMS से नहीं जाएगा; ईमेल और Google से साइन इन चलता रहेगा।' : ''} अगर इतने विद्यार्थी साइन इन नहीं कर रहे, तो कोई इसका दुरुपयोग कर रहा हो सकता है। अपने SMS प्रदाता की रिपोर्ट देखें।`,
        bodyEn: `Today’s limit is ${budget} ${en}. ${reached ? 'No more codes go out by SMS until tomorrow; signing in by email or Google still works. ' : ''}If you are not expecting this many sign-ins, someone may be misusing it. Check your SMS provider’s report.`,
      })
      .catch(() => undefined);
  }
}
