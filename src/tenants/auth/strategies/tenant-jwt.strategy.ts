import { ForbiddenException, Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy, StrategyOptions } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { User } from '../../users/entities';
import { INACTIVE_ACCOUNT_MESSAGE } from '../auth.service';

@Injectable()
export class TenantJwtStrategy extends PassportStrategy(Strategy, 'tenant-jwt') {
  constructor(private readonly configService: ConfigService) {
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
        const user = await tenantConnection.getRepository(User).findOne({
          where: { id: Number(payload.sub) },
          select: ['id', 'isActive'],
        });

        if (user && user.isActive === false) {
          throw new ForbiddenException(INACTIVE_ACCOUNT_MESSAGE);
        }
      }
    }

    // Attach to req.user
    return payload;
  }
}
