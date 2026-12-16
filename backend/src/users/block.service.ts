import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.ts';
import { User, UserRole, UserStatus } from '@prisma/client';
import { ApiException } from '../common/exceptions/api.exception.ts';
import { ResponseCode } from '../enums/response-code.enum.ts';

@Injectable()
export class BlockService {
    constructor(private readonly prisma: PrismaService) {}

    async setBlock(currentUser: User, targetUserId: string, type: string) {
        if (currentUser.id === targetUserId) {
            throw new ApiException(
                ResponseCode.INVALID_PARAMETER_VALUE,
                'Bạn không thể chặn chính mình',
            );
        }

        const targetUser = await this.prisma.user.findUnique({ where: { id: targetUserId } });
        if (!targetUser) {
            throw new ApiException(
                ResponseCode.INVALID_PARAMETER_VALUE,
                'Người dùng không tồn tại',
            );
        }

        if (targetUser.status === UserStatus.LOCKED) {
            throw new ApiException(
                ResponseCode.INVALID_PARAMETER_VALUE,
                'Người dùng này đã bị khóa',
            );
        }

        if (type !== '0' && type !== '1') {
            throw new ApiException(
                ResponseCode.INVALID_PARAMETER_VALUE,
                'Loại hành động không hợp lệ',
            );
        }

        const existingBlock = await this.prisma.block.findUnique({
            where: {
                blockerId_blockedId: {
                    blockerId: currentUser.id,
                    blockedId: targetUserId,
                },
            },
        });

        if (type === '0') {
            if (existingBlock) {
                throw new ApiException(
                    ResponseCode.INVALID_PARAMETER_VALUE,
                    'Bạn đã chặn người này rồi',
                );
            }
            const isTeacherStudentPair =
                (currentUser.role === UserRole.GV && targetUser.role === UserRole.HV) ||
                (currentUser.role === UserRole.HV && targetUser.role === UserRole.GV);

            await this.prisma.$transaction(async (tx) => {
                await tx.block.create({
                    data: {
                        blockerId: currentUser.id,
                        blockedId: targetUserId,
                    },
                });

                if (isTeacherStudentPair) {
                    const teacherId =
                        currentUser.role === UserRole.GV ? currentUser.id : targetUser.id;
                    const studentId =
                        currentUser.role === UserRole.HV ? currentUser.id : targetUser.id;

                    await tx.enrollment.deleteMany({
                        where: { studentId, teacherId },
                    });
                    await tx.enrollmentRequest.deleteMany({
                        where: { studentId, teacherId },
                    });
                }
            });
        } else {
            if (!existingBlock) {
                throw new ApiException(
                    ResponseCode.INVALID_PARAMETER_VALUE,
                    'Bạn chưa từng chặn người này',
                );
            }
            await this.prisma.block.delete({
                where: {
                    blockerId_blockedId: {
                        blockerId: currentUser.id,
                        blockedId: targetUserId,
                    },
                },
            });
        }

        return {};
    }

    async isBlocked(blockerId: string, blockedId: string): Promise<boolean> {
        const block = await this.prisma.block.findUnique({
            where: {
                blockerId_blockedId: {
                    blockerId,
                    blockedId,
                },
            },
        });
        return !!block;
    }

    async getListBlocks(currentUser: User, index?: string, count?: string, userId?: string) {
        let targetUserId = currentUser.id;

        if (userId && userId !== currentUser.id) {
            // Only ADMIN may inspect another user's block list
            if (currentUser.role !== 'ADMIN') {
                throw new ApiException(
                    ResponseCode.NOT_ACCESS,
                    'You do not have permission to view another user’s block list',
                );
            }
            targetUserId = userId;
        }

        const skip = index ? parseInt(index) : 0;
        const take = count ? parseInt(count) : 20;

        const [blocks, total] = await Promise.all([
            this.prisma.block.findMany({
                where: { blockerId: targetUserId },
                include: {
                    blocked: {
                        select: {
                            id: true,
                            username: true,
                            avatar: true,
                        },
                    },
                },
                skip,
                take,
            }),
            this.prisma.block.count({
                where: { blockerId: targetUserId },
            }),
        ]);

        return {
            total: total.toString(),
            users: blocks.map((b) => ({
                id: b.blocked.id,
                name: b.blocked.username || '',
                avatar: b.blocked.avatar || '',
            })),
        };
    }
}
