import { EventsGateway } from '../../src/events/events.gateway.ts';
import { SearchService } from '../../src/search/search.service.ts';
import { Test, TestingModule } from '@nestjs/testing';
import { PostsService } from '../../src/posts/posts.service.ts';
import { PrismaService } from '../../src/prisma/prisma.service.ts';
import { ResponseCode } from '../../src/enums/response-code.enum.ts';
import { Post, User } from '@prisma/client';
import { ApiException } from '../../src/common/exceptions/api.exception.ts';
import { MediaService } from '../../src/posts/media.service';

describe('PostsService - getListPosts', () => {
    let service: PostsService;
    let prisma: PrismaService;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                PostsService,
                { provide: EventsGateway, useValue: { emitNotification: jest.fn() } },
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
                    useValue: {
                        user: {
                            findFirst: jest.fn(),
                            findUnique: jest.fn(),
                        },
                        post: {
                            findMany: jest.fn(),
                            findUnique: jest.fn(),
                            count: jest.fn(),
                        },
                        block: {
                            findFirst: jest.fn(),
                            findMany: jest.fn(),
                        },
                        enrollment: {
                            findMany: jest.fn(),
                        },
                    },
                },
                {
                    provide: MediaService,
                    useValue: {
                        uploadFile: jest.fn(),
                        getProxiedUrl: jest.fn((url) => url),
                        getVideoResponse: jest.fn(),
                    },
                },
            ],
        }).compile();

        service = module.get<PostsService>(PostsService);
        prisma = module.get<PrismaService>(PrismaService);

        // Default mock implementation
        jest.spyOn(prisma.block, 'findMany').mockResolvedValue([]);
        jest.spyOn(prisma.enrollment, 'findMany').mockResolvedValue([]);
        jest.spyOn(prisma.post, 'count').mockResolvedValue(0);
    });

    it('should be defined', () => {
        expect(service).toBeDefined();
    });

    // Test Case 1: Thành công
    it('[TC1] should return posts when parameters are valid', async () => {
        const mockUser = { id: 'user1', token: 'valid_token', status: 'ACTIVE', role: 'HV' };
        const mockPosts = [
            {
                id: 'post1',
                content: 'Hello',
                media: [],
                createdAt: new Date(),
                likeIds: [],
                commentIds: [],
                ownerId: 'user1',
                owner: mockUser,
            },
        ];

        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as unknown as User);
        jest.spyOn(prisma.post, 'findMany').mockResolvedValue(mockPosts as unknown as Post[]);
        jest.spyOn(prisma.post, 'findUnique').mockResolvedValue(null);

        const result = await service.getListPosts('valid_token', '0', '0', '0', '10');
        expect(result.posts).toHaveLength(1);
    });

    // Test Case 2: Sai mã phiên đăng nhập (Token invalid)
    it('[TC2] should throw ApiException (TOKEN_INVALID) when token is empty or wrong', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(null);

        const call = () => service.getListPosts('wrong_token');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.TOKEN_INVALID);
        }
    });

    // Test Case 3: Không còn bài viết nào
    it('[TC3] should throw ApiException (NO_DATA) when no posts found', async () => {
        const mockUser = { id: 'user1', token: 'valid_token', status: 'ACTIVE' };
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as unknown as User);
        jest.spyOn(prisma.post, 'findMany').mockResolvedValue([]);

        const call = () => service.getListPosts('valid_token', '0', '0', '0', '10');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.NO_DATA);
        }
    });

    // Test Case 4: Người dùng bị hệ thống chặn (Account Locked)
    it('[TC4] should throw ApiException (ACCOUNT_LOCKED) when requester is banned', async () => {
        const mockUser = { id: 'user1', token: 'banned_token', status: 'LOCKED' };
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as unknown as User);

        const call = () => service.getListPosts('banned_token', '0', '0', '0', '10');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.ACCOUNT_LOCKED);
        }
    });

    // Test Case 6: Trường like/comment bị lỗi (sử dụng giá trị mặc định)
    it('[TC6] should use default values for counts when data is missing', async () => {
        const mockUser = { id: 'user1', token: 'token', status: 'ACTIVE' };
        const mockPosts = [
            {
                id: 'post1',
                content: 'Hello',
                media: [],
                createdAt: new Date(),
                likeIds: null,
                commentIds: undefined,
                ownerId: 'user1',
                owner: mockUser,
            },
        ];

        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as unknown as User);
        jest.spyOn(prisma.post, 'findMany').mockResolvedValue(mockPosts as unknown as Post[]);

        const result = await service.getListPosts('token', '0', '0', '0', '10');
        expect(result.posts[0].like).toBe('0');
        expect(result.posts[0].comment).toBe('0');
    });

    // Test Case 9: Cả described và video đều lỗi (Ẩn bài viết)
    it('[TC9] should throw ApiException (NO_DATA) when both content and media are empty', async () => {
        const mockUser = { id: 'user1', token: 'token', status: 'ACTIVE' };
        const mockPosts = [
            {
                id: 'post_broken',
                content: '',
                media: [],
                createdAt: new Date(),
                ownerId: 'user1',
                owner: mockUser,
            },
        ];

        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as unknown as User);
        jest.spyOn(prisma.post, 'findMany').mockResolvedValue(mockPosts as unknown as Post[]);

        const call = () => service.getListPosts('token', '0', '0', '0', '10');
        await expect(call()).rejects.toThrow(ApiException);
        try {
            await call();
        } catch (e) {
            expect((e as ApiException).code).toBe(ResponseCode.NO_DATA);
        }
    });

    // Test Case 10: Một trong hai trường lỗi (Vẫn hiển thị)
    it('[TC10] should display post if only one of content or media is faulty', async () => {
        const mockUser = { id: 'user1', token: 'token', status: 'ACTIVE' };
        const mockPosts = [
            {
                id: 'post_partial',
                content: 'Partial info',
                media: [],
                createdAt: new Date(),
                ownerId: 'user1',
                owner: mockUser,
            },
        ];

        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockUser as unknown as User);
        jest.spyOn(prisma.post, 'findMany').mockResolvedValue(mockPosts as unknown as Post[]);

        const result = await service.getListPosts('token', '0', '0', '0', '10');
        expect(result.posts).toHaveLength(1);
        expect(result.posts[0]?.described).toBe('Partial info');
    });

    it('[Phase1B] rejects empty token with TOKEN_INVALID (no unauthenticated reads)', async () => {
        await expect(service.getListPosts('', '0', undefined, '0', '10')).rejects.toMatchObject({
            code: ResponseCode.TOKEN_INVALID,
        });
    });

    it('[Phase1B] GV passing victim user_id evaluates blocks as requester.id, not victim', async () => {
        const mockGv = { id: 'gv1', token: 'gv_token', status: 'ACTIVE', role: 'GV' };
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(mockGv as unknown as User);
        const blockFindManySpy = jest
            .spyOn(prisma.block, 'findMany')
            .mockResolvedValue([{ blockerId: 'victim1', blockedId: 'gv1' } as any]);
        jest.spyOn(prisma.post, 'findMany').mockResolvedValue([]);

        await expect(
            service.getListPosts('gv_token', undefined, undefined, '0', '10', 'victim1'),
        ).rejects.toMatchObject({ code: ResponseCode.NO_DATA });

        expect(blockFindManySpy).toHaveBeenCalledWith({
            where: { OR: [{ blockerId: 'gv1' }, { blockedId: 'gv1' }] },
        });
    });

    describe('Module 14A — Course-aware feed prioritization', () => {
        interface SeedPost {
            id: string;
            ownerId: string;
            courseId: string | null;
            exerciseId: string | null;
            content: string;
            media: string[];
            likeIds: string[];
            createdAt: Date;
            owner: { id: string; username: string; avatar: string | null; role: string; status: string };
            _count: { comments: number };
        }

        function matchesWhere(post: SeedPost, where: any): boolean {
            if (!where) return true;
            if (where.ownerId?.notIn && where.ownerId.notIn.includes(post.ownerId)) return false;
            if (where.ownerId?.in && !where.ownerId.in.includes(post.ownerId)) return false;
            if (where.courseId?.in && (!post.courseId || !where.courseId.in.includes(post.courseId))) {
                return false;
            }
            if (
                where.exerciseId?.in &&
                (!post.exerciseId || !where.exerciseId.in.includes(post.exerciseId))
            ) {
                return false;
            }
            if (where.exerciseId === null && post.exerciseId !== null) return false;
            if (where.OR && !where.OR.some((clause: any) => matchesWhere(post, clause))) return false;
            if (where.AND && !where.AND.every((clause: any) => matchesWhere(post, clause))) return false;
            if (where.NOT && matchesWhere(post, where.NOT)) return false;
            return true;
        }

        function setupInMemoryFeed(allPosts: SeedPost[], enrolledTeacherIds: string[], blocks: Array<{ blockerId: string; blockedId: string }> = []) {
            jest.spyOn(prisma.block, 'findMany').mockResolvedValue(blocks as any);
            jest.spyOn(prisma.enrollment, 'findMany').mockResolvedValue(
                enrolledTeacherIds.map((teacherId) => ({ teacherId })) as any,
            );
            jest.spyOn(prisma.post, 'count').mockImplementation((args?: any) => {
                return Promise.resolve(allPosts.filter((p) => matchesWhere(p, args?.where)).length) as any;
            });
            jest.spyOn(prisma.post, 'findMany').mockImplementation((args?: any) => {
                let filtered = allPosts.filter((p) => matchesWhere(p, args?.where));
                if (args?.orderBy?.createdAt === 'desc') {
                    filtered = [...filtered].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
                }
                const skip = args?.skip ?? 0;
                const take = args?.take ?? filtered.length;
                return Promise.resolve(filtered.slice(skip, skip + take)) as any;
            });
        }

        const studentViewer = { id: 'hv-viewer', token: 'hv_tok', status: 'ACTIVE', role: 'HV' };
        const teacherEnrolled = { id: 'gv-enrolled', username: 'Enrolled Coach', avatar: null, role: 'GV', status: 'ACTIVE' };
        const teacherOther = { id: 'gv-other', username: 'Other Coach', avatar: null, role: 'GV', status: 'ACTIVE' };
        const peerStudent = { id: 'hv-peer', username: 'Peer Student', avatar: null, role: 'HV', status: 'ACTIVE' };
        const blockedByViewer = { id: 'hv-blocked-1', username: 'Blocked1', avatar: null, role: 'HV', status: 'ACTIVE' };
        const blockedViewer = { id: 'hv-blocked-2', username: 'Blocked2', avatar: null, role: 'HV', status: 'ACTIVE' };

        const t = (minsAgo: number) => new Date(Date.UTC(2026, 11, 16, 12, 0 - minsAgo));

        const dataset: SeedPost[] = [
            // Enrolled teacher reference (older than discovery posts, must still rank in prioritized group)
            {
                id: 'ref-enrolled',
                ownerId: 'gv-enrolled',
                courseId: 'gv-enrolled',
                exerciseId: null,
                content: 'Enrolled reference lesson',
                media: ['ref.mp4'],
                likeIds: [],
                createdAt: t(50),
                owner: teacherEnrolled,
                _count: { comments: 0 },
            },
            // Student submission in enrolled course (newer, authored by peerStudent)
            {
                id: 'sub-enrolled',
                ownerId: 'hv-peer',
                courseId: 'gv-enrolled',
                exerciseId: 'ref-enrolled',
                content: 'Peer submission in enrolled course',
                media: ['sub.mp4'],
                likeIds: [],
                createdAt: t(30),
                owner: peerStudent,
                _count: { comments: 1 },
            },
            // Legacy student submission with courseId=null but exerciseId='ref-enrolled'
            {
                id: 'sub-legacy',
                ownerId: 'hv-peer',
                courseId: null,
                exerciseId: 'ref-enrolled',
                content: 'Legacy submission linked via exerciseId only',
                media: ['legacy.mp4'],
                likeIds: [],
                createdAt: t(40),
                owner: peerStudent,
                _count: { comments: 0 },
            },
            // Unenrolled teacher post with fake hashtag in caption (must NOT be promoted)
            {
                id: 'ref-unenrolled',
                ownerId: 'gv-other',
                courseId: 'gv-other',
                exerciseId: null,
                content: '#course_gv-enrolled Unenrolled lesson with spoofed hashtag',
                media: ['other.mp4'],
                likeIds: [],
                createdAt: t(5),
                owner: teacherOther,
                _count: { comments: 0 },
            },
            // Unenrolled student submission
            {
                id: 'sub-unenrolled',
                ownerId: 'hv-peer',
                courseId: 'gv-other',
                exerciseId: 'ref-unenrolled',
                content: 'Submission in unenrolled course',
                media: ['other-sub.mp4'],
                likeIds: [],
                createdAt: t(10),
                owner: peerStudent,
                _count: { comments: 0 },
            },
            // Blocked in both directions (must be excluded everywhere)
            {
                id: 'post-blocked-by-viewer',
                ownerId: 'hv-blocked-1',
                courseId: 'gv-enrolled',
                exerciseId: 'ref-enrolled',
                content: 'Hidden blocked 1',
                media: ['b1.mp4'],
                likeIds: [],
                createdAt: t(1),
                owner: blockedByViewer,
                _count: { comments: 0 },
            },
            {
                id: 'post-blocked-viewer',
                ownerId: 'hv-blocked-2',
                courseId: 'gv-enrolled',
                exerciseId: 'ref-enrolled',
                content: 'Hidden blocked 2',
                media: ['b2.mp4'],
                likeIds: [],
                createdAt: t(2),
                owner: blockedViewer,
                _count: { comments: 0 },
            },
        ];

        it('prioritizes enrolled teacher refs, enrolled student submissions, and legacy exerciseId submissions over newer unenrolled posts, while excluding bilateral blocks', async () => {
            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(studentViewer as unknown as User);
            setupInMemoryFeed(dataset, ['gv-enrolled'], [
                { blockerId: 'hv-viewer', blockedId: 'hv-blocked-1' },
                { blockerId: 'hv-blocked-2', blockedId: 'hv-viewer' },
            ]);

            const res = await service.getListPosts('hv_tok', '0', undefined, '0', '10');
            const ids = res.posts.map((p) => p.post_id);

            // First 3 are enrolled course posts ordered by recency: sub-enrolled (30m), sub-legacy (40m), ref-enrolled (50m)
            expect(ids.slice(0, 3)).toEqual(['sub-enrolled', 'sub-legacy', 'ref-enrolled']);
            // Next 2 are discovery (unenrolled) posts, never including blocked users
            expect(new Set(ids.slice(3))).toEqual(new Set(['ref-unenrolled', 'sub-unenrolled']));
            expect(ids).not.toContain('post-blocked-by-viewer');
            expect(ids).not.toContain('post-blocked-viewer');
        });

        it('paginates stably across multiple pages without duplicate or missing posts', async () => {
            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(studentViewer as unknown as User);
            setupInMemoryFeed(dataset, ['gv-enrolled'], [
                { blockerId: 'hv-viewer', blockedId: 'hv-blocked-1' },
                { blockerId: 'hv-blocked-2', blockedId: 'hv-viewer' },
            ]);

            const p0 = await service.getListPosts('hv_tok', '0', undefined, '0', '2');
            const p1 = await service.getListPosts('hv_tok', '0', undefined, '1', '2');
            const p2 = await service.getListPosts('hv_tok', '0', undefined, '2', '2');

            const allReturned = [...p0.posts, ...p1.posts, ...p2.posts].map((p) => p.post_id);
            expect(allReturned).toHaveLength(5);
            expect(new Set(allReturned).size).toBe(5);
            expect(p0.posts.map((p) => p.post_id)).toEqual(['sub-enrolled', 'sub-legacy']);
            expect(p1.posts[0].post_id).toBe('ref-enrolled');
        });

        it('returns discovery feed cleanly when student has no enrolled courses', async () => {
            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(studentViewer as unknown as User);
            setupInMemoryFeed(dataset, [], []);

            const res = await service.getListPosts('hv_tok', '0', undefined, '0', '10');
            expect(res.posts).toHaveLength(dataset.length);
            expect(new Set(res.posts.map((p) => p.post_id))).toEqual(new Set(dataset.map((p) => p.id)));
        });
    });
});
