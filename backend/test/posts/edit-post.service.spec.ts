import { EventsGateway } from '../../src/events/events.gateway.ts';
import { SearchService } from '../../src/search/search.service.ts';
import { Test, TestingModule } from '@nestjs/testing';
import { PostsService } from '../../src/posts/posts.service.ts';
import { PrismaService } from '../../src/prisma/prisma.service.ts';
import { ResponseCode } from '../../src/enums/response-code.enum.ts';
import { User, Post } from '@prisma/client';
import { ApiException } from '../../src/common/exceptions/api.exception.ts';
import { MediaService } from '../../src/posts/media.service';
import { AiJobsService } from '../../src/ai-jobs/ai-jobs.service.ts';

describe('PostsService - editPost', () => {
    let service: PostsService;
    let prisma: PrismaService;
    let aiJobsService: { processReference: jest.Mock; processGrading: jest.Mock };
    let searchService: { indexPost: jest.Mock; removePost: jest.Mock; searchPosts: jest.Mock };

    beforeEach(async () => {
        aiJobsService = {
            processReference: jest.fn().mockResolvedValue(undefined),
            processGrading: jest.fn().mockResolvedValue(undefined),
        };
        searchService = {
            indexPost: jest.fn(),
            removePost: jest.fn(),
            searchPosts: jest.fn(),
        };
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                PostsService,
                { provide: EventsGateway, useValue: { emitNotification: jest.fn() } },
                {
                    provide: SearchService,
                    useValue: searchService,
                },
                {
                    provide: AiJobsService,
                    useValue: aiJobsService,
                },
                {
                    provide: PrismaService,
                    useValue: {
                        user: {
                            findFirst: jest.fn(),
                            findUnique: jest.fn(),
                        },
                        post: {
                            findUnique: jest.fn(),
                            count: jest.fn(),
                            update: jest.fn(),
                            delete: jest.fn(),
                        },
                        enrollment: {
                            findUnique: jest.fn(),
                        },
                        comment: {
                            deleteMany: jest.fn(),
                        },
                    },
                },
                {
                    provide: MediaService,
                    useValue: {
                        validateVideoFile: jest.fn().mockResolvedValue({
                            durationSec: 12,
                            format: 'mov,mp4,m4a,3gp,3g2,mj2',
                            sizeBytes: 1024,
                        }),
                        uploadFile: jest
                            .fn()
                            .mockResolvedValue('http://download-url.com/new-video'),
                        generateAndUploadThumbnail: jest
                            .fn()
                            .mockResolvedValue('http://download-url.com/new-video-thumb'),
                        getProxiedUrl: jest.fn((url) => url),
                        getVideoResponse: jest.fn(),
                    },
                },
            ],
        }).compile();

        service = module.get<PostsService>(PostsService);
        prisma = module.get<PrismaService>(PrismaService);
    });

    const mockToken = 'valid_token';
    const mockPostId = 'post1';
    const mockUser: Partial<User> = {
        id: 'hv1',
        role: 'HV',
        status: 'ACTIVE',
        token: mockToken,
    };
    const mockTeacherUser: Partial<User> = {
        id: 'gv1',
        role: 'GV',
        status: 'ACTIVE',
        token: 'gv_token',
    };
    const mockPost: Partial<Post> = {
        id: mockPostId,
        ownerId: 'hv1',
        content: 'Old content',
        media: ['v1.mp4'],
        leftVideo: 'v1.mp4',
    };

    const mockFile = {
        buffer: Buffer.from('test'),
        originalname: 'test.mp4',
        mimetype: 'video/mp4',
    } as Express.Multer.File;

    it('[TC1] should edit post successfully when parameters are valid', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(mockPost as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        jest.spyOn(prisma.post, 'update').mockResolvedValue({ id: mockPostId } as Post);

        const result = await service.editPost(mockToken, mockPostId, 'New content');
        expect(result.id).toBe(mockPostId);
    });

    it('[TC2] should throw ApiException (TOKEN_INVALID) when token is wrong', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(null);
        const call = () => service.editPost('wrong_token', mockPostId, 'New content');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.TOKEN_INVALID);
        }
    });

    it('[TC5] should throw ApiException (ACCOUNT_LOCKED) when account is locked', async () => {
        const lockedUser = { ...mockUser, status: 'LOCKED' };
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(lockedUser as User);
        const call = () => service.editPost(mockToken, mockPostId, 'New content');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.ACCOUNT_LOCKED);
        }
    });

    it('[Slide29] should allow student (HV) to edit their own submission and re-trigger AI grading on video update', async () => {
        const hvUser = { ...mockUser, id: 'hv1', role: 'HV' };
        const hvPost: Partial<Post> = {
            id: 'hv-post-1',
            ownerId: 'hv1',
            exerciseId: 'teacher-ref-1',
            courseId: 'gv1',
            content: 'Student v1',
            media: ['v1.mp4'],
            leftVideo: 'v1.mp4',
        };
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(hvUser as any);
        jest.spyOn(prisma.post, 'findUnique')
            .mockResolvedValueOnce(hvPost as Post)
            .mockResolvedValueOnce({
                ownerId: 'gv1',
                owner: { role: 'GV' },
            } as unknown as Post);
        jest.spyOn(prisma.enrollment, 'findUnique').mockResolvedValue({
            id: 'enroll-1',
            studentId: 'hv1',
            teacherId: 'gv1',
            createdAt: new Date(),
        });
        jest.spyOn(prisma.post, 'update').mockResolvedValue({
            ...hvPost,
            content: 'Student v2',
        } as Post);

        const result = await service.editPost(mockToken, 'hv-post-1', 'Student v2', 'L', mockFile);
        expect(result.id).toBe('hv-post-1');
        expect(aiJobsService.processGrading).toHaveBeenCalledWith('hv-post-1', true);
    });

    it('[Module12A] blocks video regrade edit when student enrollment was cancelled without uploading media or updating post', async () => {
        const hvUser = { ...mockUser, id: 'hv1', role: 'HV' };
        const hvPost: Partial<Post> = {
            id: 'hv-post-1',
            ownerId: 'hv1',
            exerciseId: 'teacher-ref-1',
            courseId: 'gv1',
            content: 'Student v1',
            media: ['v1.mp4'],
            leftVideo: 'v1.mp4',
        };
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(hvUser as any);
        jest.spyOn(prisma.post, 'findUnique')
            .mockResolvedValueOnce(hvPost as Post)
            .mockResolvedValueOnce({
                ownerId: 'gv1',
                owner: { role: 'GV' },
            } as unknown as Post);
        jest.spyOn(prisma.enrollment, 'findUnique').mockResolvedValue(null);
        const updateSpy = jest.spyOn(prisma.post, 'update');

        await expect(
            service.editPost(mockToken, 'hv-post-1', 'Student v2', 'L', mockFile),
        ).rejects.toMatchObject({ code: ResponseCode.NOT_ACCESS });

        expect(updateSpy).not.toHaveBeenCalled();
        expect(aiJobsService.processGrading).not.toHaveBeenCalled();
    });

    it('[Module12A] preserves caption-only edit on existing submission after enrollment cancellation (no regrade)', async () => {
        const hvUser = { ...mockUser, id: 'hv1', role: 'HV' };
        const hvPost: Partial<Post> = {
            id: 'hv-post-1',
            ownerId: 'hv1',
            exerciseId: 'teacher-ref-1',
            courseId: 'gv1',
            content: 'Student v1',
            media: ['v1.mp4'],
            leftVideo: 'v1.mp4',
        };
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(hvUser as any);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValueOnce(hvPost as Post);
        jest.spyOn(prisma.post, 'update').mockResolvedValue({
            ...hvPost,
            content: 'Updated caption',
        } as Post);

        const result = await service.editPost(mockToken, 'hv-post-1', 'Updated caption');
        expect(result.id).toBe('hv-post-1');
        expect(aiJobsService.processGrading).not.toHaveBeenCalled();
    });

    it('[Module12A] blocks regradePost when student enrollment was cancelled', async () => {
        const hvUser = { ...mockUser, id: 'hv1', role: 'HV' };
        const hvPost: Partial<Post> = {
            id: 'hv-post-1',
            ownerId: 'hv1',
            exerciseId: 'teacher-ref-1',
            courseId: 'gv1',
        };
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(hvUser as any);
        jest.spyOn(prisma.post, 'findUnique')
            .mockResolvedValueOnce(hvPost as Post)
            .mockResolvedValueOnce({
                ownerId: 'gv1',
                owner: { role: 'GV' },
            } as unknown as Post);
        jest.spyOn(prisma.enrollment, 'findUnique').mockResolvedValue(null);
        const commentDeleteSpy = jest.spyOn(prisma.comment, 'deleteMany');

        await expect(service.regradePost(mockToken, 'hv-post-1')).rejects.toMatchObject({
            code: ResponseCode.NOT_ACCESS,
        });
        expect(commentDeleteSpy).not.toHaveBeenCalled();
        expect(aiJobsService.processGrading).not.toHaveBeenCalled();
    });

    it('[Module13A] rejects invalid replacement/additional video on editPost before uploading or updating post', async () => {
        const hvUser = { ...mockUser, id: 'hv1', role: 'HV' };
        const hvPost: Partial<Post> = {
            id: 'hv-post-1',
            ownerId: 'hv1',
            exerciseId: 'teacher-ref-1',
            courseId: 'gv1',
            content: 'Historical clip',
            media: ['legacy-short.mp4'],
            leftVideo: 'legacy-short.mp4',
        };
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(hvUser as any);
        jest.spyOn(prisma.post, 'findUnique')
            .mockResolvedValueOnce(hvPost as Post)
            .mockResolvedValueOnce({ ownerId: 'gv1', owner: { role: 'GV' } } as unknown as Post);
        jest.spyOn(prisma.enrollment, 'findUnique').mockResolvedValue({
            id: 'enroll-1',
            studentId: 'hv1',
            teacherId: 'gv1',
            createdAt: new Date(),
        });
        const mediaService = (service as unknown as { mediaService: MediaService }).mediaService;
        jest.spyOn(mediaService, 'validateVideoFile').mockRejectedValueOnce(
            new ApiException(ResponseCode.INVALID_PARAMETER_VALUE, 'Video shorter than 10s'),
        );
        const uploadSpy = jest.spyOn(mediaService, 'uploadFile');
        const updateSpy = jest.spyOn(prisma.post, 'update');

        await expect(
            service.editPost(mockToken, 'hv-post-1', 'Updated', undefined, undefined, mockFile),
        ).rejects.toMatchObject({ code: ResponseCode.INVALID_PARAMETER_VALUE });

        expect(uploadSpy).not.toHaveBeenCalled();
        expect(updateSpy).not.toHaveBeenCalled();
        expect(aiJobsService.processGrading).not.toHaveBeenCalled();
    });

    it('[Module13A] preserves caption-only edits on posts with historical videos without re-validating media', async () => {
        const hvUser = { ...mockUser, id: 'hv1', role: 'HV' };
        const hvPost: Partial<Post> = {
            id: 'hv-post-1',
            ownerId: 'hv1',
            exerciseId: 'teacher-ref-1',
            courseId: 'gv1',
            content: 'Legacy 3s clip',
            media: ['legacy-3s.mp4'],
            leftVideo: 'legacy-3s.mp4',
        };
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(hvUser as any);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValueOnce(hvPost as Post);
        jest.spyOn(prisma.post, 'update').mockResolvedValue({
            ...hvPost,
            content: 'Updated legacy caption',
        } as Post);
        const mediaService = (service as unknown as { mediaService: MediaService }).mediaService;
        const validateSpy = jest.spyOn(mediaService, 'validateVideoFile');

        const result = await service.editPost(mockToken, 'hv-post-1', 'Updated legacy caption');
        expect(result.id).toBe('hv-post-1');
        expect(validateSpy).not.toHaveBeenCalled();
    });

    it('should throw ApiException (POST_NOT_FOUND) when post does not exist', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(null);
        const call = () => service.editPost(mockToken, 'non_existent', 'New content');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.POST_NOT_FOUND);
        }
    });

    it('should throw ApiException (NOT_ACCESS) when editing post of another user', async () => {
        const otherPost = { ...mockPost, ownerId: 'other_gv' };
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(otherPost as Post);
        const call = () => service.editPost(mockToken, mockPostId, 'New content');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.NOT_ACCESS);
        }
    });

    it('rejects teacher (GV) editing published reference post even when 0 student submissions exist (1009)', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockTeacherUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue({
            ...mockPost,
            ownerId: 'gv1',
        } as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        const updateSpy = jest.spyOn(prisma.post, 'update');

        await expect(
            service.editPost('gv_token', mockPostId, 'New content'),
        ).rejects.toMatchObject({ code: ResponseCode.NOT_ACCESS });
        expect(updateSpy).not.toHaveBeenCalled();
    });

    it('rejects teacher (GV) editing published reference post when submissions exist (1009)', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockTeacherUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue({
            ...mockPost,
            ownerId: 'gv1',
        } as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(2);
        const updateSpy = jest.spyOn(prisma.post, 'update');

        await expect(
            service.editPost('gv_token', mockPostId, 'New content'),
        ).rejects.toMatchObject({ code: ResponseCode.NOT_ACCESS });
        expect(updateSpy).not.toHaveBeenCalled();
    });

    it('[TC6/7] should throw ApiException (INVALID_PARAMETER_VALUE) when deleting video without replacement', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(mockPost as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);

        const call = () => service.editPost(mockToken, mockPostId, undefined, 'L');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
        }
    });

    it('should successfully update video when indices and replacement match', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(mockPost as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        const updateSpy = jest
            .spyOn(prisma.post, 'update')
            .mockResolvedValue({ id: mockPostId } as Post);

        await service.editPost(mockToken, mockPostId, undefined, 'L', mockFile);

        expect(updateSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                data: expect.objectContaining({
                    leftVideo: 'http://download-url.com/new-video',
                }),
            }),
        );
    });

    it('should successfully update both videos when all/lr is passed in video_indices', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(mockPost as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        const updateSpy = jest
            .spyOn(prisma.post, 'update')
            .mockResolvedValue({ id: mockPostId } as Post);

        await service.editPost(mockToken, mockPostId, undefined, 'all', mockFile, mockFile);

        expect(updateSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                data: expect.objectContaining({
                    leftVideo: 'http://download-url.com/new-video',
                    rightVideo: 'http://download-url.com/new-video',
                }),
            }),
        );
    });

    it('should successfully update left video when numeric index 0 is passed', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(mockPost as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        const updateSpy = jest
            .spyOn(prisma.post, 'update')
            .mockResolvedValue({ id: mockPostId } as Post);

        await service.editPost(mockToken, mockPostId, undefined, '0', mockFile);

        expect(updateSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                data: expect.objectContaining({
                    leftVideo: 'http://download-url.com/new-video',
                }),
            }),
        );
    });

    it('should successfully update right video when numeric index 1 is passed', async () => {
        const mockPostBoth: Partial<Post> = {
            id: mockPostId,
            ownerId: 'hv1',
            content: 'Old content',
            media: ['v1.mp4', 'v2.mp4'],
            leftVideo: 'v1.mp4',
            rightVideo: 'v2.mp4',
        };
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(mockPostBoth as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        const updateSpy = jest
            .spyOn(prisma.post, 'update')
            .mockResolvedValue({ id: mockPostId } as Post);

        await service.editPost(mockToken, mockPostId, undefined, '1', undefined, mockFile);

        expect(updateSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                data: expect.objectContaining({
                    rightVideo: 'http://download-url.com/new-video',
                }),
            }),
        );
    });

    it('[C19] should add right video to a left-only post and refresh reference pose', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(mockPost as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        const updateSpy = jest
            .spyOn(prisma.post, 'update')
            .mockResolvedValue({ id: mockPostId } as Post);

        await service.editPost(mockToken, mockPostId, undefined, undefined, undefined, mockFile);

        expect(updateSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                data: expect.objectContaining({
                    leftVideo: 'v1.mp4',
                    rightVideo: 'http://download-url.com/new-video',
                    media: ['v1.mp4', 'http://download-url.com/new-video'],
                }),
            }),
        );
        expect(searchService.indexPost).toHaveBeenCalled();
    });

    it('[C19] should add left video to a right-only post without losing right video', async () => {
        const rightOnlyPost: Partial<Post> = {
            id: mockPostId,
            ownerId: 'hv1',
            content: 'Right only',
            media: ['v2.mp4'],
            leftVideo: null,
            rightVideo: 'v2.mp4',
        };
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(rightOnlyPost as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        const updateSpy = jest
            .spyOn(prisma.post, 'update')
            .mockResolvedValue({ id: mockPostId } as Post);

        await service.editPost(mockToken, mockPostId, undefined, undefined, mockFile, undefined);

        expect(updateSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                data: expect.objectContaining({
                    leftVideo: 'http://download-url.com/new-video',
                    rightVideo: 'v2.mp4',
                    media: ['http://download-url.com/new-video', 'v2.mp4'],
                }),
            }),
        );
    });

    it('[C19] should replace existing left video and add missing right video in one call', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(mockPost as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        const updateSpy = jest
            .spyOn(prisma.post, 'update')
            .mockResolvedValue({ id: mockPostId } as Post);

        await service.editPost(mockToken, mockPostId, 'Both updated', 'L', mockFile, mockFile);

        expect(updateSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                data: expect.objectContaining({
                    content: 'Both updated',
                    leftVideo: 'http://download-url.com/new-video',
                    rightVideo: 'http://download-url.com/new-video',
                    media: [
                        'http://download-url.com/new-video',
                        'http://download-url.com/new-video',
                    ],
                }),
            }),
        );
    });

    it('[C19] should allow removing one side from a two-view post while retaining the other view', async () => {
        const twoViewPost: Partial<Post> = {
            id: mockPostId,
            ownerId: 'hv1',
            content: 'Two views',
            media: ['v1.mp4', 'v2.mp4'],
            leftVideo: 'v1.mp4',
            rightVideo: 'v2.mp4',
        };
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(twoViewPost as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        const updateSpy = jest
            .spyOn(prisma.post, 'update')
            .mockResolvedValue({ id: mockPostId } as Post);

        await service.editPost(mockToken, mockPostId, undefined, 'R');

        expect(updateSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                data: expect.objectContaining({
                    leftVideo: 'v1.mp4',
                    rightVideo: null,
                    media: ['v1.mp4'],
                }),
            }),
        );
    });

    it('[C19] should not re-trigger AI reference extraction when only text changes', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(mockPost as Post);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
        jest.spyOn(prisma.post, 'update').mockResolvedValue({ id: mockPostId } as Post);

        await service.editPost(mockToken, mockPostId, 'Caption only edit');

        expect(searchService.indexPost).toHaveBeenCalled();
        expect(aiJobsService.processReference).not.toHaveBeenCalled();
    });

    it('[Module13C] restores removed authoritative course/exercise hashtags while preserving user hashtags and avoiding duplicates', async () => {
        const submissionPost: Partial<Post> = {
            id: 'hv-sub-1',
            ownerId: 'hv1',
            courseId: 'gv1',
            exerciseId: 'teacher-ref-1',
            content: '#course_gv1 #ex_swan_lake Original attempt',
            hashtags: ['#course_gv1', '#ex_swan_lake'],
            media: ['v1.mp4'],
            leftVideo: 'v1.mp4',
        };
        const refPost = {
            ownerId: 'gv1',
            hashtags: ['#course_gv1', '#ex_swan_lake'],
        };
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        jest.spyOn(prisma.post, 'findUnique')
            .mockResolvedValueOnce(submissionPost as Post)
            .mockResolvedValueOnce(refPost as unknown as Post)
            .mockResolvedValueOnce(submissionPost as Post)
            .mockResolvedValueOnce(refPost as unknown as Post);
        const updateSpy = jest
            .spyOn(prisma.post, 'update')
            .mockResolvedValue({ id: 'hv-sub-1' } as Post);

        // First edit: student strips automatic hashtags and adds custom #ballet_practice
        await service.editPost(
            mockToken,
            'hv-sub-1',
            'Updated caption #ballet_practice',
        );
        const firstUpdate = updateSpy.mock.calls[0][0] as {
            data: { content: string; hashtags: string[] };
        };
        expect(firstUpdate.data.content).toBe(
            '#course_gv1 #ex_swan_lake Updated caption #ballet_practice',
        );
        expect(firstUpdate.data.hashtags).toEqual([
            '#course_gv1',
            '#ex_swan_lake',
            '#ballet_practice',
        ]);

        // Second edit: student keeps automatic hashtags -> no duplicates
        await service.editPost(
            mockToken,
            'hv-sub-1',
            '#course_gv1 #ex_swan_lake Second edit #ballet_practice',
        );
        const secondUpdate = updateSpy.mock.calls[1][0] as {
            data: { content: string; hashtags: string[] };
        };
        expect(secondUpdate.data.content).toBe(
            '#course_gv1 #ex_swan_lake Second edit #ballet_practice',
        );
        expect(secondUpdate.data.hashtags).toEqual([
            '#course_gv1',
            '#ex_swan_lake',
            '#ballet_practice',
        ]);
    });

    it('[Part1B] should reject edited post description exceeding 500 words with 1004', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as User);
        const longText = Array(501).fill('word').join(' ');

        await expect(service.editPost(mockToken, mockPostId, longText)).rejects.toMatchObject({
            code: ResponseCode.INVALID_PARAMETER_VALUE,
        });
    });

    describe('deletePost permissions (Slide 29)', () => {
        it('throws TOKEN_INVALID (9998) when token is missing or invalid', async () => {
            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(null);
            await expect(service.deletePost('', mockPostId)).rejects.toMatchObject({
                code: ResponseCode.TOKEN_INVALID,
            });
            await expect(service.deletePost('bad-token', mockPostId)).rejects.toMatchObject({
                code: ResponseCode.TOKEN_INVALID,
            });
        });

        it('throws POST_NOT_FOUND (9992) when post does not exist', async () => {
            const hvUser = { ...mockUser, id: 'hv1', role: 'HV' };
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(hvUser as any);
            jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(null);

            await expect(service.deletePost(mockToken, 'missing-id')).rejects.toMatchObject({
                code: ResponseCode.POST_NOT_FOUND,
            });
        });

        it('throws NOT_ACCESS (1009) when user tries to delete another user post', async () => {
            const hvUser = { ...mockUser, id: 'hv1', role: 'HV' };
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(hvUser as any);
            jest.spyOn(prisma.post, 'findUnique').mockResolvedValue({
                ...mockPost,
                ownerId: 'hv-other',
            } as Post);

            await expect(service.deletePost(mockToken, mockPostId)).rejects.toMatchObject({
                code: ResponseCode.NOT_ACCESS,
            });
        });

        it('prevents teachers (GV) from deleting published reference posts (1009)', async () => {
            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockTeacherUser as User);
            jest.spyOn(prisma.post, 'findUnique').mockResolvedValue({
                ...mockPost,
                ownerId: 'gv1',
            } as Post);

            await expect(service.deletePost('gv_token', mockPostId)).rejects.toMatchObject({
                code: ResponseCode.NOT_ACCESS,
            });
        });

        it('allows students (HV) to delete their own posts', async () => {
            const hvUser = { ...mockUser, id: 'hv1', role: 'HV' };
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(hvUser as any);
            jest.spyOn(prisma.post, 'findUnique').mockResolvedValue({
                ...mockPost,
                id: 'hv-post-1',
                ownerId: 'hv1',
            } as Post);
            const deleteSpy = jest
                .spyOn(prisma.post, 'delete')
                .mockResolvedValue({ id: 'hv-post-1' } as Post);

            const res = await service.deletePost(mockToken, 'hv-post-1');
            expect(res).toEqual({ message: 'Post deleted successfully' });
            expect(deleteSpy).toHaveBeenCalledWith({ where: { id: 'hv-post-1' } });
            expect(searchService.removePost).toHaveBeenCalledWith('hv-post-1');
        });

        it('allows ADMIN moderation deletion of any published post', async () => {
            const adminUser = { ...mockUser, id: 'admin-1', role: 'ADMIN' };
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(adminUser as any);
            jest.spyOn(prisma.post, 'findUnique').mockResolvedValue({
                id: 'gv-ref-1',
                ownerId: 'gv1',
            } as Post);
            const deleteSpy = jest
                .spyOn(prisma.post, 'delete')
                .mockResolvedValue({ id: 'gv-ref-1' } as Post);

            const res = await service.deletePost('admin-token', 'gv-ref-1');
            expect(res).toEqual({ message: 'Post deleted successfully' });
            expect(deleteSpy).toHaveBeenCalledWith({ where: { id: 'gv-ref-1' } });
        });
    });
});
