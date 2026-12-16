import { Test, TestingModule } from '@nestjs/testing';
import { BlockService } from '../../src/users/block.service.ts';
import { PrismaService } from '../../src/prisma/prisma.service.ts';
import { User, Block } from '@prisma/client';
import { ApiException } from '../../src/common/exceptions/api.exception.ts';
import { ResponseCode } from '../../src/enums/response-code.enum.ts';

describe('BlockService - getListBlocks', () => {
    let service: BlockService;
    let prisma: PrismaService;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                BlockService,
                {
                    provide: PrismaService,
                    useValue: {
                        block: {
                            findMany: jest.fn(),
                            count: jest.fn(),
                        },
                        user: {
                            findUnique: jest.fn(),
                        },
                    },
                },
            ],
        }).compile();

        service = module.get<BlockService>(BlockService);
        prisma = module.get<PrismaService>(PrismaService);
    });

    const mockUser = { id: 'user1', role: 'HV', username: 'user1' };
    const mockAdmin = { id: 'admin1', role: 'ADMIN', username: 'admin1' };

    it('should return list of blocks for current user', async () => {
        const mockBlocks = [
            {
                blocked: { id: 'target1', username: 'Target One', avatar: 'avatar1.jpg' },
            },
        ];
        jest.spyOn(prisma.block, 'findMany').mockResolvedValue(mockBlocks as unknown as Block[]);
        jest.spyOn(prisma.block, 'count').mockResolvedValue(1);

        const result = await service.getListBlocks(mockUser as unknown as User);

        expect(result.total).toBe('1');
        expect(result.users).toHaveLength(1);
        expect(result.users[0].name).toBe('Target One');
    });

    it('should allow admin to see other user blocks', async () => {
        jest.spyOn(prisma.block, 'findMany').mockResolvedValue([]);
        jest.spyOn(prisma.block, 'count').mockResolvedValue(0);
        const findManySpy = jest.spyOn(prisma.block, 'findMany');

        await service.getListBlocks(mockAdmin as unknown as User, '0', '20', 'user2');

        expect(findManySpy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { blockerId: 'user2' },
            }),
        );
    });

    it('should throw error if non-admin tries to see other user blocks', async () => {
        const call = () => service.getListBlocks(mockUser as unknown as User, '0', '20', 'user2');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.NOT_ACCESS);
        }
    });

    it('should handle pagination correctly', async () => {
        const findManySpy = jest.spyOn(prisma.block, 'findMany').mockResolvedValue([]);
        jest.spyOn(prisma.block, 'count').mockResolvedValue(0);

        await service.getListBlocks(mockUser as unknown as User, '10', '5');

        expect(findManySpy).toHaveBeenCalledWith(
            expect.objectContaining({
                skip: 10,
                take: 5,
            }),
        );
    });
});

describe('BlockService - setBlock', () => {
    let service: BlockService;
    let prisma: PrismaService;
    let mockTx: {
        block: { create: jest.Mock };
        enrollment: { deleteMany: jest.Mock };
        enrollmentRequest: { deleteMany: jest.Mock };
    };

    beforeEach(async () => {
        const blockCreate = jest.fn();
        const enrollmentDeleteMany = jest.fn().mockResolvedValue({ count: 0 });
        const enrollmentRequestDeleteMany = jest.fn().mockResolvedValue({ count: 0 });
        mockTx = {
            block: { create: blockCreate },
            enrollment: { deleteMany: enrollmentDeleteMany },
            enrollmentRequest: { deleteMany: enrollmentRequestDeleteMany },
        };

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                BlockService,
                {
                    provide: PrismaService,
                    useValue: {
                        $transaction: jest.fn((cb: (tx: typeof mockTx) => Promise<unknown>) =>
                            cb(mockTx),
                        ),
                        block: {
                            findUnique: jest.fn(),
                            create: blockCreate,
                            delete: jest.fn(),
                        },
                        enrollment: {
                            deleteMany: enrollmentDeleteMany,
                        },
                        enrollmentRequest: {
                            deleteMany: enrollmentRequestDeleteMany,
                        },
                        user: {
                            findUnique: jest.fn(),
                        },
                    },
                },
            ],
        }).compile();

        service = module.get<BlockService>(BlockService);
        prisma = module.get<PrismaService>(PrismaService);
    });

    const mockUser = { id: 'user1', status: 'ACTIVE' };
    const targetUser = { id: 'user2', status: 'ACTIVE' };

    it('should block a user successfully', async () => {
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(targetUser as unknown as User);
        jest.spyOn(prisma.block, 'findUnique').mockResolvedValue(null);
        const createSpy = jest
            .spyOn(prisma.block, 'create')
            .mockResolvedValue({} as unknown as Block);

        await service.setBlock(mockUser as unknown as User, 'user2', '0');

        expect(createSpy).toHaveBeenCalled();
    });

    it('should unblock a user successfully', async () => {
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(targetUser as unknown as User);
        jest.spyOn(prisma.block, 'findUnique').mockResolvedValue({
            blockerId: 'user1',
            blockedId: 'user2',
        } as unknown as Block);
        const deleteSpy = jest
            .spyOn(prisma.block, 'delete')
            .mockResolvedValue({} as unknown as Block);

        await service.setBlock(mockUser as unknown as User, 'user2', '1');

        expect(deleteSpy).toHaveBeenCalled();
    });

    it('should throw error when blocking self (TC 5)', async () => {
        const call = () => service.setBlock(mockUser as unknown as User, 'user1', '0');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
            expect((e as ApiException).message).toBe('Bạn không thể chặn chính mình');
        }
    });

    it('should throw error when user not found (TC 6)', async () => {
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(null);
        const call = () => service.setBlock(mockUser as unknown as User, 'unknown', '0');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
            expect((e as ApiException).message).toBe('Người dùng không tồn tại');
        }
    });

    it('should throw error when target user is locked (TC 7)', async () => {
        const lockedUser = { id: 'user2', status: 'LOCKED' };
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(lockedUser as unknown as User);
        const call = () => service.setBlock(mockUser as unknown as User, 'user2', '0');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
            expect((e as ApiException).message).toBe('Người dùng này đã bị khóa');
        }
    });

    it('should throw error for invalid type (TC 8)', async () => {
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(targetUser as unknown as User);
        const call = () => service.setBlock(mockUser as unknown as User, 'user2', '3');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
            expect((e as ApiException).message).toBe('Loại hành động không hợp lệ');
        }
    });

    it('should throw error if blocking already blocked user (TC 9)', async () => {
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(targetUser as unknown as User);
        jest.spyOn(prisma.block, 'findUnique').mockResolvedValue({} as unknown as Block);
        const call = () => service.setBlock(mockUser as unknown as User, 'user2', '0');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
            expect((e as ApiException).message).toBe('Bạn đã chặn người này rồi');
        }
    });

    it('should throw error if unblocking user never blocked (TC 9)', async () => {
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(targetUser as unknown as User);
        jest.spyOn(prisma.block, 'findUnique').mockResolvedValue(null);
        const call = () => service.setBlock(mockUser as unknown as User, 'user2', '1');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
            expect((e as ApiException).message).toBe('Bạn chưa từng chặn người này');
        }
    });

    it('removes active enrollment and pending requests atomically when teacher blocks enrolled student', async () => {
        const teacher = { id: 'teacher-1', role: 'GV', status: 'ACTIVE' } as unknown as User;
        const student = { id: 'student-1', role: 'HV', status: 'ACTIVE' } as unknown as User;
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(student);
        jest.spyOn(prisma.block, 'findUnique').mockResolvedValue(null);
        mockTx.block.create.mockResolvedValue({} as unknown as Block);

        await service.setBlock(teacher, 'student-1', '0');

        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
        expect(mockTx.block.create).toHaveBeenCalledWith({
            data: { blockerId: 'teacher-1', blockedId: 'student-1' },
        });
        expect(mockTx.enrollment.deleteMany).toHaveBeenCalledWith({
            where: { studentId: 'student-1', teacherId: 'teacher-1' },
        });
        expect(mockTx.enrollmentRequest.deleteMany).toHaveBeenCalledWith({
            where: { studentId: 'student-1', teacherId: 'teacher-1' },
        });
    });

    it('removes active enrollment and pending requests atomically when student blocks teacher', async () => {
        const student = { id: 'student-1', role: 'HV', status: 'ACTIVE' } as unknown as User;
        const teacher = { id: 'teacher-1', role: 'GV', status: 'ACTIVE' } as unknown as User;
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(teacher);
        jest.spyOn(prisma.block, 'findUnique').mockResolvedValue(null);
        mockTx.block.create.mockResolvedValue({} as unknown as Block);

        await service.setBlock(student, 'teacher-1', '0');

        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
        expect(mockTx.block.create).toHaveBeenCalledWith({
            data: { blockerId: 'student-1', blockedId: 'teacher-1' },
        });
        expect(mockTx.enrollment.deleteMany).toHaveBeenCalledWith({
            where: { studentId: 'student-1', teacherId: 'teacher-1' },
        });
        expect(mockTx.enrollmentRequest.deleteMany).toHaveBeenCalledWith({
            where: { studentId: 'student-1', teacherId: 'teacher-1' },
        });
    });

    it('scopes enrollment removal strictly to the blocked pair (unrelated enrollments remain untouched)', async () => {
        const teacher = { id: 'teacher-1', role: 'GV', status: 'ACTIVE' } as unknown as User;
        const student = { id: 'student-1', role: 'HV', status: 'ACTIVE' } as unknown as User;
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(student);
        jest.spyOn(prisma.block, 'findUnique').mockResolvedValue(null);

        await service.setBlock(teacher, 'student-1', '0');

        expect(mockTx.enrollment.deleteMany).toHaveBeenCalledTimes(1);
        expect(mockTx.enrollment.deleteMany).toHaveBeenCalledWith({
            where: { studentId: 'student-1', teacherId: 'teacher-1' },
        });
        expect(mockTx.enrollmentRequest.deleteMany).toHaveBeenCalledTimes(1);
        expect(mockTx.enrollmentRequest.deleteMany).toHaveBeenCalledWith({
            where: { studentId: 'student-1', teacherId: 'teacher-1' },
        });
    });

    it('does not touch enrollments for same-role block pairs (HV-HV)', async () => {
        const studentA = { id: 'student-a', role: 'HV', status: 'ACTIVE' } as unknown as User;
        const studentB = { id: 'student-b', role: 'HV', status: 'ACTIVE' } as unknown as User;
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(studentB);
        jest.spyOn(prisma.block, 'findUnique').mockResolvedValue(null);

        await service.setBlock(studentA, 'student-b', '0');

        expect(mockTx.block.create).toHaveBeenCalled();
        expect(mockTx.enrollment.deleteMany).not.toHaveBeenCalled();
        expect(mockTx.enrollmentRequest.deleteMany).not.toHaveBeenCalled();
    });

    it('does not restore enrollment or pending requests when unblocking', async () => {
        const teacher = { id: 'teacher-1', role: 'GV', status: 'ACTIVE' } as unknown as User;
        const student = { id: 'student-1', role: 'HV', status: 'ACTIVE' } as unknown as User;
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(student);
        jest.spyOn(prisma.block, 'findUnique').mockResolvedValue({
            blockerId: 'teacher-1',
            blockedId: 'student-1',
        } as unknown as Block);
        const deleteSpy = jest.spyOn(prisma.block, 'delete').mockResolvedValue({} as unknown as Block);

        await service.setBlock(teacher, 'student-1', '1');

        expect(deleteSpy).toHaveBeenCalled();
        expect(prisma.$transaction).not.toHaveBeenCalled();
        expect(mockTx.enrollment.deleteMany).not.toHaveBeenCalled();
        expect(mockTx.enrollmentRequest.deleteMany).not.toHaveBeenCalled();
    });

    it('propagates transaction failure without committing partial updates', async () => {
        const teacher = { id: 'teacher-1', role: 'GV', status: 'ACTIVE' } as unknown as User;
        const student = { id: 'student-1', role: 'HV', status: 'ACTIVE' } as unknown as User;
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(student);
        jest.spyOn(prisma.block, 'findUnique').mockResolvedValue(null);
        mockTx.enrollment.deleteMany.mockRejectedValue(new Error('TX failure'));

        await expect(service.setBlock(teacher, 'student-1', '0')).rejects.toThrow('TX failure');
        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });
});
