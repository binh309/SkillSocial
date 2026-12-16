import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { User, UserRole, UserStatus } from '@prisma/client';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service.ts';
import { ResponseCode } from '../../enums/response-code.enum.ts';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.ts';
import { ROLES_KEY } from '../decorators/roles.decorator.ts';

interface AuthenticatedRequest extends Request {
    body: { token?: unknown };
    user?: User;
}

@Injectable()
export class AuthRbacGuard implements CanActivate {
    constructor(
        private readonly reflector: Reflector,
        private readonly prisma: PrismaService,
    ) {}

    private extractToken(request: AuthenticatedRequest): string | null {
        const headerToken = request.headers['x-user-token'];
        if (typeof headerToken === 'string' && headerToken.trim().length > 0) {
            return headerToken.trim();
        }
        if (Array.isArray(headerToken) && headerToken[0]?.trim()) {
            return headerToken[0].trim();
        }

        const authHeader = request.headers.authorization;
        if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
            const bearer = authHeader.slice(7).trim();
            if (bearer.length > 0) {
                return bearer;
            }
        }

        const bodyToken = request.body?.token;
        if (typeof bodyToken === 'string' && bodyToken.trim().length > 0) {
            return bodyToken.trim();
        }

        const queryToken = request.query?.token;
        if (typeof queryToken === 'string' && queryToken.trim().length > 0) {
            return queryToken.trim();
        }

        return null;
    }

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (isPublic) {
            return true;
        }

        // Default-deny: any non-@Public route without explicit @Roles metadata is forbidden.
        const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (!requiredRoles || requiredRoles.length === 0) {
            throw new ForbiddenException({
                code: ResponseCode.NOT_ACCESS,
                message: 'Access denied: route lacks explicit RBAC policy',
            });
        }

        const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
        const token = this.extractToken(request);

        if (!token) {
            throw new UnauthorizedException({
                code: ResponseCode.TOKEN_INVALID,
                message: 'Token is invalid',
            });
        }

        // Always load fresh role and status directly from PostgreSQL on every request.
        const user = await this.prisma.user.findFirst({
            where: { token },
        });

        if (!user) {
            throw new UnauthorizedException({
                code: ResponseCode.TOKEN_INVALID,
                message: 'Token is invalid',
            });
        }

        if (user.status !== UserStatus.ACTIVE) {
            throw new UnauthorizedException({
                code: ResponseCode.ACCOUNT_LOCKED,
                message: 'Account is locked',
            });
        }

        request.user = user;

        if (!requiredRoles.includes(user.role)) {
            throw new ForbiddenException({
                code: ResponseCode.NOT_ACCESS,
                message: 'Not access',
            });
        }

        return true;
    }
}
