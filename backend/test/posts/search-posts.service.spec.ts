import { EventsGateway } from '../../src/events/events.gateway.ts';
import { SearchService } from '../../src/search/search.service.ts';
import { Test, TestingModule } from '@nestjs/testing';
import { PostsService } from '../../src/posts/posts.service.ts';
import { PrismaService } from '../../src/prisma/prisma.service.ts';
import { ResponseCode } from '../../src/enums/response-code.enum.ts';
import { Post, User, Block } from '@prisma/client';
import { MediaService } from '../../src/posts/media.service';

describe('PostsService - searchPosts', () => {
    let service: PostsService;
    let prisma: PrismaService;

    const mockToken = 'valid_token';
    const mockKeyword = 'nest';

    const userA = { id: 'userA', token: mockToken, status: 'ACTIVE', role: 'HV' };
    const userB = { id: 'userB', token: 'token_B', status: 'ACTIVE', role: 'HV' };

    const makePost = (id: string, ownerId: string, content: string) => ({
        id,
        content,
        media: ['video.mp4'],
        createdAt: new Date(),
        likeIds: [],
        isLocked: false,
        leftVideo: null,
        rightVideo: null,
        leftVideoThumb: null,
        rightVideoThumb: null,
        ownerId,
        owner: { id: ownerId, username: `user_${ownerId}`, status: 'ACTIVE', role: 'HV' },
        _count: { comments: 0 },
    });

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
                            findMany: jest.fn(),
                        },
                        post: {
                            findMany: jest.fn(),
                            findUnique: jest.fn(),
                        },
                        block: {
                            findFirst: jest.fn(),
                            findMany: jest.fn(),
                        },
                        searchHistory: {
                            create: jest.fn(),
                        },
                    },
                },
                {
                    provide: MediaService,
                    useValue: {
                        uploadFile: jest.fn(),
                        getProxiedUrl: jest.fn((url: string) => url),
                        getVideoResponse: jest.fn(),
                    },
                },
            ],
        }).compile();

        service = module.get<PostsService>(PostsService);
        prisma = module.get<PrismaService>(PrismaService);

        jest.spyOn(prisma.block, 'findMany').mockResolvedValue([]);
        jest.spyOn(prisma.block, 'findFirst').mockResolvedValue(null);
        jest.spyOn(prisma.searchHistory, 'create').mockResolvedValue({} as any);
        jest.spyOn(prisma.user, 'findMany').mockResolvedValue([]);
    });

    it('[TC1] should return posts when parameters are valid', async () => {
        const mockPost = makePost('post1', userB.id, 'NestJS is great');

        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(userA as unknown as User);
        jest.spyOn(prisma.post, 'findMany').mockResolvedValue([mockPost] as unknown as Post[]);

        const result = await service.searchPosts(
            mockToken,
            mockKeyword,
            undefined,
            undefined,
            undefined,
            undefined,
            '0',
            '10',
        );

        expect(result.posts).toHaveLength(1);
    });

    it('[TC2] should throw TOKEN_INVALID when token is wrong', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(null);

        await expect(
            service.searchPosts(
                'wrong_token',
                mockKeyword,
                undefined,
                undefined,
                undefined,
                undefined,
                '0',
                '10',
            ),
        ).rejects.toMatchObject({ code: ResponseCode.TOKEN_INVALID });
    });

    it('[TC3] should throw NO_DATA when no results found', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(userA as unknown as User);
        jest.spyOn(prisma.post, 'findMany').mockResolvedValue([]);

        await expect(
            service.searchPosts(
                mockToken,
                'randomkeyword',
                undefined,
                undefined,
                undefined,
                undefined,
                '0',
                '10',
            ),
        ).rejects.toMatchObject({ code: ResponseCode.NO_DATA });
    });

    it('[TC4] should throw ACCOUNT_LOCKED when requester is banned', async () => {
        const lockedUser = { ...userA, status: 'LOCKED' };
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(lockedUser as unknown as User);

        await expect(
            service.searchPosts(
                mockToken,
                mockKeyword,
                undefined,
                undefined,
                undefined,
                undefined,
                '0',
                '10',
            ),
        ).rejects.toMatchObject({ code: ResponseCode.ACCOUNT_LOCKED });
    });

    it('[TC6] should throw INVALID_PARAMETER_VALUE when keyword is empty', async () => {
        await expect(
            service.searchPosts(
                mockToken,
                '',
                undefined,
                undefined,
                undefined,
                undefined,
                '0',
                '10',
            ),
        ).rejects.toMatchObject({ code: ResponseCode.INVALID_PARAMETER_VALUE });
    });

    it('[TC13] should throw INVALID_PARAMETER_VALUE when index is negative', async () => {
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(userA as unknown as User);

        await expect(
            service.searchPosts(
                mockToken,
                mockKeyword,
                undefined,
                undefined,
                undefined,
                undefined,
                '-1',
                '10',
            ),
        ).rejects.toMatchObject({ code: ResponseCode.INVALID_PARAMETER_VALUE });
    });

    it('[TC_BLOCK_OLD] should pass notIn blockedIds to query when user has blocks', async () => {
        const blocks = [{ blockerId: userA.id, blockedId: 'blocked_user' }];
        const mockPost = makePost('post1', userB.id, 'NestJS is great');

        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(userA as unknown as User);
        jest.spyOn(prisma.block, 'findMany').mockResolvedValue(blocks as unknown as Block[]);
        const findManySpy = jest
            .spyOn(prisma.post, 'findMany')
            .mockResolvedValue([mockPost] as unknown as Post[]);

        await service.searchPosts(
            mockToken,
            mockKeyword,
            undefined,
            undefined,
            undefined,
            undefined,
            '0',
            '10',
        );

        expect(findManySpy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    content: { contains: mockKeyword, mode: 'insensitive' },
                    ownerId: { notIn: ['blocked_user'] },
                }),
            }),
        );
    });

    // ─── New test cases ───────────────────────────────────────────────────────

    it('[TC_SEARCH_1] user A finds posts of user B when there is no block', async () => {
        const postByB = makePost('post_b', userB.id, 'NestJS tutorial');

        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(userA as unknown as User);
        jest.spyOn(prisma.block, 'findMany').mockResolvedValue([]);
        jest.spyOn(prisma.block, 'findFirst').mockResolvedValue(null);
        jest.spyOn(prisma.post, 'findMany').mockResolvedValue([postByB] as unknown as Post[]);

        const result = await service.searchPosts(
            mockToken,
            'NestJS',
            undefined,
            undefined,
            undefined,
            '0',
            '10',
        );

        expect(result.posts).toHaveLength(1);
        expect(result.posts[0]!.author.id).toBe(userB.id);
    });

    it('[TC_SEARCH_2] user A cannot find posts of user B when A blocked B', async () => {
        const blocks = [{ blockerId: userA.id, blockedId: userB.id }];

        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(userA as unknown as User);
        jest.spyOn(prisma.block, 'findMany').mockResolvedValue(blocks as unknown as Block[]);
        const findManySpy = jest.spyOn(prisma.post, 'findMany').mockResolvedValue([]);

        await expect(
            service.searchPosts(
                mockToken,
                'NestJS',
                undefined,
                undefined,
                undefined,
                undefined,
                '0',
                '10',
            ),
        ).rejects.toMatchObject({ code: ResponseCode.NO_DATA });

        expect(findManySpy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    ownerId: { notIn: [userB.id] },
                }),
            }),
        );
    });

    it('[TC_SEARCH_3] user A cannot find posts of user B when B blocked A', async () => {
        const blocks = [{ blockerId: userB.id, blockedId: userA.id }];

        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(userA as unknown as User);
        jest.spyOn(prisma.block, 'findMany').mockResolvedValue(blocks as unknown as Block[]);
        const findManySpy = jest.spyOn(prisma.post, 'findMany').mockResolvedValue([]);

        await expect(
            service.searchPosts(
                mockToken,
                'NestJS',
                undefined,
                undefined,
                undefined,
                undefined,
                '0',
                '10',
            ),
        ).rejects.toMatchObject({ code: ResponseCode.NO_DATA });

        expect(findManySpy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    ownerId: { notIn: [userB.id] },
                }),
            }),
        );
    });

    it('[Slide31] matches multi-word keywords regardless of word order', async () => {
        const swanPost = makePost('post_swan', userB.id, 'Bài múa Hồ Thiên Nga cơ bản');
        jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(userA as unknown as User);
        const findManySpy = jest
            .spyOn(prisma.post, 'findMany')
            .mockResolvedValue([swanPost] as unknown as Post[]);

        const res = await service.searchPosts(
            mockToken,
            'Nga thiên hồ múa',
            undefined,
            undefined,
            undefined,
            undefined,
            '0',
            '10',
        );

        expect(res.posts).toHaveLength(1);
        expect(findManySpy).toHaveBeenCalledWith(
            expect.objectContaining({
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                where: expect.objectContaining({
                    AND: [
                        { content: { contains: 'nga', mode: 'insensitive' } },
                        { content: { contains: 'thiên', mode: 'insensitive' } },
                        { content: { contains: 'hồ', mode: 'insensitive' } },
                        { content: { contains: 'múa', mode: 'insensitive' } },
                    ],
                }),
            }),
        );
    });

    describe('Module 14B — Order-independent search & ES/fallback consistency', () => {
        function matchesSearchWhere(
            post: { id: string; ownerId: string; content: string; hashtags?: string[] },
            where: any,
        ): boolean {
            if (!where) return true;
            if (where.ownerId?.notIn && where.ownerId.notIn.includes(post.ownerId)) return false;
            if (where.content?.contains) {
                if (!post.content.toLowerCase().includes(String(where.content.contains).toLowerCase())) {
                    return false;
                }
            }
            if (where.hashtags?.hasEvery) {
                const tags = new Set((post.hashtags || []).map((t) => t.toLowerCase()));
                if (!where.hashtags.hasEvery.every((t: string) => tags.has(t.toLowerCase()))) {
                    return false;
                }
            }
            if (where.AND && !where.AND.every((c: any) => matchesSearchWhere(post, c))) {
                return false;
            }
            return true;
        }

        it('matches "Nga thiên hồ múa" to "Bài múa Hồ Thiên Nga", excludes partial-token false positives, and normalizes case/whitespace', async () => {
            const corpus = [
                { ...makePost('p_swan', userB.id, 'Bài múa Hồ Thiên Nga cơ bản'), hashtags: ['#ballet'] },
                { ...makePost('p_partial', userB.id, 'Bài múa Sen'), hashtags: ['#folk'] },
                { ...makePost('p_blocked', 'blocked_user', 'Bài múa Hồ Thiên Nga'), hashtags: ['#ballet'] },
            ];

            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(userA as unknown as User);
            jest.spyOn(prisma.block, 'findMany').mockResolvedValue([
                { blockerId: userA.id, blockedId: 'blocked_user' } as any,
            ]);
            jest.spyOn(prisma.post, 'findMany').mockImplementation((args?: any) => {
                return Promise.resolve(corpus.filter((p) => matchesSearchWhere(p, args?.where))) as any;
            });

            const res1 = await service.searchPosts(
                mockToken,
                '  Nga   THIÊN  hồ   múa  ',
                undefined,
                undefined,
                undefined,
                undefined,
                '0',
                '10',
            );
            const res2 = await service.searchPosts(
                mockToken,
                'múa hồ thiên nga',
                undefined,
                undefined,
                undefined,
                undefined,
                '0',
                '10',
            );

            expect(res1.posts.map((p) => p.post_id)).toEqual(['p_swan']);
            expect(res2.posts.map((p) => p.post_id)).toEqual(['p_swan']);
        });

        it('supports hashtag search with AND semantics and excludes blocked users', async () => {
            const corpus = [
                { ...makePost('p_tag_match', userB.id, '#course_1 #ex_swan Swan'), hashtags: ['#course_1', '#ex_swan'] },
                { ...makePost('p_tag_partial', userB.id, '#course_1 Other'), hashtags: ['#course_1'] },
            ];

            jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(userA as unknown as User);
            jest.spyOn(prisma.post, 'findMany').mockImplementation((args?: any) => {
                return Promise.resolve(corpus.filter((p) => matchesSearchWhere(p, args?.where))) as any;
            });

            const res = await service.searchPosts(
                mockToken,
                '#COURSE_1  #ex_swan',
                undefined,
                undefined,
                undefined,
                undefined,
                '0',
                '10',
            );

            expect(res.posts.map((p) => p.post_id)).toEqual(['p_tag_match']);
        });

        it('constructs Elasticsearch multi_match query with operator: "and" and normalized tokens', async () => {
            const esMock = {
                search: jest.fn().mockResolvedValue({
                    hits: { hits: [{ _id: 'p_swan', _source: { content: 'Bài múa Hồ Thiên Nga' } }] },
                }),
            };
            const configMock = {
                get: jest.fn((key: string) => (key === 'ELASTICSEARCH_ENABLED' ? 'true' : undefined)),
            };
            const realSearchService = new SearchService(
                esMock as any,
                prisma,
                configMock as any,
            );

            const hits = await realSearchService.searchPosts('  Nga   THIÊN  hồ  múa  ');
            expect(hits).toHaveLength(1);
            expect(esMock.search).toHaveBeenCalledWith(
                expect.objectContaining({
                    index: 'posts',
                    query: {
                        bool: {
                            must: [
                                {
                                    multi_match: {
                                        query: 'nga thiên hồ múa',
                                        fields: ['content'],
                                        operator: 'and',
                                    },
                                },
                            ],
                        },
                    },
                }),
            );

            await realSearchService.searchPosts('', ['#COURSE_1', '#ex_swan']);
            expect(esMock.search).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    query: {
                        bool: {
                            must: [
                                { term: { 'hashtags.keyword': '#course_1' } },
                                { term: { 'hashtags.keyword': '#ex_swan' } },
                            ],
                        },
                    },
                }),
            );
        });
    });
});
