import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import { IS_PUBLIC_KEY } from '../common/decorators/public.decorator';
import { ALLOW_SUSPENDED_ORG_KEY } from '../common/decorators/allow-suspended-org.decorator';
import { ALLOW_WAITING_APPROVAL_KEY } from '../common/decorators/allow-waiting-approval.decorator';
import { TokenService, type AccessClaims } from './token.service';
import { AuthorizationService } from '../authz/authorization.service';
import { ENV } from '../config/config.module';
import { accessTokenFrom } from './access-token';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';

/**
 * Global authentication guard. Verifies the access token (cookie or bearer),
 * resolves the Principal via the central authorization service, and attaches
 * it to the request. @Public routes skip authentication.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly authz: AuthorizationService,
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly features: FeatureFlagsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<
      Request & { principal?: Principal; auth?: AccessClaims; cookies?: Record<string, string> }
    >();

    const token = accessTokenFrom(req, this.env);
    if (!token) throw new UnauthorizedException();

    let claims: AccessClaims;
    try {
      claims = this.tokens.verifyAccess(token);
    } catch {
      throw new UnauthorizedException();
    }

    let principal = await this.authz.resolvePrincipal(claims.sub, claims.assurance);
    if (!principal || principal.status !== 'ACTIVE') throw new UnauthorizedException();

    // A new student the owner hasn't approved. Off, the switch lets the waiting
    // ones in; a rejected one stays out either way.
    if (principal.signUpApproval && !this.reflector.getAllAndOverride<boolean>(ALLOW_WAITING_APPROVAL_KEY, [ctx.getHandler(), ctx.getClass()])) {
      if (principal.signUpApproval === 'REJECTED') throw AppError.notApproved();
      if (await this.features.isOn('student_sign_up_approval')) throw AppError.waitingApproval();
    }

    // A suspended institution detaches every one of its members — staff AND
    // students alike, not just permission-gated staff actions — from the
    // platform until it's reactivated. Checked here (not only in the policy
    // engine) so it's enforced on every request, including routes with no
    // @RequirePermission at all (most student routes). @AllowSuspendedOrg
    // carves out the handful of routes a detached member still needs: see
    // why they're locked out (auth/me), sign out, and contact support.
    const allowSuspendedOrg = this.reflector.getAllAndOverride<boolean>(ALLOW_SUSPENDED_ORG_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (principal.orgId && principal.orgActive === false) {
      // With the switch on, a student carries on as if they had no institute
      // (OL-01). Staff are always kept out.
      if (principal.kind === 'STUDENT' && (await this.features.isOn('suspended_student_access'))) {
        principal = { ...principal, orgId: undefined, orgActive: undefined, orgSubscriptionActive: undefined, suspendedOrgId: principal.orgId };
      } else if (!allowSuspendedOrg) {
        throw AppError.institutionSuspended();
      }
    }

    req.auth = claims;
    req.principal = principal;
    return true;
  }
}
