import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class TenantAuthGuard extends AuthGuard('tenant-jwt') {
  handleRequest(err, user, info, context: ExecutionContext) {
    // Strategy errors (e.g. deactivated user -> 403) must reach the client instead of
    // silently turning into an anonymous request. Missing/invalid tokens still yield
    // user = null as before.
    if (err) {
      throw err;
    }
    if (!user) {
      return null;
    }
    return user;
  }
}