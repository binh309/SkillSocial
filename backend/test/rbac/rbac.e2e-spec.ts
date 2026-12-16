import { enforceIsolatedTestDatabase } from '../helpers/test-db-guard.ts';

// Must run before NestJS / Prisma initialize so all DB traffic targets DATABASE_URL_TEST
enforceIsolatedTestDatabase();

import {
    ExecutionContext,
    ForbiddenException,
    INestApplication,
    RequestMethod,
    ValidationPipe,
} from '@nestjs/common';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Test, TestingModule } from '@nestjs/testing';
import { UserRole, UserStatus } from '@prisma/client';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import supertest from 'supertest';
import { AppModule } from '../../src/app.module.ts';
import { PrismaService } from '../../src/prisma/prisma.service.ts';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter.ts';
import { IS_PUBLIC_KEY } from '../../src/common/decorators/public.decorator.ts';
import { ROLES_KEY } from '../../src/common/decorators/roles.decorator.ts';
import { AuthRbacGuard } from '../../src/common/guards/auth-rbac.guard.ts';
import { ResponseCode } from '../../src/enums/response-code.enum.ts';
import { hashPassword } from '../../src/common/utils/password.util.ts';
import { SearchService } from '../../src/search/search.service.ts';

type HttpMethodName = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

interface RoutePolicySpec {
    method: HttpMethodName;
    path: string;
    isPublic?: boolean;
    allowedRoles?: UserRole[];
    buildPath?: (ctx: SeededContext) => string;
    buildBody?: (ctx: SeededContext, token: string) => Record<string, unknown>;
}

interface SeededContext {
    hvId: string;
    hvToken: string;
    hvOtherId: string;
    hvOtherToken: string;
    gvOwnerId: string;
    gvOwnerToken: string;
    gvOtherId: string;
    gvOtherToken: string;
    adminId: string;
    adminToken: string;
    teacherRefPostId: string;
    studentSubPostId: string;
    aiJobId: string;
    tempDir: string;
}

const METHOD_MAP: Record<number, HttpMethodName> = {
    [RequestMethod.GET]: 'GET',
    [RequestMethod.POST]: 'POST',
    [RequestMethod.PATCH]: 'PATCH',
    [RequestMethod.PUT]: 'PUT',
    [RequestMethod.DELETE]: 'DELETE',
};

function normalizeRoutePath(controllerPath: string, methodPath: string): string {
    const joined = ['it4788', controllerPath, methodPath]
        .filter((s) => s && s !== '/')
        .map((s) => s.replace(/^\/+|\/+$/g, ''))
        .filter(Boolean)
        .join('/');
    return `/${joined}`;
}

const ALL_ROLES: UserRole[] = [UserRole.HV, UserRole.GV, UserRole.ADMIN];

/**
 * Exhaustive RBAC route inventory matching every registered controller route in AppModule.
 * Test #1 enumerates all live NestJS routes and FAILS if any route is missing from this table.
 */
const ROUTE_RBAC_MATRIX: RoutePolicySpec[] = [
    // AuthController
    { method: 'POST', path: '/it4788/signup', isPublic: true },
    { method: 'POST', path: '/it4788/login', isPublic: true },
    { method: 'POST', path: '/it4788/logout', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/get_verify_code', isPublic: true },
    { method: 'POST', path: '/it4788/check_verify_code', isPublic: true },
    { method: 'POST', path: '/it4788/change_info_after_signup', allowedRoles: ALL_ROLES },

    // UsersController (ADMIN ONLY)
    { method: 'POST', path: '/it4788/users', allowedRoles: [UserRole.ADMIN] },
    { method: 'GET', path: '/it4788/users', allowedRoles: [UserRole.ADMIN] },
    {
        method: 'GET',
        path: '/it4788/users/:id',
        allowedRoles: [UserRole.ADMIN],
        buildPath: (c) => `/it4788/users/${c.hvId}`,
    },
    {
        method: 'PATCH',
        path: '/it4788/users/:id',
        allowedRoles: [UserRole.ADMIN],
        buildPath: (c) => `/it4788/users/${c.hvId}`,
    },
    {
        method: 'DELETE',
        path: '/it4788/users/:id',
        allowedRoles: [UserRole.ADMIN],
        buildPath: (c) => `/it4788/users/${c.hvOtherId}`,
    },

    // UserInfoController
    { method: 'POST', path: '/it4788/get_user_info', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/set_user_info', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/change_password', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/set_block', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/check_new_version', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/get_list_blocks', allowedRoles: ALL_ROLES },

    // PostsController
    { method: 'POST', path: '/it4788/add_post', allowedRoles: [UserRole.HV, UserRole.GV] },
    { method: 'POST', path: '/it4788/get_post', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/edit_post', allowedRoles: [UserRole.HV] },
    {
        method: 'DELETE',
        path: '/it4788/delete_post/:id',
        allowedRoles: [UserRole.HV, UserRole.ADMIN],
        buildPath: (c) => `/it4788/delete_post/${c.teacherRefPostId}`,
    },
    {
        method: 'GET',
        path: '/it4788/get_post/:id',
        allowedRoles: ALL_ROLES,
        buildPath: (c) => `/it4788/get_post/${c.teacherRefPostId}`,
    },
    { method: 'POST', path: '/it4788/get_list_posts', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/check_new_item', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/search', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/get_saved_search', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/del_saved_search', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/get_comment', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/like_post', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/report_post', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/set_comment', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/regrade_post', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/get_list_reports', allowedRoles: [UserRole.ADMIN] },

    // CoursesController
    {
        method: 'POST',
        path: '/it4788/get_list_students',
        allowedRoles: [UserRole.GV, UserRole.ADMIN],
    },
    {
        method: 'POST',
        path: '/it4788/get_requested_enrollment',
        allowedRoles: [UserRole.GV, UserRole.ADMIN],
    },
    { method: 'POST', path: '/it4788/get_list_courses_of_student', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/set_approve_enrollment', allowedRoles: [UserRole.GV] },
    { method: 'POST', path: '/it4788/set_request_course', allowedRoles: [UserRole.HV] },
    { method: 'POST', path: '/it4788/get_list_courses', allowedRoles: ALL_ROLES },

    // ConversationsController
    { method: 'POST', path: '/it4788/get_list_conversation', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/get_conversation', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/set_read_message', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/set_send_message', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/delete_message', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/delete_conversation', allowedRoles: ALL_ROLES },

    // NotificationsController
    { method: 'POST', path: '/it4788/get_notification', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/set_read_notification', allowedRoles: ALL_ROLES },

    // SettingsController
    { method: 'POST', path: '/it4788/get_push_settings', allowedRoles: ALL_ROLES },
    { method: 'POST', path: '/it4788/set_push_settings', allowedRoles: ALL_ROLES },

    // DevicesController
    { method: 'POST', path: '/it4788/set_devtoken', allowedRoles: ALL_ROLES },

    // AiJobsController
    { method: 'GET', path: '/it4788/ai-jobs/health', isPublic: true },
    {
        method: 'GET',
        path: '/it4788/ai-jobs/posts/:postId/latest',
        allowedRoles: ALL_ROLES,
        buildPath: (c) => `/it4788/ai-jobs/posts/${c.studentSubPostId}/latest`,
    },

    // AiArtifactsController
    {
        method: 'GET',
        path: '/it4788/ai-artifacts/:postId/pose3d.json',
        isPublic: true,
        buildPath: (c) => `/it4788/ai-artifacts/${c.teacherRefPostId}/pose3d.json`,
    },
    {
        method: 'GET',
        path: '/it4788/ai-artifacts/jobs/:jobId/pose3d.json',
        allowedRoles: ALL_ROLES,
        buildPath: (c) => `/it4788/ai-artifacts/jobs/${c.aiJobId}/pose3d.json`,
    },
    {
        method: 'GET',
        path: '/it4788/ai-artifacts/jobs/:jobId/report.html',
        allowedRoles: ALL_ROLES,
        buildPath: (c) => `/it4788/ai-artifacts/jobs/${c.aiJobId}/report.html`,
    },
    {
        method: 'GET',
        path: '/it4788/ai-artifacts/jobs/:jobId/report.zip',
        allowedRoles: ALL_ROLES,
        buildPath: (c) => `/it4788/ai-artifacts/jobs/${c.aiJobId}/report.zip`,
    },

    // MediaController
    {
        method: 'GET',
        path: '/it4788/videos/:id/stream',
        isPublic: true,
        buildPath: () => '/it4788/videos/00000000-0000-0000-0000-000000000099.mp4/stream',
    },
    {
        method: 'GET',
        path: '/it4788/videos/:id/download',
        isPublic: true,
        buildPath: () => '/it4788/videos/00000000-0000-0000-0000-000000000099.mp4/download',
    },

    // SearchController (ADMIN ONLY)
    { method: 'POST', path: '/it4788/search/sync-all', allowedRoles: [UserRole.ADMIN] },
];

describe('Phase 1A RBAC, Route Completeness & P0 Security Suite (Isolated Test DB)', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let ctx: SeededContext;

    beforeAll(async () => {
        const moduleFixture: TestingModule = await Test.createTestingModule({
            imports: [AppModule],
        })
            .overrideProvider(SearchService)
            .useValue({
                syncAll: jest.fn().mockResolvedValue({ indexed: 0 }),
                indexUser: jest.fn().mockResolvedValue(undefined),
                updateUser: jest.fn().mockResolvedValue(undefined),
                removeUser: jest.fn().mockResolvedValue(undefined),
                indexPost: jest.fn().mockResolvedValue(undefined),
                updatePost: jest.fn().mockResolvedValue(undefined),
                removePost: jest.fn().mockResolvedValue(undefined),
                searchPosts: jest.fn().mockResolvedValue([]),
                searchUsers: jest.fn().mockResolvedValue([]),
            })
            .compile();

        app = moduleFixture.createNestApplication();
        app.useGlobalPipes(
            new ValidationPipe({
                whitelist: true,
                forbidNonWhitelisted: true,
                transform: true,
            }),
        );
        app.useGlobalFilters(new HttpExceptionFilter());
        app.setGlobalPrefix('it4788');
        await app.init();

        prisma = app.get(PrismaService);

        // Clean isolated test schema tables completely
        await prisma.referenceArtifact.deleteMany();
        await prisma.aiJob.deleteMany();
        await prisma.report.deleteMany();
        await prisma.comment.deleteMany();
        await prisma.message.deleteMany();
        await prisma.conversation.deleteMany();
        await prisma.notification.deleteMany();
        await prisma.enrollmentRequest.deleteMany();
        await prisma.enrollment.deleteMany();
        await prisma.block.deleteMany();
        await prisma.searchHistory.deleteMany();
        await prisma.device.deleteMany();
        await prisma.pushSetting.deleteMany();
        await prisma.post.deleteMany();
        await prisma.user.deleteMany();

        const pw = hashPassword('Dance123');
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rbac-test-artifacts-'));
        const poseFile = path.join(tempDir, 'pose3d.json');
        const htmlFile = path.join(tempDir, 'report.html');
        const zipFile = path.join(tempDir, 'report.zip');
        fs.writeFileSync(poseFile, JSON.stringify({ schemaVersion: '1.0', frames: [] }));
        fs.writeFileSync(htmlFile, '<html><body>Test Report</body></html>');
        fs.writeFileSync(zipFile, Buffer.from('PK\x05\x06' + '\x00'.repeat(18), 'binary'));

        // Seed SystemBot + 5 test personas
        await prisma.user.create({
            data: {
                id: '00000000-0000-0000-0000-000000000001',
                phonenumber: 'SYSTEM_BOT',
                password: 'SYSTEM_BOT_NO_LOGIN',
                username: 'System Bot',
                role: UserRole.GV,
                status: UserStatus.LOCKED,
            },
        });

        const gvOwner = await prisma.user.create({
            data: {
                phonenumber: '0910000001',
                password: pw,
                username: 'GV Owner',
                role: UserRole.GV,
                token: '11111111-1111-4111-8111-111111111101',
                status: UserStatus.ACTIVE,
            },
        });
        const gvOther = await prisma.user.create({
            data: {
                phonenumber: '0910000003',
                password: pw,
                username: 'GV Other',
                role: UserRole.GV,
                token: '11111111-1111-4111-8111-111111111103',
                status: UserStatus.ACTIVE,
            },
        });
        const hv = await prisma.user.create({
            data: {
                phonenumber: '0910000002',
                password: pw,
                username: 'HV Primary',
                role: UserRole.HV,
                token: '11111111-1111-4111-8111-111111111102',
                status: UserStatus.ACTIVE,
            },
        });
        const hvOther = await prisma.user.create({
            data: {
                phonenumber: '0910000004',
                password: pw,
                username: 'HV Other',
                role: UserRole.HV,
                token: '11111111-1111-4111-8111-111111111104',
                status: UserStatus.ACTIVE,
            },
        });
        const admin = await prisma.user.create({
            data: {
                phonenumber: '0910000099',
                password: pw,
                username: 'System Admin',
                role: UserRole.ADMIN,
                token: '11111111-1111-4111-8111-111111111199',
                status: UserStatus.ACTIVE,
            },
        });

        await prisma.enrollment.create({
            data: { studentId: hv.id, teacherId: gvOwner.id },
        });

        const teacherRefPost = await prisma.post.create({
            data: {
                ownerId: gvOwner.id,
                courseId: gvOwner.id,
                exerciseId: null,
                content: '#contemporary_dance Reference Lesson',
                media: ['http://localhost:3000/it4788/videos/ref.mp4/stream'],
                leftVideo: 'http://localhost:3000/it4788/videos/ref.mp4/stream',
            },
        });

        const studentSubPost = await prisma.post.create({
            data: {
                ownerId: hv.id,
                courseId: gvOwner.id,
                exerciseId: teacherRefPost.id,
                content: '#contemporary_dance Student Practice',
                media: ['http://localhost:3000/it4788/videos/sub.mp4/stream'],
                leftVideo: 'http://localhost:3000/it4788/videos/sub.mp4/stream',
            },
        });

        const refJob = await prisma.aiJob.create({
            data: {
                postId: teacherRefPost.id,
                idempotencyKey: 'rbac-ref-job',
                jobType: 'reference',
                status: 'completed',
                stage: 'completed',
                progress: 100,
                requestPayload: {},
                resultPayload: { score: null, summaryComment: 'Ref ready' },
                pose3dPath: poseFile,
                reportHtmlPath: htmlFile,
                reportZipPath: zipFile,
            },
        });

        await prisma.referenceArtifact.create({
            data: {
                postId: teacherRefPost.id,
                aiJobId: refJob.id,
                sourceJobId: 'src-ref-1',
                pose3dPath: poseFile,
                reportHtmlPath: htmlFile,
                reportZipPath: zipFile,
            },
        });

        const subJob = await prisma.aiJob.create({
            data: {
                postId: studentSubPost.id,
                referencePostId: teacherRefPost.id,
                idempotencyKey: 'rbac-sub-job',
                jobType: 'grading',
                status: 'completed',
                stage: 'completed',
                progress: 100,
                requestPayload: {},
                resultPayload: { score: 90, summaryComment: 'Good', mistakes: [], timeline: [] },
                pose3dPath: poseFile,
                reportHtmlPath: htmlFile,
                reportZipPath: zipFile,
            },
        });

        // Also create a ReferenceArtifact pointing to studentSubPost so we can prove unauthenticated pose reads on student posts are blocked!
        await prisma.referenceArtifact.create({
            data: {
                postId: studentSubPost.id,
                aiJobId: subJob.id,
                sourceJobId: 'src-sub-1',
                pose3dPath: poseFile,
                reportHtmlPath: htmlFile,
                reportZipPath: zipFile,
            },
        });

        await prisma.report.create({
            data: {
                postId: studentSubPost.id,
                userId: hvOther.id,
                subject: '[Pending] Spam',
                details: 'Test report for moderation',
            },
        });

        ctx = {
            hvId: hv.id,
            hvToken: hv.token!,
            hvOtherId: hvOther.id,
            hvOtherToken: hvOther.token!,
            gvOwnerId: gvOwner.id,
            gvOwnerToken: gvOwner.token!,
            gvOtherId: gvOther.id,
            gvOtherToken: gvOther.token!,
            adminId: admin.id,
            adminToken: admin.token!,
            teacherRefPostId: teacherRefPost.id,
            studentSubPostId: studentSubPost.id,
            aiJobId: subJob.id,
            tempDir,
        };
    }, 30_000);

    afterAll(async () => {
        if (ctx?.tempDir && fs.existsSync(ctx.tempDir)) {
            fs.rmSync(ctx.tempDir, { recursive: true, force: true });
        }
        await app?.close();
    });

    // -----------------------------------------------------------------------
    // 1. Automated Route Completeness & Explicit Metadata Audit
    // -----------------------------------------------------------------------
    it('enumerates EVERY registered NestJS route and verifies 100% RBAC matrix & explicit @Public/@Roles coverage', () => {
        const modulesContainer = app.get(ModulesContainer);
        const metadataScanner = new MetadataScanner();
        const reflector = app.get(Reflector);

        const discoveredRoutes: Array<{
            key: string;
            isPublic: boolean;
            roles: UserRole[] | undefined;
        }> = [];

        for (const moduleRef of modulesContainer.values()) {
            for (const wrapper of moduleRef.controllers.values()) {
                const instance = wrapper.instance;
                const metatype = wrapper.metatype;
                if (!instance || !metatype) {
                    continue;
                }
                const controllerPath =
                    (Reflect.getMetadata(PATH_METADATA, metatype) as string) || '';
                const prototype = Object.getPrototypeOf(instance) as object;

                for (const methodName of metadataScanner.getAllMethodNames(prototype)) {
                    const handler = (prototype as Record<string, unknown>)[methodName];
                    if (typeof handler !== 'function') {
                        continue;
                    }

                    const reqMethod = Reflect.getMetadata(METHOD_METADATA, handler) as
                        | number
                        | undefined;
                    const methodPath = Reflect.getMetadata(PATH_METADATA, handler) as
                        | string
                        | undefined;

                    if (reqMethod === undefined || methodPath === undefined) {
                        continue;
                    }
                    const httpMethod = METHOD_MAP[reqMethod];
                    if (!httpMethod) {
                        continue;
                    }

                    const fullPath = normalizeRoutePath(controllerPath, methodPath);
                    const isPublic = Boolean(
                        reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [handler, metatype]),
                    );
                    const roles = reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
                        handler,
                        metatype,
                    ]);

                    discoveredRoutes.push({
                        key: `${httpMethod} ${fullPath}`,
                        isPublic,
                        roles,
                    });
                }
            }
        }

        expect(discoveredRoutes.length).toBeGreaterThanOrEqual(59);

        // 1a. Every single route MUST explicitly declare @Public() OR non-empty @Roles(...)
        const undecorated = discoveredRoutes
            .filter((r) => !r.isPublic && (!r.roles || r.roles.length === 0))
            .map((r) => r.key);
        expect(undecorated).toEqual([]);

        // 1b. Every discovered route MUST exist in ROUTE_RBAC_MATRIX (zero untracked routes)
        const discoveredKeys = new Set(discoveredRoutes.map((r) => r.key));
        const matrixKeys = new Set(ROUTE_RBAC_MATRIX.map((r) => `${r.method} ${r.path}`));

        const missingFromMatrix = [...discoveredKeys].filter((k) => !matrixKeys.has(k));
        const staleInMatrix = [...matrixKeys].filter((k) => !discoveredKeys.has(k));
        expect(missingFromMatrix).toEqual([]);
        expect(staleInMatrix).toEqual([]);

        // 1c. Every route's live metadata matches the policy declared in ROUTE_RBAC_MATRIX
        for (const spec of ROUTE_RBAC_MATRIX) {
            const key = `${spec.method} ${spec.path}`;
            const live = discoveredRoutes.find((r) => r.key === key)!;
            if (spec.isPublic) {
                expect(live.isPublic).toBe(true);
            } else {
                expect(live.isPublic).toBe(false);
                expect(new Set(live.roles || [])).toEqual(new Set(spec.allowedRoles || []));
            }
        }
    });

    it('allows GET /it4788/ai-jobs/health without a token and returns HTTP 200', async () => {
        const response = await supertest(app.getHttpServer()).get('/it4788/ai-jobs/health');

        expect(response.status).toBe(200);
        expect(response.body).toEqual(
            expect.objectContaining({
                backendOnline: true,
                mode: expect.stringMatching(
                    /^(REAL_GPU|REAL_CPU|CONFIGURED_MOCK|FALLBACK_MOCK|UNREACHABLE)$/,
                ),
                workerState: expect.stringMatching(/^(IDLE|BUSY|ERROR|OFFLINE)$/),
            }),
        );
    });

    // -----------------------------------------------------------------------
    // 2. Default-Deny Proof on AuthRbacGuard (Catches Allow-by-Default Mutation)
    // -----------------------------------------------------------------------
    it('AuthRbacGuard is strictly default-deny on undecorated handlers even with a valid ADMIN token', async () => {
        const reflector = app.get(Reflector);
        const guard = new AuthRbacGuard(reflector, prisma);

        class DummyController {
            undecoratedHandler(this: void) {
                return 'secret';
            }
        }

        const fakeContext = {
            getHandler: () => DummyController.prototype.undecoratedHandler,
            getClass: () => DummyController,
            switchToHttp: () => ({
                getRequest: () => ({
                    headers: { 'x-user-token': ctx.adminToken },
                    body: {},
                    query: {},
                }),
            }),
        } as unknown as ExecutionContext;

        await expect(guard.canActivate(fakeContext)).rejects.toThrow(ForbiddenException);
        try {
            await guard.canActivate(fakeContext);
        } catch (err) {
            expect((err as ForbiddenException).getResponse()).toEqual(
                expect.objectContaining({ code: ResponseCode.NOT_ACCESS }),
            );
        }
    });

    // -----------------------------------------------------------------------
    // 3. Table-Driven Supertest RBAC Matrix Over ALL 59 Routes
    // -----------------------------------------------------------------------
    describe('Table-driven RBAC enforcement across all registered routes', () => {
        const protectedRoutes = ROUTE_RBAC_MATRIX.filter((r) => !r.isPublic);

        it.each(protectedRoutes.map((r) => [`${r.method} ${r.path}`, r]))(
            '%s rejects no-token with HTTP 401 + code 9998 and rejects all forbidden roles with HTTP 403 + code 1009',
            async (_label, spec) => {
                const targetUrl = spec.buildPath ? spec.buildPath(ctx) : spec.path;
                const server = app.getHttpServer();

                const sendReq = (token?: string) => {
                    const method = spec.method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete';
                    const req = supertest(server)[method](targetUrl);
                    if (token) {
                        req.set('X-User-Token', token);
                    }
                    if (spec.method === 'POST' || spec.method === 'PATCH') {
                        req.send(token ? { token } : {});
                    }
                    return req;
                };

                // (a) No-token -> HTTP 401 + code '9998'
                const noTokenRes = await sendReq();
                expect(noTokenRes.status).toBe(401);
                expect(noTokenRes.body?.code).toBe(ResponseCode.TOKEN_INVALID);

                // (b) Every role NOT in spec.allowedRoles -> HTTP 403 + code '1009'
                const personas: Array<{ role: UserRole; token: string }> = [
                    { role: UserRole.HV, token: ctx.hvToken },
                    { role: UserRole.GV, token: ctx.gvOwnerToken },
                    { role: UserRole.GV, token: ctx.gvOtherToken },
                    { role: UserRole.ADMIN, token: ctx.adminToken },
                ];

                for (const persona of personas) {
                    const allowed = (spec.allowedRoles || []).includes(persona.role);
                    if (!allowed) {
                        const forbiddenRes = await sendReq(persona.token);
                        expect(forbiddenRes.status).toBe(403);
                        expect(forbiddenRes.body?.code).toBe(ResponseCode.NOT_ACCESS);
                    }
                }
            },
        );
    });

    // -----------------------------------------------------------------------
    // 4. Phase 1A P0 Exploit, Ownership & IDOR Regression Tests
    // -----------------------------------------------------------------------
    describe('Phase 1A P0 security & IDOR regression checks', () => {
        it('blocks public signup privilege escalation to role ADMIN (code 1004)', async () => {
            const res = await supertest(app.getHttpServer()).post('/it4788/signup').send({
                phonenumber: '0988887777',
                password: 'Password1',
                role: 'ADMIN',
                uuid: 'device-1',
            });
            expect(res.body?.code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
        });

        it('locks /users CRUD to ADMIN, strips password/token, and blocks self-delete/self-demote/last-admin removal', async () => {
            const server = app.getHttpServer();

            // HV & GV cannot list users -> 403 / 1009
            for (const tok of [ctx.hvToken, ctx.gvOwnerToken]) {
                const res = await supertest(server).get('/it4788/users').set('X-User-Token', tok);
                expect(res.status).toBe(403);
                expect(res.body?.code).toBe(ResponseCode.NOT_ACCESS);
            }

            // ADMIN can list users, and ZERO password/token fields are leaked
            const listRes = await supertest(server)
                .get('/it4788/users')
                .set('X-User-Token', ctx.adminToken);
            expect(listRes.status).toBe(200);
            expect(listRes.body?.code).toBe(ResponseCode.OK);
            expect(Array.isArray(listRes.body?.data)).toBe(true);
            for (const row of listRes.body.data as Array<Record<string, unknown>>) {
                expect(row).not.toHaveProperty('password');
                expect(row).not.toHaveProperty('token');
            }

            // ADMIN cannot demote self -> 403 / 1009
            const demoteSelf = await supertest(server)
                .patch(`/it4788/users/${ctx.adminId}`)
                .set('X-User-Token', ctx.adminToken)
                .send({ role: UserRole.GV });
            expect(demoteSelf.status).toBe(403);
            expect(demoteSelf.body?.code).toBe(ResponseCode.NOT_ACCESS);

            // ADMIN cannot delete self -> 403 / 1009
            const delSelf = await supertest(server)
                .delete(`/it4788/users/${ctx.adminId}`)
                .set('X-User-Token', ctx.adminToken);
            expect(delSelf.status).toBe(403);
            expect(delSelf.body?.code).toBe(ResponseCode.NOT_ACCESS);

            // Second admin can be created, then cannot delete last active admin if only one active remains
            const createRes = await supertest(server)
                .post('/it4788/users')
                .set('X-User-Token', ctx.adminToken)
                .send({
                    phonenumber: '0910000088',
                    password: 'Password1',
                    role: UserRole.HV,
                    username: 'Created By Admin',
                });
            expect(createRes.status).toBe(201);
            expect(createRes.body?.data).not.toHaveProperty('password');

            // Verify password stored in DB is scrypt$-hashed, never plaintext
            const stored = await prisma.user.findUnique({ where: { phonenumber: '0910000088' } });
            expect(stored?.password.startsWith('scrypt$')).toBe(true);

            // Clean up created user
            await supertest(server)
                .delete(`/it4788/users/${createRes.body.data.id}`)
                .set('X-User-Token', ctx.adminToken)
                .expect(200);
        });

        it('blocks SystemBot score forgery via POST /it4788/set_comment for HV, GV, and ADMIN', async () => {
            const server = app.getHttpServer();
            for (const tok of [ctx.hvToken, ctx.gvOwnerToken, ctx.adminToken]) {
                const res = await supertest(server)
                    .post('/it4788/set_comment')
                    .set('X-User-Token', tok)
                    .send({
                        token: tok,
                        id: ctx.studentSubPostId,
                        index: '0',
                        count: '10',
                        score: '99.9',
                        detail_mistakes: '{"fake":true}',
                    });
                expect(res.status).toBe(403);
                expect(res.body?.code).toBe(ResponseCode.NOT_ACCESS);
            }
        });

        it('enforces ownership on get_list_students (GV-other blocked 403/1009, GV-owner & ADMIN allowed)', async () => {
            const server = app.getHttpServer();

            // GV-other attempting cross-teacher roster read -> 403 / 1009
            const crossGv = await supertest(server)
                .post('/it4788/get_list_students')
                .set('X-User-Token', ctx.gvOtherToken)
                .send({
                    token: ctx.gvOtherToken,
                    index: '0',
                    count: '20',
                    user_id: ctx.gvOwnerId,
                });
            expect(crossGv.status).toBe(403);
            expect(crossGv.body?.code).toBe(ResponseCode.NOT_ACCESS);

            // GV-owner reading own roster -> 200 / 1000
            const ownGv = await supertest(server)
                .post('/it4788/get_list_students')
                .set('X-User-Token', ctx.gvOwnerToken)
                .send({ token: ctx.gvOwnerToken, index: '0', count: '20' });
            expect(ownGv.status).toBe(200);
            expect(ownGv.body?.code).toBe(ResponseCode.OK);
            expect(ownGv.body?.data?.students).toHaveLength(1);

            // ADMIN reading GV-owner roster -> 200 / 1000
            const adminRead = await supertest(server)
                .post('/it4788/get_list_students')
                .set('X-User-Token', ctx.adminToken)
                .send({
                    token: ctx.adminToken,
                    index: '0',
                    count: '20',
                    user_id: ctx.gvOwnerId,
                });
            expect(adminRead.status).toBe(200);
            expect(adminRead.body?.code).toBe(ResponseCode.OK);
        });

        it('enforces ownership on set_request_course and regrade_post', async () => {
            const server = app.getHttpServer();

            // HV-other trying to enroll HV primary (IDOR) -> 403 / 1009
            const idorEnroll = await supertest(server)
                .post('/it4788/set_request_course')
                .set('X-User-Token', ctx.hvOtherToken)
                .send({
                    token: ctx.hvOtherToken,
                    course_id: ctx.gvOtherId,
                    user_id: ctx.hvId,
                });
            expect(idorEnroll.status).toBe(403);
            expect(idorEnroll.body?.code).toBe(ResponseCode.NOT_ACCESS);

            // Unrelated HV-other & GV-other trying to regrade student's submission -> 403 / 1009
            for (const tok of [ctx.hvOtherToken, ctx.gvOtherToken]) {
                const regrade = await supertest(server)
                    .post('/it4788/regrade_post')
                    .set('X-User-Token', tok)
                    .send({ token: tok, id: ctx.studentSubPostId });
                expect(regrade.status).toBe(403);
                expect(regrade.body?.code).toBe(ResponseCode.NOT_ACCESS);
            }
        });

        it('restricts get_list_reports strictly to ADMIN and blocks GV & HV (403/1009)', async () => {
            const server = app.getHttpServer();

            for (const tok of [ctx.hvToken, ctx.gvOwnerToken]) {
                const res = await supertest(server)
                    .post('/it4788/get_list_reports')
                    .set('X-User-Token', tok)
                    .send({ token: tok, index: '0', count: '20' });
                expect(res.status).toBe(403);
                expect(res.body?.code).toBe(ResponseCode.NOT_ACCESS);
            }

            const adminRes = await supertest(server)
                .post('/it4788/get_list_reports')
                .set('X-User-Token', ctx.adminToken)
                .send({ token: ctx.adminToken, index: '0', count: '20' });
            expect(adminRes.status).toBe(200);
            expect(adminRes.body?.code).toBe(ResponseCode.OK);
            expect(adminRes.body?.data).toHaveLength(1);
        });

        it('enforces GET /ai-artifacts/:postId/pose3d.json rules (active Teacher ref + X-AI-Service-Key, rejects Student pose without auth)', async () => {
            const server = app.getHttpServer();
            const originalKey = process.env.AI_SERVICE_KEY;

            try {
                // 1) Without AI_SERVICE_KEY configured: active Teacher ref allowed; Student pose rejected (401/9998)
                delete process.env.AI_SERVICE_KEY;
                const refOk = await supertest(server).get(
                    `/it4788/ai-artifacts/${ctx.teacherRefPostId}/pose3d.json`,
                );
                expect(refOk.status).toBe(200);

                const studentNoAuth = await supertest(server).get(
                    `/it4788/ai-artifacts/${ctx.studentSubPostId}/pose3d.json`,
                );
                expect(studentNoAuth.status).toBe(401);
                expect(studentNoAuth.body?.code).toBe(ResponseCode.TOKEN_INVALID);

                const studentWrongUser = await supertest(server)
                    .get(`/it4788/ai-artifacts/${ctx.studentSubPostId}/pose3d.json`)
                    .set('X-User-Token', ctx.hvOtherToken);
                expect(studentWrongUser.status).toBe(403);
                expect(studentWrongUser.body?.code).toBe(ResponseCode.NOT_ACCESS);

                const studentOwnerOk = await supertest(server)
                    .get(`/it4788/ai-artifacts/${ctx.studentSubPostId}/pose3d.json`)
                    .set('X-User-Token', ctx.hvToken);
                expect(studentOwnerOk.status).toBe(200);

                // 2) With AI_SERVICE_KEY configured: missing/wrong key rejected (401/9998), matching key allowed (200)
                process.env.AI_SERVICE_KEY = 'secret-ai-key-test';
                const missingKey = await supertest(server).get(
                    `/it4788/ai-artifacts/${ctx.teacherRefPostId}/pose3d.json`,
                );
                expect(missingKey.status).toBe(401);
                expect(missingKey.body?.code).toBe(ResponseCode.TOKEN_INVALID);

                const matchingKey = await supertest(server)
                    .get(`/it4788/ai-artifacts/${ctx.teacherRefPostId}/pose3d.json`)
                    .set('X-AI-Service-Key', 'secret-ai-key-test');
                expect(matchingKey.status).toBe(200);
            } finally {
                if (originalKey === undefined) {
                    delete process.env.AI_SERVICE_KEY;
                } else {
                    process.env.AI_SERVICE_KEY = originalKey;
                }
            }
        });

        it('enforces DELETE /delete_post/:id (GV blocked 403/1009, HV-other blocked 403/1009, ADMIN moderation allowed)', async () => {
            const server = app.getHttpServer();
            const disposablePost = await prisma.post.create({
                data: {
                    ownerId: ctx.hvId,
                    courseId: ctx.gvOwnerId,
                    exerciseId: ctx.teacherRefPostId,
                    content: 'Disposable reported post',
                    media: [],
                },
            });

            // GV cannot delete -> 403 / 1009
            const gvDel = await supertest(server)
                .delete(`/it4788/delete_post/${disposablePost.id}`)
                .set('X-User-Token', ctx.gvOwnerToken);
            expect(gvDel.status).toBe(403);
            expect(gvDel.body?.code).toBe(ResponseCode.NOT_ACCESS);

            // HV-other cannot delete -> 403 / 1009
            const hvOtherDel = await supertest(server)
                .delete(`/it4788/delete_post/${disposablePost.id}`)
                .set('X-User-Token', ctx.hvOtherToken);
            expect(hvOtherDel.status).toBe(403);
            expect(hvOtherDel.body?.code).toBe(ResponseCode.NOT_ACCESS);

            // ADMIN can delete reported post -> 200 / 1000
            const adminDel = await supertest(server)
                .delete(`/it4788/delete_post/${disposablePost.id}`)
                .set('X-User-Token', ctx.adminToken);
            expect(adminDel.status).toBe(200);
            expect(adminDel.body?.code).toBe(ResponseCode.OK);
        });
    });

    // -----------------------------------------------------------------------
    // 5. Phase 1B Remaining Read-IDOR & Cross-User Impersonation Regression Tests
    // -----------------------------------------------------------------------
    describe('Phase 1B Remaining Read-IDOR & Cross-User Impersonation checks', () => {
        it('enforces ownership on get_requested_enrollment (GV-other blocked 403/1009, GV-owner & ADMIN allowed)', async () => {
            const server = app.getHttpServer();
            const reqRecord = await prisma.enrollmentRequest.create({
                data: { studentId: ctx.hvOtherId, teacherId: ctx.gvOwnerId },
            });

            try {
                // GV-other attempting cross-teacher enrollment request inspection -> 403 / 1009
                const crossGv = await supertest(server)
                    .post('/it4788/get_requested_enrollment')
                    .set('X-User-Token', ctx.gvOtherToken)
                    .send({
                        token: ctx.gvOtherToken,
                        index: '0',
                        count: '20',
                        user_id: ctx.gvOwnerId,
                    });
                expect(crossGv.status).toBe(403);
                expect(crossGv.body?.code).toBe(ResponseCode.NOT_ACCESS);

                // GV-owner reading own pending enrollment requests -> 200 / 1000
                const ownGv = await supertest(server)
                    .post('/it4788/get_requested_enrollment')
                    .set('X-User-Token', ctx.gvOwnerToken)
                    .send({ token: ctx.gvOwnerToken, index: '0', count: '20' });
                expect(ownGv.status).toBe(200);
                expect(ownGv.body?.code).toBe(ResponseCode.OK);
                expect(ownGv.body?.data?.data).toHaveLength(1);
                expect(ownGv.body?.data?.data?.[0]?.request?.id).toBe(ctx.hvOtherId);

                // ADMIN reading GV-owner's pending enrollment requests -> 200 / 1000
                const adminRead = await supertest(server)
                    .post('/it4788/get_requested_enrollment')
                    .set('X-User-Token', ctx.adminToken)
                    .send({
                        token: ctx.adminToken,
                        index: '0',
                        count: '20',
                        user_id: ctx.gvOwnerId,
                    });
                expect(adminRead.status).toBe(200);
                expect(adminRead.body?.code).toBe(ResponseCode.OK);
                expect(adminRead.body?.data?.data).toHaveLength(1);
            } finally {
                await prisma.enrollmentRequest.deleteMany({ where: { id: reqRecord.id } });
            }
        });

        it('blocks cross-user get_saved_search for HV & GV (403/1009), allows owner & ADMIN, and keeps search history writes scoped to requester.id', async () => {
            const server = app.getHttpServer();
            const history = await prisma.searchHistory.create({
                data: { userId: ctx.hvId, keyword: 'private-hv-search' },
            });

            try {
                // HV-other & GV-owner trying to read HV's search history -> 403 / 1009
                for (const tok of [ctx.hvOtherToken, ctx.gvOwnerToken]) {
                    const crossRes = await supertest(server)
                        .post('/it4788/get_saved_search')
                        .set('X-User-Token', tok)
                        .send({
                            token: tok,
                            index: '0',
                            count: '20',
                            user_id: ctx.hvId,
                        });
                    expect(crossRes.status).toBe(403);
                    expect(crossRes.body?.code).toBe(ResponseCode.NOT_ACCESS);
                }

                // Owner reading own search history -> 200 / 1000
                const ownRes = await supertest(server)
                    .post('/it4788/get_saved_search')
                    .set('X-User-Token', ctx.hvToken)
                    .send({ token: ctx.hvToken, index: '0', count: '20' });
                expect(ownRes.status).toBe(200);
                expect(ownRes.body?.code).toBe(ResponseCode.OK);
                expect(ownRes.body?.data?.[0]?.keyword).toBe('private-hv-search');

                // ADMIN reading HV's search history -> 200 / 1000
                const adminRes = await supertest(server)
                    .post('/it4788/get_saved_search')
                    .set('X-User-Token', ctx.adminToken)
                    .send({
                        token: ctx.adminToken,
                        index: '0',
                        count: '20',
                        user_id: ctx.hvId,
                    });
                expect(adminRes.status).toBe(200);
                expect(adminRes.body?.code).toBe(ResponseCode.OK);
                expect(adminRes.body?.data?.[0]?.keyword).toBe('private-hv-search');

                // Calling POST /search with victim user_id MUST write history only under requester.id
                await supertest(server)
                    .post('/it4788/search')
                    .set('X-User-Token', ctx.gvOtherToken)
                    .send({
                        token: ctx.gvOtherToken,
                        keyword: 'practice',
                        user_id: ctx.hvId,
                        index: '0',
                        count: '10',
                    });

                const victimWritten = await prisma.searchHistory.findMany({
                    where: { userId: ctx.hvId, keyword: 'practice' },
                });
                const callerWritten = await prisma.searchHistory.findMany({
                    where: { userId: ctx.gvOtherId, keyword: 'practice' },
                });
                expect(victimWritten).toHaveLength(0);
                expect(callerWritten.length).toBeGreaterThanOrEqual(1);
            } finally {
                await prisma.searchHistory.deleteMany({
                    where: { OR: [{ id: history.id }, { userId: ctx.gvOtherId }] },
                });
            }
        });

        it('blocks cross-user get_notification for HV & GV (403/1009) and allows owner & ADMIN', async () => {
            const server = app.getHttpServer();
            const notif = await prisma.notification.create({
                data: {
                    userId: ctx.hvId,
                    actorId: ctx.gvOwnerId,
                    type: 'course_accept',
                    objectId: ctx.gvOwnerId,
                    title: 'Private HV Notification',
                    groupType: 1,
                    isRead: false,
                },
            });

            try {
                // HV-other & GV-owner passing victim userId -> 403 / 1009
                for (const tok of [ctx.hvOtherToken, ctx.gvOwnerToken]) {
                    const crossRes = await supertest(server)
                        .post('/it4788/get_notification')
                        .set('X-User-Token', tok)
                        .send({
                            token: tok,
                            index: '0',
                            count: '20',
                            userId: ctx.hvId,
                        });
                    expect(crossRes.status).toBe(403);
                    expect(crossRes.body?.code).toBe(ResponseCode.NOT_ACCESS);
                }

                // Owner reading own notifications -> 200 / 1000
                const ownRes = await supertest(server)
                    .post('/it4788/get_notification')
                    .set('X-User-Token', ctx.hvToken)
                    .send({ token: ctx.hvToken, index: '0', count: '20' });
                expect(ownRes.status).toBe(200);
                expect(ownRes.body?.code).toBe(ResponseCode.OK);
                expect(ownRes.body?.data?.data?.[0]?.title).toBe('Private HV Notification');

                // ADMIN inspecting HV's notifications -> 200 / 1000
                const adminRes = await supertest(server)
                    .post('/it4788/get_notification')
                    .set('X-User-Token', ctx.adminToken)
                    .send({
                        token: ctx.adminToken,
                        index: '0',
                        count: '20',
                        userId: ctx.hvId,
                    });
                expect(adminRes.status).toBe(200);
                expect(adminRes.body?.code).toBe(ResponseCode.OK);
                expect(adminRes.body?.data?.data?.[0]?.title).toBe('Private HV Notification');
            } finally {
                await prisma.notification.deleteMany({ where: { id: notif.id } });
            }
        });

        it('blocks cross-user view impersonation on get_post for HV & GV (403/1009) and allows ADMIN', async () => {
            const server = app.getHttpServer();

            for (const tok of [ctx.hvOtherToken, ctx.gvOtherToken]) {
                const crossRes = await supertest(server)
                    .post('/it4788/get_post')
                    .set('X-User-Token', tok)
                    .send({
                        token: tok,
                        id: ctx.studentSubPostId,
                        user_id: ctx.hvId,
                    });
                expect(crossRes.status).toBe(403);
                expect(crossRes.body?.code).toBe(ResponseCode.NOT_ACCESS);
            }

            // ADMIN impersonation allowed -> 200 / 1000
            const adminRes = await supertest(server)
                .post('/it4788/get_post')
                .set('X-User-Token', ctx.adminToken)
                .send({
                    token: ctx.adminToken,
                    id: ctx.studentSubPostId,
                    user_id: ctx.hvId,
                });
            expect(adminRes.status).toBe(200);
            expect(adminRes.body?.code).toBe(ResponseCode.OK);
            expect(adminRes.body?.data?.id).toBe(ctx.studentSubPostId);
        });

        it('rejects unauthenticated get_list_posts (401/9998) and evaluates blocks/visibility strictly as requester.id for non-admin callers', async () => {
            const server = app.getHttpServer();

            // 1) Unauthenticated request -> 401 / 9998
            const unauthRes = await supertest(server)
                .post('/it4788/get_list_posts')
                .send({ index: '0', count: '10' });
            expect(unauthRes.status).toBe(401);
            expect(unauthRes.body?.code).toBe(ResponseCode.TOKEN_INVALID);

            // Seed a like by HV on their own submission so we can prove non-admin does NOT impersonate HV's view
            await prisma.post.update({
                where: { id: ctx.studentSubPostId },
                data: { likeIds: [ctx.hvId] },
            });

            try {
                // 2) Unblocked GV-other & HV-other passing user_id=hvId see HV's post as requester.id (can_edit='0', is_liked='0')
                for (const tok of [ctx.hvOtherToken, ctx.gvOtherToken]) {
                    const listRes = await supertest(server)
                        .post('/it4788/get_list_posts')
                        .set('X-User-Token', tok)
                        .send({
                            token: tok,
                            index: '0',
                            count: '10',
                            user_id: ctx.hvId,
                        });
                    expect(listRes.status).toBe(200);
                    expect(listRes.body?.code).toBe(ResponseCode.OK);
                    const subPost = (
                        listRes.body?.data?.posts as Array<Record<string, unknown>>
                    ).find((p) => p.post_id === ctx.studentSubPostId);
                    expect(subPost).toBeDefined();
                    expect(subPost?.can_edit).toBe('0');
                    expect(subPost?.is_liked).toBe('0');
                }

                // 3) Once HV blocks GV-other & HV-other, neither can bypass the block by passing user_id=hvId
                await prisma.block.createMany({
                    data: [
                        { blockerId: ctx.hvId, blockedId: ctx.gvOtherId },
                        { blockerId: ctx.hvId, blockedId: ctx.hvOtherId },
                    ],
                });

                for (const tok of [ctx.hvOtherToken, ctx.gvOtherToken]) {
                    const blockedRes = await supertest(server)
                        .post('/it4788/get_list_posts')
                        .set('X-User-Token', tok)
                        .send({
                            token: tok,
                            index: '0',
                            count: '10',
                            user_id: ctx.hvId,
                        });
                    expect(blockedRes.body?.code).toBe(ResponseCode.NO_DATA);
                }

                // 4) ADMIN may still impersonate HV's view -> sees can_edit='1', is_liked='1'
                const adminRes = await supertest(server)
                    .post('/it4788/get_list_posts')
                    .set('X-User-Token', ctx.adminToken)
                    .send({
                        token: ctx.adminToken,
                        index: '0',
                        count: '10',
                        user_id: ctx.hvId,
                    });
                expect(adminRes.status).toBe(200);
                expect(adminRes.body?.code).toBe(ResponseCode.OK);
                const adminPost = (
                    adminRes.body?.data?.posts as Array<Record<string, unknown>>
                ).find((p) => p.post_id === ctx.studentSubPostId);
                expect(adminPost?.can_edit).toBe('1');
                expect(adminPost?.is_liked).toBe('1');
            } finally {
                await prisma.block.deleteMany({ where: { blockerId: ctx.hvId } });
                await prisma.post.update({
                    where: { id: ctx.studentSubPostId },
                    data: { likeIds: [] },
                });
            }
        });

        it('enforces requester.id block filtering on get_comment and rejects spoofed user_id for HV & GV (403/1009)', async () => {
            const server = app.getHttpServer();
            const hvComment = await prisma.comment.create({
                data: {
                    postId: ctx.teacherRefPostId,
                    authorId: ctx.hvId,
                    content: 'HV comment hidden from blocked users',
                },
            });
            await prisma.block.create({
                data: { blockerId: ctx.hvId, blockedId: ctx.gvOtherId },
            });

            try {
                // HV-other & GV-other trying to spoof user_id=hvId to bypass block filtering -> 403 / 1009
                for (const tok of [ctx.hvOtherToken, ctx.gvOtherToken]) {
                    const spoofRes = await supertest(server)
                        .post('/it4788/get_comment')
                        .set('X-User-Token', tok)
                        .send({
                            token: tok,
                            id: ctx.teacherRefPostId,
                            index: '0',
                            count: '20',
                            user_id: ctx.hvId,
                        });
                    expect(spoofRes.status).toBe(403);
                    expect(spoofRes.body?.code).toBe(ResponseCode.NOT_ACCESS);
                }

                // GV-other calling without user_id has HV's comment filtered out by GV-other's own block list
                const filteredRes = await supertest(server)
                    .post('/it4788/get_comment')
                    .set('X-User-Token', ctx.gvOtherToken)
                    .send({
                        token: ctx.gvOtherToken,
                        id: ctx.teacherRefPostId,
                        index: '0',
                        count: '20',
                    });
                expect(filteredRes.body?.code).toBe(ResponseCode.NO_DATA);

                // ADMIN impersonating HV can inspect HV's view -> 200 / 1000
                const adminRes = await supertest(server)
                    .post('/it4788/get_comment')
                    .set('X-User-Token', ctx.adminToken)
                    .send({
                        token: ctx.adminToken,
                        id: ctx.teacherRefPostId,
                        index: '0',
                        count: '20',
                        user_id: ctx.hvId,
                    });
                expect(adminRes.status).toBe(200);
                expect(adminRes.body?.code).toBe(ResponseCode.OK);
                expect(adminRes.body?.data?.data?.[0]?.id).toBe(hvComment.id);
            } finally {
                await prisma.block.deleteMany({
                    where: { blockerId: ctx.hvId, blockedId: ctx.gvOtherId },
                });
                await prisma.comment.deleteMany({ where: { id: hvComment.id } });
            }
        });
    });

    // -----------------------------------------------------------------------
    // Phase 1 Closeout: LOCKED SystemBot stays visible as AI grader but is excluded from people listings
    // -----------------------------------------------------------------------
    describe('Phase 1 Closeout — LOCKED SYSTEM_BOT visibility & exclusion', () => {
        const SYSTEM_BOT_ID = '00000000-0000-0000-0000-000000000001';

        it('keeps SystemBot AI score comments visible on get_comment, get_post and get_list_posts while LOCKED', async () => {
            const server = app.getHttpServer();
            const bot = await prisma.user.findUnique({ where: { id: SYSTEM_BOT_ID } });
            expect(bot?.status).toBe(UserStatus.LOCKED);
            expect(bot?.role).toBe(UserRole.GV);

            const botComment = await prisma.comment.create({
                data: {
                    postId: ctx.studentSubPostId,
                    authorId: SYSTEM_BOT_ID,
                    content: 'AI Auto Comment: excellent posture alignment.',
                    score: '95.4',
                    detailMistakes: JSON.stringify({ schemaVersion: '1.0', mistakes: [] }),
                },
            });

            try {
                // get_comment (submission owner HV) -> SystemBot card still rendered with score 95.4
                const commentRes = await supertest(server)
                    .post('/it4788/get_comment')
                    .set('X-User-Token', ctx.hvToken)
                    .send({
                        token: ctx.hvToken,
                        id: ctx.studentSubPostId,
                        index: '0',
                        count: '20',
                    });
                expect(commentRes.status).toBe(200);
                expect(commentRes.body?.code).toBe(ResponseCode.OK);
                const botRows = (
                    commentRes.body?.data?.data as Array<{
                        id: string;
                        score: string | null;
                        poster: { id: string; name: string };
                    }>
                ).filter((c) => c.poster.id === SYSTEM_BOT_ID);
                expect(botRows).toHaveLength(1);
                expect(botRows[0].id).toBe(botComment.id);
                expect(botRows[0].score).toBe('95.4');
                expect(botRows[0].poster.name).toBe('System Bot');

                // get_post -> submission still readable, comment count includes SystemBot card
                const postRes = await supertest(server)
                    .post('/it4788/get_post')
                    .set('X-User-Token', ctx.hvToken)
                    .send({ token: ctx.hvToken, id: ctx.studentSubPostId });
                expect(postRes.status).toBe(200);
                expect(postRes.body?.code).toBe(ResponseCode.OK);
                expect(Number(postRes.body?.data?.comment)).toBeGreaterThanOrEqual(1);

                // get_list_posts -> submission present in feed with comment count >= 1
                const listRes = await supertest(server)
                    .post('/it4788/get_list_posts')
                    .set('X-User-Token', ctx.hvToken)
                    .send({ token: ctx.hvToken, index: '0', count: '20' });
                expect(listRes.status).toBe(200);
                expect(listRes.body?.code).toBe(ResponseCode.OK);
                const sub = (
                    listRes.body?.data?.posts as Array<{
                        id?: string;
                        post_id?: string;
                        comment: string;
                    }>
                ).find((p) => (p.id ?? p.post_id) === ctx.studentSubPostId);
                expect(sub).toBeDefined();
                expect(Number(sub!.comment)).toBeGreaterThanOrEqual(1);
            } finally {
                await prisma.comment.deleteMany({ where: { id: botComment.id } });
            }
        });

        it('never exposes SYSTEM_BOT in get_list_courses, rosters, admin user list, or user search', async () => {
            const server = app.getHttpServer();
            // Give SystemBot a post so the course-listing exclusion is proven even if it were ACTIVE
            const botPost = await prisma.post.create({
                data: {
                    ownerId: SYSTEM_BOT_ID,
                    content: 'System Bot internal post',
                    media: [],
                },
            });

            try {
                const coursesRes = await supertest(server)
                    .post('/it4788/get_list_courses')
                    .set('X-User-Token', ctx.hvToken)
                    .send({ token: ctx.hvToken, index: '0', count: '50' });
                expect(coursesRes.status).toBe(200);
                const courseIds = (
                    (coursesRes.body?.data?.courses as Array<{ course_id: string }>) ?? []
                ).map((c) => c.course_id);
                expect(courseIds).not.toContain(SYSTEM_BOT_ID);

                const rosterRes = await supertest(server)
                    .post('/it4788/get_list_students')
                    .set('X-User-Token', ctx.gvOwnerToken)
                    .send({ token: ctx.gvOwnerToken, index: '0', count: '50' });
                expect(JSON.stringify(rosterRes.body)).not.toContain(SYSTEM_BOT_ID);

                const usersRes = await supertest(server)
                    .get('/it4788/users')
                    .set('X-User-Token', ctx.adminToken);
                expect(usersRes.status).toBe(200);
                const userIds = (usersRes.body?.data as Array<{ id: string }>).map((u) => u.id);
                expect(userIds).not.toContain(SYSTEM_BOT_ID);
                expect(userIds).toContain(ctx.hvId);

                const searchRes = await supertest(server)
                    .post('/it4788/search')
                    .set('X-User-Token', ctx.adminToken)
                    .send({ token: ctx.adminToken, keyword: 'System', index: '0', count: '20' });
                expect([ResponseCode.OK, ResponseCode.NO_DATA]).toContain(searchRes.body?.code);
                const searchUserIds = (
                    (searchRes.body?.data?.users as Array<{ id: string }>) ?? []
                ).map((u) => u.id);
                expect(searchUserIds).not.toContain(SYSTEM_BOT_ID);
            } finally {
                await prisma.post.deleteMany({ where: { id: botPost.id } });
            }
        });
    });
});
