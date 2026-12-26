import { Controller, Get, Logger } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

@Controller()
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** For the load balancer: must answer even when Redis is down. */
  @Public()
  @SkipThrottle()
  @Get('healthz')
  liveness() {
    return { status: 'ok' };
  }

  /** Public, so it says only whether all is well. Which part is down goes to the log. */
  @Public()
  @Get('readyz')
  async readiness() {
    const [db, redis] = await Promise.allSettled([
      this.prisma.$queryRaw`SELECT 1`,
      this.redis.client.ping(),
    ]);
    const down = [db.status === 'rejected' && 'database', redis.status === 'rejected' && 'redis'].filter(Boolean);
    if (down.length) this.logger.error(`Not ready: ${down.join(' and ')} down`);
    return { status: down.length ? 'degraded' : 'ok' };
  }
}
