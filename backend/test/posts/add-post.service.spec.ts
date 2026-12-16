import { EventsGateway } from '../../src/events/events.gateway.ts';
import { SearchService } from '../../src/search/search.service.ts';
import { Test, TestingModule } from '@nestjs/testing';
import { PostsService } from '../../src/posts/posts.service.ts';
import { PrismaService } from '../../src/prisma/prisma.service.ts';
import { ResponseCode } from '../../src/enums/response-code.enum.ts';
import { UserRole, UserStatus } from '@prisma/client';
import { ApiException } from '../../src/common/exceptions/api.exception.ts';
import { MediaService } from '../../src/posts/media.service';
import { AiJobsService } from '../../src/ai-jobs/ai-jobs.service.ts';

describe('PostsService - addPost', () => {
    let service: PostsService;

    const mockTeacher = {
        id: 'teacher-id',
        role: UserRole.GV,
        status: UserStatus.ACTIVE,
        token: 'teacher-token',
    };

    const mockStudent = {
        id: 'student-id',
        role: UserRole.HV,
        status: UserStatus.ACTIVE,
        token: 'student-token',
    };

    const mockExercisePost = {
        id: 'exercise-id',
        ownerId: 'teacher-id',
        owner: {
            id: 'teacher-id',
            role: UserRole.GV,
        },
    };

    const mockCreatedPost = {
        id: 'new-post-id',
    };

    const mockPrisma = {
        user: {
            findFirst: jest.fn(),
            findUnique: jest.fn(),
        },
        post: {
            findUnique: jest.fn(),
            create: jest.fn(),
            count: jest.fn(),
        },
        enrollment: {
            findUnique: jest.fn(),
        },
        block: {
            findFirst: jest.fn(),
        },
        pushSetting: {
            findUnique: jest.fn(),
            upsert: jest.fn(),
        },
        notification: {
            create: jest.fn(),
        },
    };

    const mockEventsGateway = {
        emitNotification: jest.fn(),
        sendPushNotification: jest.fn(),
    };

    const mockMediaService = {
        validateVideoFile: jest.fn().mockResolvedValue({
            durationSec: 12,
            format: 'mov,mp4,m4a,3gp,3g2,mj2',
            sizeBytes: 1024,
        }),
        uploadFile: jest.fn().mockResolvedValue('http://download-url.com/video'),
        generateAndUploadThumbnail: jest
            .fn()
            .mockResolvedValue('http://download-url.com/thumbnail'),
    };

    const mockAiJobsService = {
        processReference: jest.fn().mockResolvedValue(undefined),
        processGrading: jest.fn().mockResolvedValue(undefined),
    };

    const mockFile = {
        buffer: Buffer.from('test'),
        originalname: 'test.mp4',
        mimetype: 'video/mp4',
    } as Express.Multer.File;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                PostsService,
                { provide: EventsGateway, useValue: mockEventsGateway },
                {
                    provide: SearchService,
                    useValue: {
                        indexPost: jest.fn(),
                        removePost: jest.fn(),
                        searchPosts: jest.fn(),
                    },
                },
                {
                    provide: PrismaService,
                    useValue: mockPrisma,
                },
                {
                    provide: MediaService,
                    useValue: mockMediaService,
                },
                {
                    provide: AiJobsService,
                    useValue: mockAiJobsService,
                },
            ],
        }).compile();

        service = module.get<PostsService>(PostsService);
        jest.clearAllMocks();
        mockPrisma.enrollment.findUnique.mockResolvedValue({
            id: 'enroll-1',
            studentId: 'student-id',
            teacherId: 'teacher-id',
        });
        mockPrisma.block.findFirst.mockResolvedValue(null);
        mockPrisma.pushSetting.findUnique.mockResolvedValue({
            userId: 'teacher-id',
            notificationOn: 1,
            video: 1,
        });
        mockPrisma.notification.create.mockResolvedValue({
            id: 'notif-sub-1',
            userId: 'teacher-id',
            actorId: 'student-id',
            type: 'new_post',
            objectId: 'new-post-id',
            title: 'Student submitted a practice video',
            avatar: 'default_avatar.jpg',
            groupType: 1,
            createdAt: new Date('2026-12-16T12:00:00.000Z'),
        });
    });

    it('[TC1] Giáo viên đăng bài thành công', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);
        mockPrisma.post.create.mockResolvedValue(mockCreatedPost);

        const result = await service.addPost(
            'teacher-token',
            mockFile,
            mockFile,
            'test content',
            'slave-1',
        );

        expect(result.id).toBe('new-post-id');
        expect(mockPrisma.post.create).toHaveBeenCalled();
    });

    it('[HV-TC1] Học viên nộp bài tập thành công', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(mockStudent);
        mockPrisma.post.findUnique.mockResolvedValue(mockExercisePost);
        mockPrisma.post.create.mockResolvedValue(mockCreatedPost);

        const result = await service.addPost(
            'student-token',
            mockFile,
            mockFile,
            'student submission',
            'slave-1',
            'teacher-id', // course_id
            'exercise-id', // exercise_id
        );

        expect(result.id).toBe('new-post-id');
    });

    it('[HV-TC2] Học viên thiếu exercise_id/course_id trả về MISSING_PARAMETER', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(mockStudent);

        const call = () =>
            service.addPost(
                'student-token',
                mockFile,
                mockFile,
                'content',
                'slave-1',
                undefined,
                undefined,
            );

        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.MISSING_PARAMETER);
        }
    });

    it('[TC2] Token không hợp lệ trả về TOKEN_INVALID', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(null);

        const call = () =>
            service.addPost('invalid-token', mockFile, mockFile, 'content', 'slave-1');

        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.TOKEN_INVALID);
        }
    });

    it('[TC4] Tài khoản bị khóa trả về ACCOUNT_LOCKED', async () => {
        mockPrisma.user.findFirst.mockResolvedValue({ ...mockTeacher, status: UserStatus.LOCKED });

        const call = () =>
            service.addPost('teacher-token', mockFile, mockFile, 'content', 'slave-1');

        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.ACCOUNT_LOCKED);
        }
    });

    it('[HV-TC3] Nộp bài vào bài tập không tồn tại trả về POST_NOT_FOUND', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(mockStudent);
        mockPrisma.post.findUnique.mockResolvedValue(null);

        const call = () =>
            service.addPost(
                'student-token',
                mockFile,
                mockFile,
                'content',
                'slave-1',
                'teacher-id',
                'non-existent-id',
            );

        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.POST_NOT_FOUND);
        }
    });

    it('[HV-TC4] Nộp bài vào bài của học viên khác trả về INVALID_PARAMETER_VALUE', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(mockStudent);
        mockPrisma.post.findUnique.mockResolvedValue({
            ...mockExercisePost,
            owner: { role: UserRole.HV },
        });

        const call = () =>
            service.addPost(
                'student-token',
                mockFile,
                mockFile,
                'content',
                'slave-1',
                'other-student-id',
                'exercise-id',
            );

        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
        }
    });

    it('[HV-TC5] course_id không khớp với chủ bài tập trả về INVALID_PARAMETER_VALUE', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(mockStudent);
        mockPrisma.post.findUnique.mockResolvedValue(mockExercisePost);

        const call = () =>
            service.addPost(
                'student-token',
                mockFile,
                mockFile,
                'content',
                'slave-1',
                'wrong-teacher-id',
                'exercise-id',
            );

        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
        }
    });

    it('[TC5/6] Lỗi CSDL hoặc ngoại lệ trả về Error', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);
        mockPrisma.post.create.mockRejectedValue(new Error('DB failure'));

        await expect(
            service.addPost('teacher-token', mockFile, mockFile, 'content', 'slave-1'),
        ).rejects.toThrow('DB failure');
    });

    it('accepts a right-only monocular submission', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);

        mockPrisma.post.create.mockResolvedValue({ id: 'right-only-post' });

        await expect(
            service.addPost('teacher-token', undefined, mockFile, 'content', 'slave-1'),
        ).resolves.toEqual({ id: 'right-only-post' });

        expect(mockPrisma.post.create).toHaveBeenCalled();
    });

    it('accepts a left-only monocular submission', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);

        mockPrisma.post.create.mockResolvedValue({ id: 'left-only-post' });

        await expect(
            service.addPost('teacher-token', mockFile, undefined, 'content', 'slave-1'),
        ).resolves.toEqual({ id: 'left-only-post' });

        expect(mockPrisma.post.create).toHaveBeenCalled();
    });

    it('rejects a submission with no video views', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);

        const call = () =>
            service.addPost('teacher-token', undefined, undefined, 'content', 'slave-1');

        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.MISSING_PARAMETER);
        }
    });

    describe('triggerPoseGrading', () => {
        it('delegates grading to the frozen v0.1 AI job workflow', async () => {
            await service.triggerPoseGrading('student-post-id');

            expect(mockAiJobsService.processGrading).toHaveBeenCalledWith('student-post-id', false);
        });
    });

    describe('Part 1B — 500-word limit and auto-hashtags', () => {
        it('rejects post content exceeding 500 words with 1004', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);
            const overLimit = Array(501).fill('dance').join(' ');

            await expect(
                service.addPost('teacher-token', mockFile, undefined, overLimit),
            ).rejects.toMatchObject({ code: ResponseCode.INVALID_PARAMETER_VALUE });
        });

        it('auto-prepends course and exercise hashtags on teacher posts', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);
            mockPrisma.post.create.mockResolvedValue(mockCreatedPost);

            await service.addPost(
                'teacher-token',
                mockFile,
                undefined,
                'Basic arm movement',
                undefined,
                'teacher-id',
                undefined,
                'web',
                undefined,
                'lesson_1',
            );

            const createArgs = mockPrisma.post.create.mock.calls[0][0] as {
                data: { content: string; courseId: string; hashtags: string[] };
            };
            expect(createArgs.data.courseId).toBe('teacher-id');
            expect(createArgs.data.content).toContain('#course_teacher');
            expect(createArgs.data.content).toContain('#ex_lesson_1');
            expect(createArgs.data.hashtags).toEqual(
                expect.arrayContaining(['#course_teacher', '#ex_lesson_1']),
            );
        });

        it('assigns multiple lessons from the same teacher to their single canonical course', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);
            mockPrisma.post.create
                .mockResolvedValueOnce({ id: 'lesson-1' })
                .mockResolvedValueOnce({ id: 'lesson-2' });

            await service.addPost('teacher-token', mockFile, undefined, 'Lesson 1', undefined, undefined, undefined, 'web', undefined, 'ex1');
            await service.addPost('teacher-token', mockFile, undefined, 'Lesson 2', undefined, 'teacher-id', undefined, 'web', undefined, 'ex2');

            const firstCall = mockPrisma.post.create.mock.calls[0][0] as { data: { courseId: string } };
            const secondCall = mockPrisma.post.create.mock.calls[1][0] as { data: { courseId: string } };
            expect(firstCall.data.courseId).toBe('teacher-id');
            expect(secondCall.data.courseId).toBe('teacher-id');
        });

        it('rejects arbitrary course_id that would create an additional logical course for a teacher', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);

            await expect(
                service.addPost(
                    'teacher-token',
                    mockFile,
                    undefined,
                    'Second course attempt',
                    undefined,
                    'second-logical-course',
                ),
            ).rejects.toMatchObject({ code: ResponseCode.NOT_ACCESS });

            expect(mockMediaService.uploadFile).not.toHaveBeenCalled();
            expect(mockPrisma.post.create).not.toHaveBeenCalled();
        });

        it('rejects publishing under another teacher course_id (impersonation)', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);

            await expect(
                service.addPost(
                    'teacher-token',
                    mockFile,
                    undefined,
                    'Impersonated lesson',
                    undefined,
                    'other-teacher-id',
                ),
            ).rejects.toMatchObject({ code: ResponseCode.NOT_ACCESS });

            expect(mockMediaService.uploadFile).not.toHaveBeenCalled();
            expect(mockPrisma.post.create).not.toHaveBeenCalled();
        });

        it('accepts reference_post_id for student submission and inherits course/exercise hashtags', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockStudent);
            mockPrisma.post.findUnique.mockResolvedValue({
                ...mockExercisePost,
                hashtags: ['#course_teacher', '#ex_swan_lake'],
            });
            mockPrisma.post.create.mockResolvedValue(mockCreatedPost);

            await service.addPost(
                'student-token',
                mockFile,
                undefined,
                'My practice attempt',
                undefined,
                undefined,
                undefined,
                'web',
                'exercise-id',
            );

            const createArgs = mockPrisma.post.create.mock.calls[0][0] as {
                data: { content: string; courseId: string; exerciseId: string; hashtags: string[] };
            };
            expect(createArgs.data.courseId).toBe('teacher-id');
            expect(createArgs.data.exerciseId).toBe('exercise-id');
            expect(createArgs.data.content).toContain('#course_teacher');
            expect(createArgs.data.content).toContain('#ex_swan_lake');
        });

        it('rejects unenrolled student submission before uploading media, creating post, or enqueueing AI jobs', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockStudent);
            mockPrisma.post.findUnique.mockResolvedValue(mockExercisePost);
            mockPrisma.enrollment.findUnique.mockResolvedValue(null);

            await expect(
                service.addPost(
                    'student-token',
                    mockFile,
                    mockFile,
                    'unenrolled attempt',
                    'slave-1',
                    undefined,
                    undefined,
                    'web',
                    'exercise-id',
                ),
            ).rejects.toMatchObject({ code: ResponseCode.NOT_ACCESS });

            expect(mockPrisma.enrollment.findUnique).toHaveBeenCalledWith({
                where: {
                    studentId_teacherId: {
                        studentId: 'student-id',
                        teacherId: 'teacher-id',
                    },
                },
            });
            expect(mockMediaService.uploadFile).not.toHaveBeenCalled();
            expect(mockPrisma.post.create).not.toHaveBeenCalled();
            expect(mockAiJobsService.processGrading).not.toHaveBeenCalled();
        });

        it('rejects student with only a pending enrollment request (no active enrollment row)', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockStudent);
            mockPrisma.post.findUnique.mockResolvedValue(mockExercisePost);
            mockPrisma.enrollment.findUnique.mockResolvedValue(null);

            await expect(
                service.addPost(
                    'student-token',
                    mockFile,
                    undefined,
                    'pending request attempt',
                    undefined,
                    'teacher-id',
                    'exercise-id',
                ),
            ).rejects.toMatchObject({ code: ResponseCode.NOT_ACCESS });

            expect(mockMediaService.uploadFile).not.toHaveBeenCalled();
            expect(mockPrisma.post.create).not.toHaveBeenCalled();
            expect(mockAiJobsService.processGrading).not.toHaveBeenCalled();
        });

        it('rejects forged course/teacher identity before uploading media, creating post, or enqueueing AI jobs', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockStudent);
            mockPrisma.post.findUnique.mockResolvedValue(mockExercisePost);

            await expect(
                service.addPost(
                    'student-token',
                    mockFile,
                    undefined,
                    'forged course attempt',
                    undefined,
                    'forged-teacher-id',
                    'exercise-id',
                ),
            ).rejects.toMatchObject({ code: ResponseCode.INVALID_PARAMETER_VALUE });

            expect(mockMediaService.uploadFile).not.toHaveBeenCalled();
            expect(mockPrisma.post.create).not.toHaveBeenCalled();
            expect(mockAiJobsService.processGrading).not.toHaveBeenCalled();
        });

        it('validates both left and right videos and rejects short/invalid upload before persistence or AI grading', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockStudent);
            mockPrisma.post.findUnique.mockResolvedValue(mockExercisePost);
            mockMediaService.validateVideoFile
                .mockResolvedValueOnce({ durationSec: 12, format: 'mp4', sizeBytes: 1000 })
                .mockRejectedValueOnce(
                    new ApiException(
                        ResponseCode.INVALID_PARAMETER_VALUE,
                        'Each video must be at least 10 seconds long',
                    ),
                );

            await expect(
                service.addPost(
                    'student-token',
                    mockFile,
                    mockFile,
                    'two-view short video',
                    'slave-1',
                    'teacher-id',
                    'exercise-id',
                ),
            ).rejects.toMatchObject({ code: ResponseCode.INVALID_PARAMETER_VALUE });

            expect(mockMediaService.validateVideoFile).toHaveBeenCalledTimes(2);
            expect(mockMediaService.uploadFile).not.toHaveBeenCalled();
            expect(mockPrisma.post.create).not.toHaveBeenCalled();
            expect(mockAiJobsService.processGrading).not.toHaveBeenCalled();
        });

        it('[Module14C] notifies authoritative teacher on enrolled student submission and pushes realtime event', async () => {
            mockPrisma.user.findFirst.mockResolvedValue({
                ...mockStudent,
                username: 'Alex Nguyen',
                avatar: 'alex.jpg',
            });
            mockPrisma.post.findUnique.mockResolvedValue(mockExercisePost);
            mockPrisma.post.create.mockResolvedValue(mockCreatedPost);

            await service.addPost(
                'student-token',
                mockFile,
                undefined,
                'Practice attempt',
                undefined,
                undefined,
                undefined,
                'web',
                'exercise-id',
            );

            expect(mockPrisma.notification.create).toHaveBeenCalledTimes(1);
            expect(mockPrisma.notification.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    userId: 'teacher-id',
                    actorId: 'student-id',
                    type: 'new_post',
                    objectId: 'new-post-id',
                    title: 'Alex Nguyen submitted a practice video',
                }),
            });
            expect(mockEventsGateway.sendPushNotification).toHaveBeenCalledTimes(1);
            expect(mockEventsGateway.sendPushNotification).toHaveBeenCalledWith(
                'teacher-id',
                expect.objectContaining({
                    type: 'new_post',
                    object_id: 'new-post-id',
                }),
            );
        });

        it('[Module14C] does not notify teacher when submission is rejected or when student/teacher are blocked', async () => {
            // 1) Rejected unenrolled submission
            mockPrisma.user.findFirst.mockResolvedValue(mockStudent);
            mockPrisma.post.findUnique.mockResolvedValue(mockExercisePost);
            mockPrisma.enrollment.findUnique.mockResolvedValueOnce(null);

            await expect(
                service.addPost(
                    'student-token',
                    mockFile,
                    undefined,
                    'Unenrolled',
                    undefined,
                    'teacher-id',
                    'exercise-id',
                ),
            ).rejects.toMatchObject({ code: ResponseCode.NOT_ACCESS });
            expect(mockPrisma.notification.create).not.toHaveBeenCalled();
            expect(mockEventsGateway.sendPushNotification).not.toHaveBeenCalled();

            // 2) Blocked student-teacher pair
            mockPrisma.enrollment.findUnique.mockResolvedValueOnce({
                id: 'enroll-1',
                studentId: 'student-id',
                teacherId: 'teacher-id',
            });
            mockPrisma.block.findFirst.mockResolvedValueOnce({
                blockerId: 'teacher-id',
                blockedId: 'student-id',
            });
            mockPrisma.post.create.mockResolvedValue(mockCreatedPost);

            await service.addPost(
                'student-token',
                mockFile,
                undefined,
                'Blocked submission',
                undefined,
                'teacher-id',
                'exercise-id',
            );
            expect(mockPrisma.notification.create).not.toHaveBeenCalled();
            expect(mockEventsGateway.sendPushNotification).not.toHaveBeenCalled();
        });
    });

    describe('Module 15C.2 — Teacher reference identity & canonical hashtag', () => {
        it('rejects teacher reference payloads that include exercise_id or reference_post_id before upload/persistence', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);

            await expect(
                service.addPost(
                    'teacher-token',
                    mockFile,
                    undefined,
                    'Acceptance Test — Teacher Reference V2',
                    undefined,
                    'teacher-id',
                    'some-existing-ref-id',
                ),
            ).rejects.toMatchObject({
                code: ResponseCode.INVALID_PARAMETER_VALUE,
            });

            expect(mockMediaService.validateVideoFile).not.toHaveBeenCalled();
            expect(mockMediaService.uploadFile).not.toHaveBeenCalled();
            expect(mockPrisma.post.create).not.toHaveBeenCalled();
        });

        it('persists valid teacher reference with exerciseId null and generates #ex_ tag from its own post ID', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(mockTeacher);
            mockPrisma.post.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
                id: data.id,
            }));

            const result = await service.addPost(
                'teacher-token',
                mockFile,
                undefined,
                'Acceptance Test — Teacher Reference V2',
                undefined,
                'teacher-id',
                undefined,
            );

            expect(mockPrisma.post.create).toHaveBeenCalledTimes(1);
            const createArg = mockPrisma.post.create.mock.calls[0][0] as {
                data: { id: string; exerciseId: string | null; courseId: string; hashtags: string[] };
            };
            expect(createArg.data.id).toBeTruthy();
            expect(result.id).toBe(createArg.data.id);
            expect(createArg.data.exerciseId).toBeNull();
            expect(createArg.data.courseId).toBe('teacher-id');
            expect(createArg.data.hashtags).toContain(
                `#ex_${createArg.data.id.slice(0, 8).toLowerCase()}`,
            );
        });
    });
});
