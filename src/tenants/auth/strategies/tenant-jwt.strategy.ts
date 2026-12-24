import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy, StrategyOptions } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { INACTIVE_ACCOUNT_MESSAGE, TenantAuthService } from '../auth.service';

@Injectable()
export class TenantJwtStrategy extends PassportStrategy(Strategy, 'tenant-jwt') {
  private readonly logger = new Logger(TenantJwtStrategy.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly authService: TenantAuthService,
  ) {
    const options: StrategyOptions = {
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: configService.get('JWT_SECRET') || 'tenant_default_secret',
      ignoreExpiration: false,
      passReqToCallback: true,
    };

    super(options);
  }

  async validate(req: any, payload: any) {
    // Deactivated tenant users lose access on their next authenticated request,
    // even while their access token is still within its lifetime.
    if (payload?.userType === 'tenant' && payload?.sub) {
      const tenantConnection: DataSource | undefined = req?.tenantConnection;
      if (tenantConnection) {
        const userId = Number(payload.sub);
        if (!Number.isFinite(userId)) {
          // Not a tenant user id: no permissions rather than the ones baked into the token.
          return { ...payload, permissions: [] };
        }

        let live: { isActive: boolean; permissions: string[] } | null;
        try {
          live = await this.authService.resolveLiveUserPermissions(tenantConnection, userId);
        } catch (error) {
          // Fail closed: never fall back to the (possibly wider or stale) token permissions.
          this.logger.error(
            `Failed to resolve live permissions for tenant user ${userId}: ${(error as Error).message}`,
          );
          return { ...payload, permissions: [] };
        }

        if (live && live.isActive === false) {
          throw new ForbiddenException(INACTIVE_ACCOUNT_MESSAGE);
        }

        // Replace the permissions baked into the token with the current effective permissions,
        // so every guard (which reads req.user.permissions) sees job position / role edits
        // on the next request. A deleted user gets no permissions.
        return { ...payload, permissions: live ? live.permissions : [] };
      }
    }

    // Attach to req.user
    return payload;
  }
}
