import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.ts';
import { CreateUserDto, UpdateUserDto } from './users.dto.ts';
import { User, UserRole, UserStatus } from '@prisma/client';
import { IUserQuery, IUserCommand } from './users.interfaces.ts';
import { ApiException } from '../common/exceptions/api.exception.ts';
import { ResponseCode } from '../enums/response-code.enum.ts';
import { SearchService } from '../search/search.service.ts';
import { EventsGateway } from '../events/events.gateway.ts';
import { hashPassword, isHashedPassword } from '../common/utils/password.util.ts';
import { SYSTEM_BOT_USER_ID } from '../common/constants/system-bot.constant.ts';

const SAFE_USER_SELECT = {
    id: true,
    phonenumber: true,
    username: true,
    avatar: true,
    coverImage: true,
    description: true,
    role: true,
    height: true,
    status: true,
    online: true,
    createdAt: true,
    updatedAt: true,
} as const;

function sanitizeUser<T extends Partial<User>>(user: T): T {
    if (!user || typeof user !== 'object') {
        return user;
    }
    const clone = { ...user } as Record<string, unknown>;
    delete clone.password;
    delete clone.token;
    return clone as T;
}

@Injectable()
export class UsersService implements IUserQuery, IUserCommand {
    constructor(
        private readonly prisma: PrismaService,
        private readonly searchService: SearchService,
        @Optional() private readonly eventsGateway?: EventsGateway,
    ) {}

    async create(createUserDto: CreateUserDto): Promise<User> {
        const existingUser = await this.prisma.user.findUnique({
            where: { phonenumber: createUserDto.phonenumber },
        });

        if (existingUser) {
            throw new ApiException(ResponseCode.USER_EXISTED, 'Số điện thoại đã được đăng ký');
        }

        const passwordToStore = isHashedPassword(createUserDto.password)
            ? createUserDto.password
            : hashPassword(createUserDto.password);

        const newUser = await this.prisma.user.create({
            data: {
                phonenumber: createUserDto.phonenumber,
                password: passwordToStore,
                role: createUserDto.role,
                username: createUserDto.username,
                avatar: createUserDto.avatar,
                coverImage: createUserDto.coverImage,
                description: createUserDto.description,
            },
        });

        await this.searchService.indexUser(newUser);
        return sanitizeUser(newUser);
    }

    async findAll(): Promise<User[]> {
        const users = await this.prisma.user.findMany({
            where: { id: { not: SYSTEM_BOT_USER_ID } },
            select: SAFE_USER_SELECT,
        });
        return (users as unknown as User[]).map((u) => sanitizeUser(u));
    }

    async findByPhonenumber(phonenumber: string): Promise<User | null> {
        return this.prisma.user.findUnique({
            where: { phonenumber },
        });
    }

    async findByToken(token: string): Promise<User | null> {
        return this.prisma.user.findFirst({
            where: { token },
        });
    }

    async findOne(id: string): Promise<User> {
        const user = await this.prisma.user.findUnique({
            where: { id },
            select: SAFE_USER_SELECT,
        });

        if (!user) {
            throw new ApiException(ResponseCode.NO_DATA, `Không tìm thấy người dùng với id: ${id}`);
        }

        return sanitizeUser(user as unknown as User);
    }

    private async assertNotLastActiveAdmin(target: Pick<User, 'role' | 'status'>): Promise<void> {
        if (target.role !== UserRole.ADMIN || target.status !== UserStatus.ACTIVE) {
            return;
        }
        if (typeof this.prisma.user.count !== 'function') {
            return;
        }
        const activeAdmins = await this.prisma.user.count({
            where: { role: UserRole.ADMIN, status: UserStatus.ACTIVE },
        });
        if (activeAdmins <= 1) {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                'Cannot remove, lock, or demote the last remaining active administrator',
                HttpStatus.FORBIDDEN,
            );
        }
    }

    async update(id: string, updateUserDto: UpdateUserDto, actor?: User): Promise<User> {
        const user = await this.findOne(id);

        const isDemoting =
            updateUserDto.role !== undefined &&
            user.role === UserRole.ADMIN &&
            updateUserDto.role !== UserRole.ADMIN;
        const isLocking =
            updateUserDto.status !== undefined &&
            user.status === UserStatus.ACTIVE &&
            updateUserDto.status !== UserStatus.ACTIVE;

        if (actor && actor.id === id && (isDemoting || isLocking)) {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                'Administrators cannot demote or lock their own account',
                HttpStatus.FORBIDDEN,
            );
        }

        if (isDemoting || isLocking) {
            await this.assertNotLastActiveAdmin(user);
        }

        if (updateUserDto.phonenumber && updateUserDto.phonenumber !== user.phonenumber) {
            const existingUser = await this.prisma.user.findUnique({
                where: { phonenumber: updateUserDto.phonenumber },
            });

            if (existingUser) {
                throw new ApiException(ResponseCode.USER_EXISTED, 'Số điện thoại đã được đăng ký');
            }
        }

        const hashedPassword =
            updateUserDto.password !== undefined
                ? isHashedPassword(updateUserDto.password)
                    ? updateUserDto.password
                    : hashPassword(updateUserDto.password)
                : undefined;

        const updatedUser = await this.prisma.user.update({
            where: { id },
            data: {
                phonenumber: updateUserDto.phonenumber,
                password: hashedPassword,
                role: updateUserDto.role,
                username: updateUserDto.username,
                avatar: updateUserDto.avatar,
                coverImage: updateUserDto.coverImage,
                description: updateUserDto.description,
                status: updateUserDto.status,
                online: updateUserDto.online,
            },
        });

        await this.searchService.updateUser(updatedUser);
        return sanitizeUser(updatedUser);
    }

    async remove(id: string, actor?: User): Promise<void> {
        const user = await this.findOne(id);

        if (actor && actor.id === id) {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                'Administrators cannot delete their own account',
                HttpStatus.FORBIDDEN,
            );
        }

        await this.assertNotLastActiveAdmin(user);

        await this.prisma.user.delete({
            where: { id },
        });
        await this.searchService.removeUser(id);
    }

    async updateToken(userId: string, token: string | null, online?: boolean): Promise<void> {
        await this.prisma.user.update({
            where: { id: userId },
            data: {
                token,
                ...(online !== undefined ? { online } : {}),
            },
        });
    }

    async createMultiDeviceLoginNotification(userId: string): Promise<void> {
        if (!this.prisma.notification?.create) {
            return;
        }
        try {
            const notification = await this.prisma.notification.create({
                data: {
                    userId,
                    actorId: userId,
                    type: 'login_alert',
                    objectId: userId,
                    title: 'Account signed in from another device',
                    avatar: 'default_avatar.jpg',
                    groupType: 0,
                    isRead: false,
                },
            });
            this.eventsGateway?.sendPushNotification(userId, {
                type: notification.type,
                object_id: notification.objectId,
                title: notification.title,
                notificationId: notification.id,
                created: notification.createdAt?.toISOString?.() ?? new Date().toISOString(),
                avatar: notification.avatar ?? 'default_avatar.jpg',
                group: String(notification.groupType ?? 0),
                read: '0',
            });
        } catch {
            // Non-blocking security notification
        }
    }
}
