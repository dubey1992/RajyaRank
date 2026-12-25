import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { addOfficialSiteSchema, updateOfficialSiteSchema, type AddOfficialSite, type UpdateOfficialSite } from '@rajyarank/contracts';
import { RequirePermission } from '../authz/decorators';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { OfficialSitesService } from './official-sites.service';

@Controller('admin/official-sites')
export class OfficialSitesController {
  constructor(private readonly sites: OfficialSitesService) {}

  @Get()
  @RequirePermission('org.manage', { roles: ['SUPER_ADMIN'] })
  list() {
    return this.sites.list();
  }

  @Post()
  @RequirePermission('org.manage', { assurance: 'AAL2', roles: ['SUPER_ADMIN'] })
  add(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(addOfficialSiteSchema)) body: AddOfficialSite) {
    return this.sites.add(principal, body);
  }

  @Patch(':id')
  @RequirePermission('org.manage', { assurance: 'AAL2', roles: ['SUPER_ADMIN'] })
  setActive(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(updateOfficialSiteSchema)) body: UpdateOfficialSite) {
    return this.sites.setActive(principal, id, body.active);
  }

  @Delete(':id')
  @RequirePermission('org.manage', { assurance: 'AAL2', roles: ['SUPER_ADMIN'] })
  remove(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.sites.remove(principal, id);
  }
}
