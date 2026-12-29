import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { checkToken } from './jwt';
import { layQuyenVersion } from './quyen';

type AccessTokenData = {
  userId: number;
  vaiTroId: number | null;
  email?: string | null;
  fullName?: string | null;
  authType?: string | null;
  permissions?: string[];
  // Phiên bản quyền lúc cấp token; lệch với DB nghĩa là quyền đã bị đổi
  qv?: number;
};

type AccessTokenPayload = {
  data: AccessTokenData;
  iat?: number;
  exp?: number;
};

@Injectable()
export class AuthGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    const path = String(request.originalUrl || request.url || '')
      .split('?')[0]
      .replace(/\/+$/, '');

    // Phải khớp CHÍNH XÁC, không dùng includes()
    const publicUrls = ['/api/auth/login', '/api/auth/refresh-token'];

    const isPublicUrl = publicUrls.includes(path);
    if (isPublicUrl) {
      return true;
    }

    const authHeader = request.headers.authorization;

    if (!authHeader) {
      throw new UnauthorizedException({
        message: 'Thiếu token',
        code: 'TOKEN_MISSING',
      });
    }

    const [type, token] = authHeader.trim().split(/\s+/);

    if (type?.toLowerCase() !== 'bearer' || !token) {
      throw new UnauthorizedException({
        message: 'Token không đúng định dạng Bearer',
        code: 'TOKEN_INVALID_FORMAT',
      });
    }

    let decoded: AccessTokenPayload;

    try {
      decoded = checkToken(token) as AccessTokenPayload;

      if (!decoded?.data?.userId) {
        throw new UnauthorizedException({
          message: 'Token không hợp lệ',
          code: 'TOKEN_INVALID',
        });
      }
    } catch (error: any) {
      if (error?.name === 'TokenExpiredError') {
        throw new UnauthorizedException({
          message: 'Token đã hết hạn',
          code: 'TOKEN_EXPIRED',
        });
      }

      if (error instanceof UnauthorizedException) {
        throw error;
      }

      throw new UnauthorizedException({
        message: 'Token không hợp lệ',
        code: 'TOKEN_INVALID',
      });
    }

    // Quyền của người này đã bị đổi sau khi cấp token → bắt đăng nhập lại
    const version = await layQuyenVersion(decoded.data.userId);

    if ((decoded.data.qv ?? 0) !== version) {
      throw new UnauthorizedException({
        message: 'Quyền của bạn đã thay đổi, vui lòng đăng nhập lại',
        code: 'QUYEN_THAY_DOI',
      });
    }

    // Quan trọng: lấy data bên trong token
    request.user = decoded.data;

    return true;
  }
}
