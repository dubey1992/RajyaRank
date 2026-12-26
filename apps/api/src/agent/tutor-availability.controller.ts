import { Controller, Get, Header } from '@nestjs/common';
import type { TutorAvailabilityView } from '@rajyarank/contracts';
import { Public } from '../common/decorators/public.decorator';
import { PublicPage } from '../common/decorators/public-page.decorator';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { AgentService } from './agent.service';

/** The website's Live / Starting soon badge. Both halves are needed: the
 *  switch is on by default, even where no AI key has been set. */
@Controller()
export class TutorAvailabilityController {
  constructor(
    private readonly agent: AgentService,
    private readonly features: FeatureFlagsService,
  ) {}

  @Public()
  @PublicPage()
  @Get('tutor-availability')
  @Header('Cache-Control', 'public, max-age=60')
  async availability(): Promise<TutorAvailabilityView> {
    return { live: this.agent.isEnabled() && (await this.features.isOn('student_tutor')) };
  }
}
