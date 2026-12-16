import { ConfigService } from '@nestjs/config';
import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AiArtifactsController } from '../../src/ai-jobs/ai-artifacts.controller.ts';
import { AiJobsController } from '../../src/ai-jobs/ai-jobs.controller.ts';
import {
    AiJobsService,
    resolveFrontendLanUrls,
    sanitizeHealthError,
} from '../../src/ai-jobs/ai-jobs.service.ts';
import { ResponseCode } from '../../src/enums/response-code.enum.ts';
import { PrismaService } from '../../src/prisma/prisma.service.ts';

const teacherPost = {
    id: '10000000-0000-0000-0000-000000000001',
    ownerId: '10000000-0000-0000-0000-000000000002',
    courseId: null,
    exerciseId: null,
    content: 'Teacher exercise',
    leftVideo: 'http://127.0.0.1:3000/it4788/videos/teacher.mp4/stream',
    rightVideo: null,
    owner: { username: 'Teacher', phonenumber: '0900000001' },
};

const studentPost = {
    id: '20000000-0000-0000-0000-000000000001',
    ownerId: '20000000-0000-0000-0000-000000000002',
    courseId: teacherPost.ownerId,
    exerciseId: teacherPost.id,
    content: 'Student submission',
    leftVideo: 'http://127.0.0.1:3000/it4788/videos/student.mp4/stream',
    rightVideo: null,
    owner: { username: 'Student', phonenumber: '0900000002' },
};

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

describe('AiJobsService', () => {
    let artifactDir: string;
    let originalFetch: typeof global.fetch;
    let mockFetch: jest.Mock;
    let prisma: any;
    let service: AiJobsService;

    beforeEach(async () => {
        artifactDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dance-skill-ai-'));
        originalFetch = global.fetch;
        mockFetch = jest.fn();
        global.fetch = mockFetch;
        prisma = {
            post: { findUnique: jest.fn() },
            aiJob: {
                upsert: jest.fn().mockResolvedValue({ id: 'internal-job-id' }),
                update: jest.fn().mockResolvedValue({}),
                updateMany: jest.fn().mockResolvedValue({ count: 1 }),
                findFirst: jest.fn().mockResolvedValue({ id: 'internal-job-id' }),
            },
            referenceArtifact: {
                findUnique: jest.fn(),
                upsert: jest.fn().mockResolvedValue({}),
            },
            comment: {
                findMany: jest.fn().mockResolvedValue([]),
                deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
                create: jest.fn().mockResolvedValue({ id: 'comment-id' }),
            },
        };
        prisma.$queryRaw = jest.fn();
        prisma.$transaction = jest.fn(async (callback) => callback(prisma));
        const config = new ConfigService({
            AI_SERVICE_BASE_URL: 'http://ai.local:8000',
            AI_API_KEY: 'test-key',
            BACKEND_PUBLIC_BASE_URL: 'http://backend.local:3000',
            AI_ARTIFACT_STORAGE_DIR: artifactDir,
            AI_POLL_INTERVAL_MS: '0',
            AI_JOB_TIMEOUT_MS: '5000',
        });
        service = new AiJobsService(prisma as PrismaService, config);
    });

    afterEach(async () => {
        global.fetch = originalFetch;
        await fs.promises.rm(artifactDir, { recursive: true, force: true });
    });

    it('creates a reference job and stores its durable pose artifact', async () => {
        prisma.post.findUnique.mockResolvedValue(teacherPost);
        mockFetch
            .mockResolvedValueOnce(
                jsonResponse(
                    {
                        jobId: 'job-reference',
                        status: 'queued',
                        statusUrl: '/v1/jobs/job-reference',
                        createdAt: '2026-12-14T00:00:00Z',
                    },
                    202,
                ),
            )
            .mockResolvedValueOnce(
                jsonResponse({
                    jobId: 'job-reference',
                    jobType: 'reference',
                    status: 'completed',
                    stage: 'completed',
                    progress: 100,
                    score: null,
                    summaryComment: null,
                    mistakes: [],
                    timeline: [],
                    artifacts: {
                        pose3dUrl: '/v1/artifacts/job-reference/pose3d.json',
                        reportHtmlUrl: '/v1/artifacts/job-reference/report.html',
                        reportZipUrl: '/v1/artifacts/job-reference/report.zip',
                    },
                    error: null,
                    createdAt: '2026-12-14T00:00:00Z',
                    startedAt: '2026-12-14T00:00:01Z',
                    completedAt: '2026-12-14T00:00:02Z',
                }),
            )
            .mockResolvedValueOnce(jsonResponse({ schemaVersion: '1.0', frames: [] }))
            .mockResolvedValueOnce(new Response('<html>report</html>'))
            .mockResolvedValueOnce(new Response('zip-content'));

        await service.processReference(teacherPost.id);

        const createCall = mockFetch.mock.calls[0];
        expect(createCall[0]).toBe('http://ai.local:8000/v1/jobs');
        const request = JSON.parse(createCall[1].body as string) as Record<string, unknown>;
        expect(request.jobType).toBe('reference');
        expect(request.inputMode).toBe('monocular');
        expect(prisma.referenceArtifact.upsert).toHaveBeenCalled();
        const saved = prisma.referenceArtifact.upsert.mock.calls[0][0].create;
        expect(fs.existsSync(saved.pose3dPath)).toBe(true);
        expect(fs.existsSync(saved.reportZipPath)).toBe(true);
        const jobUpdates = [...prisma.aiJob.updateMany.mock.calls, ...prisma.aiJob.update.mock.calls].map(
            (call: [{ data: Record<string, unknown> }]) => call[0].data,
        );
        expect(jobUpdates).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ status: 'processing', stage: 'reporting', progress: 99 }),
                expect.objectContaining({
                    status: 'completed',
                    stage: 'completed',
                    progress: 100,
                    reportHtmlPath: expect.any(String),
                    reportZipPath: expect.any(String),
                }),
            ]),
        );
    });

    it('grades a submission and stores structured feedback in detailMistakes', async () => {
        prisma.post.findUnique.mockResolvedValue(studentPost);
        prisma.referenceArtifact.findUnique.mockResolvedValue({
            postId: teacherPost.id,
            pose3dPath: path.join(artifactDir, 'reference-pose3d.json'),
        });
        mockFetch
            .mockResolvedValueOnce(
                jsonResponse(
                    {
                        jobId: 'job-grading',
                        status: 'queued',
                        statusUrl: '/v1/jobs/job-grading',
                        createdAt: '2026-12-14T00:00:00Z',
                    },
                    202,
                ),
            )
            .mockResolvedValueOnce(
                jsonResponse({
                    jobId: 'job-grading',
                    jobType: 'grading',
                    status: 'completed',
                    stage: 'completed',
                    progress: 100,
                    score: 82.4,
                    summaryComment: 'Good attempt',
                    mistakes: [{ code: 'JOINT_ANGLE_DEVIATION', joint: 'left_elbow' }],
                    timeline: [{ timeMs: 0, score: 82.4, worstJoint: 'left_elbow' }],
                    artifacts: {
                        pose3dUrl: '/v1/artifacts/job-grading/pose3d.json',
                        reportHtmlUrl: '/v1/artifacts/job-grading/report.html',
                        reportZipUrl: '/v1/artifacts/job-grading/report.zip',
                    },
                    error: null,
                    createdAt: '2026-12-14T00:00:00Z',
                    startedAt: '2026-12-14T00:00:01Z',
                    completedAt: '2026-12-14T00:00:02Z',
                }),
            )
            .mockResolvedValueOnce(jsonResponse({ schemaVersion: '1.0', frames: [] }))
            .mockResolvedValueOnce(new Response('<html>report</html>'))
            .mockResolvedValueOnce(new Response('zip-content'));

        await service.processGrading(studentPost.id);

        const request = JSON.parse(mockFetch.mock.calls[0][1].body as string) as {
            jobType: string;
            referencePoseUrl: string;
        };
        expect(request.jobType).toBe('grading');
        expect(request.referencePoseUrl).toBe(
            `http://backend.local:3000/it4788/ai-artifacts/${teacherPost.id}/pose3d.json`,
        );
        const commentData = prisma.comment.create.mock.calls[0][0].data;
        expect(commentData.score).toBe('82.4');
        const parsed = JSON.parse(commentData.detailMistakes as string) as {
            schemaVersion: string;
            mistakes: unknown[];
            artifacts: {
                pose3dUrl: string;
                reportHtmlUrl: string | null;
                reportZipUrl: string | null;
            };
        };
        expect(parsed.schemaVersion).toBe('1.0');
        expect(parsed.mistakes).toHaveLength(1);
        expect(parsed.artifacts).toEqual({
            pose3dUrl: '/it4788/ai-artifacts/jobs/internal-job-id/pose3d.json',
            reportHtmlUrl: '/it4788/ai-artifacts/jobs/internal-job-id/report.html',
            reportZipUrl: '/it4788/ai-artifacts/jobs/internal-job-id/report.zip',
        });
        const durableResult = prisma.aiJob.updateMany.mock.calls
            .map(([query]) => query.data.resultPayload)
            .find((payload) => payload?.status === 'completed');
        const savedJob = {
            id: 'internal-job-id',
            status: 'completed',
            resultPayload: durableResult,
            pose3dPath: path.join(artifactDir, 'internal-job-id', 'pose3d.json'),
            reportHtmlPath: path.join(artifactDir, 'internal-job-id', 'report.html'),
            reportZipPath: path.join(artifactDir, 'internal-job-id', 'report.zip'),
            post: { ownerId: studentPost.ownerId },
            referencePost: { ownerId: teacherPost.ownerId },
        };
        prisma.aiJob.upsert.mockResolvedValue(savedJob);
        mockFetch.mockClear().mockRejectedValue(new Error('AI service is offline'));
        prisma.$transaction.mockRejectedValueOnce(new Error('Comment write failed'));
        await expect(service.processGrading(studentPost.id)).resolves.toBeUndefined();
        prisma.comment.findMany.mockResolvedValue([{ detailMistakes: commentData.detailMistakes }]);
        await service.processGrading(studentPost.id);
        expect(prisma.comment.create).toHaveBeenCalledTimes(1);
        expect(prisma.comment.deleteMany).toHaveBeenCalledTimes(1);

        prisma.user = { findFirst: jest.fn().mockResolvedValue({ id: studentPost.ownerId, role: 'HV' }) };
        prisma.aiJob.findUnique = jest.fn().mockResolvedValue(savedJob);
        const controller = new AiArtifactsController(prisma);
        const sendFile = jest.fn();
        const response = { sendFile } as never;
        await controller.getReportHtml(savedJob.id, 'student-token', response);
        expect(sendFile).toHaveBeenCalledWith(savedJob.reportHtmlPath);
        prisma.aiJob.findUnique.mockResolvedValueOnce({ ...savedJob, status: 'processing' });
        await expect(controller.getReportHtml(savedJob.id, 'student-token', response)).rejects.toMatchObject({ status: 409 });
        prisma.aiJob.findUnique.mockResolvedValueOnce({ ...savedJob, reportHtmlPath: null });
        await expect(controller.getReportHtml(savedJob.id, 'student-token', response)).rejects.toBeInstanceOf(NotFoundException);
        prisma.user.findFirst.mockResolvedValue({ id: 'unrelated-user', role: 'HV' });
        await expect(controller.getReportHtml(savedJob.id, 'other-token', response)).rejects.toBeInstanceOf(ForbiddenException);
        expect(sendFile).toHaveBeenCalledTimes(1);
        expect(mockFetch).not.toHaveBeenCalled();
    });
});

describe('AiJobsController & AiArtifactsController response codes', () => {
    it.each(['processing', 'failed'])('returns the completed result alongside a newer %s retry', async (status) => {
        const saved = { id: 'completed-job', status: 'completed', jobType: 'grading',
            createdAt: new Date(), completedAt: new Date(), resultPayload: { score: 82.4 },
            reportHtmlPath: '/saved/report.html' };
        const findFirst = jest.fn()
            .mockResolvedValueOnce({ ...saved, id: 'retry', status, resultPayload: null, reportHtmlPath: null })
            .mockResolvedValueOnce(saved);
        const controller = new AiJobsController({
            user: { findFirst: jest.fn().mockResolvedValue({ id: studentPost.ownerId, role: 'HV' }) },
            post: { findUnique: jest.fn().mockResolvedValue(studentPost) },
            aiJob: { findFirst },
        } as unknown as PrismaService);
        await expect(controller.getLatestForPost(studentPost.id, 'student-token')).resolves.toMatchObject({
            id: 'retry', status, completedResult: { id: 'completed-job', score: 82.4, hasReportHtml: true },
        });
        expect(findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
            where: expect.objectContaining({ postId: studentPost.id, status: 'completed' }),
        }));
    });

    it('defines ResponseCode.UNKNOWN_ERROR as 1005', () => {
        expect(ResponseCode.UNKNOWN_ERROR).toBe('1005');
    });

    it('maps 401/404/403 exceptions to legacy response codes 9998/9992/1009', async () => {
        const prisma = {
            user: { findFirst: jest.fn() },
            post: { findUnique: jest.fn() },
            aiJob: { findFirst: jest.fn(), findUnique: jest.fn() },
            referenceArtifact: { findUnique: jest.fn() },
        };
        const jobsCtrl = new AiJobsController(prisma as unknown as PrismaService);
        const artifactsCtrl = new AiArtifactsController(prisma as unknown as PrismaService);

        // 401 -> 9998
        prisma.user.findFirst.mockResolvedValue(null);
        try {
            await jobsCtrl.getLatestForPost('post-1', 'bad-token');
            fail('Expected UnauthorizedException');
        } catch (err) {
            expect(err).toBeInstanceOf(UnauthorizedException);
            expect((err as UnauthorizedException).getResponse()).toEqual(
                expect.objectContaining({ code: ResponseCode.TOKEN_INVALID }),
            );
        }

        // 404 -> 9992
        prisma.user.findFirst.mockResolvedValue({ id: 'u1' });
        prisma.post.findUnique.mockResolvedValue(null);
        try {
            await jobsCtrl.getLatestForPost('missing-post', 'good-token');
            fail('Expected NotFoundException');
        } catch (err) {
            expect(err).toBeInstanceOf(NotFoundException);
            expect((err as NotFoundException).getResponse()).toEqual(
                expect.objectContaining({ code: ResponseCode.POST_NOT_FOUND }),
            );
        }

        // 403 -> 1009
        prisma.post.findUnique.mockResolvedValue({ id: 'post-1', ownerId: 'other-user' });
        prisma.aiJob.findFirst.mockResolvedValue({
            id: 'job-1',
            referencePost: { ownerId: 'other-teacher' },
        });
        try {
            await jobsCtrl.getLatestForPost('post-1', 'good-token');
            fail('Expected ForbiddenException');
        } catch (err) {
            expect(err).toBeInstanceOf(ForbiddenException);
            expect((err as ForbiddenException).getResponse()).toEqual(
                expect.objectContaining({ code: ResponseCode.NOT_ACCESS }),
            );
        }

        // Artifacts controller 401 -> 9998 and 404 -> 9992
        prisma.user.findFirst.mockResolvedValue(null);
        try {
            await artifactsCtrl.getJobPose3d('job-1', undefined, {} as never);
            fail('Expected UnauthorizedException');
        } catch (err) {
            expect(err).toBeInstanceOf(UnauthorizedException);
            expect((err as UnauthorizedException).getResponse()).toEqual(
                expect.objectContaining({ code: ResponseCode.TOKEN_INVALID }),
            );
        }

        prisma.post.findUnique.mockResolvedValue(null);
        prisma.referenceArtifact.findUnique.mockResolvedValue(null);
        try {
            await artifactsCtrl.getReferencePose('missing-post', undefined, undefined, {} as never);
            fail('Expected NotFoundException');
        } catch (err) {
            expect(err).toBeInstanceOf(NotFoundException);
            expect((err as NotFoundException).getResponse()).toEqual(
                expect.objectContaining({ code: ResponseCode.POST_NOT_FOUND }),
            );
        }
    });
});

describe('Phase 3 — Truthful Live AI Health Telemetry (GET /it4788/ai-jobs/health)', () => {
    let tempDir: string;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-health-spec-'));
    });

    afterEach(() => {
        jest.restoreAllMocks();
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    function createService(env: Record<string, string> = {}) {
        const config = {
            get: jest.fn((key: string) => {
                if (key === 'AI_ARTIFACT_STORAGE_DIR') {
                    return tempDir;
                }
                return env[key];
            }),
        } as unknown as ConfigService;
        return new AiJobsService({} as unknown as PrismaService, config);
    }

    it('covers all 5 mode states (REAL_GPU, REAL_CPU, CONFIGURED_MOCK, FALLBACK_MOCK, UNREACHABLE) and workerState transitions', async () => {
        const fetchSpy = jest.spyOn(global, 'fetch');

        // 1) REAL_GPU + BUSY
        const svc = createService();
        fetchSpy.mockResolvedValueOnce(
            jsonResponse({
                status: 'ok',
                mode: 'real',
                gpuAvailable: true,
                deviceName: 'NVIDIA GeForce RTX 4060',
                queuedJobs: 2,
                runningJobs: 1,
                version: '0.1.0',
            }),
        );
        const realGpu = await svc.getAiHealth();
        expect(realGpu).toEqual(
            expect.objectContaining({
                backendOnline: true,
                aiServiceReachable: true,
                mode: 'REAL_GPU',
                workerState: 'BUSY',
                deviceName: 'NVIDIA GeForce RTX 4060',
                queueDepth: 2,
                lastError: null,
                status: 'ok',
                legacyMode: 'real',
                gpuAvailable: true,
                queuedJobs: 2,
                runningJobs: 1,
                version: '0.1.0',
            }),
        );
        expect(Array.isArray(realGpu.lanUrls)).toBe(true);
        expect(Date.parse(realGpu.checkedAt)).not.toBeNaN();

        // 2) REAL_CPU + IDLE (and degraded -> ERROR)
        fetchSpy.mockResolvedValueOnce(
            jsonResponse({
                status: 'ok',
                mode: 'real',
                gpuAvailable: false,
                queuedJobs: 0,
                runningJobs: 0,
                version: '0.1.0',
            }),
        );
        const realCpu = await svc.getAiHealth();
        expect(realCpu).toEqual(
            expect.objectContaining({
                backendOnline: true,
                aiServiceReachable: true,
                mode: 'REAL_CPU',
                workerState: 'IDLE',
                deviceName: 'CPU',
                queueDepth: 0,
                lastError: null,
                status: 'ok',
                legacyMode: 'real',
                gpuAvailable: false,
            }),
        );

        // 3) CONFIGURED_MOCK + IDLE
        fetchSpy.mockResolvedValueOnce(
            jsonResponse({
                status: 'ok',
                mode: 'mock',
                gpuAvailable: false,
                queuedJobs: 0,
                runningJobs: 0,
                version: '0.1.0',
            }),
        );
        const configuredMock = await svc.getAiHealth();
        expect(configuredMock).toEqual(
            expect.objectContaining({
                backendOnline: true,
                aiServiceReachable: true,
                mode: 'CONFIGURED_MOCK',
                workerState: 'IDLE',
                deviceName: 'Deterministic Mock',
                queueDepth: 0,
                lastError: null,
                status: 'ok',
                legacyMode: 'mock',
            }),
        );

        // 4) FALLBACK_MOCK (when AI_EXPECTED_MODE=real but worker fell back to mock)
        const expectedRealSvc = createService({ AI_EXPECTED_MODE: 'real' });
        fetchSpy.mockResolvedValueOnce(
            jsonResponse({
                status: 'ok',
                mode: 'mock',
                gpuAvailable: false,
                queuedJobs: 0,
                runningJobs: 0,
                version: '0.1.0',
            }),
        );
        const fallbackMock = await expectedRealSvc.getAiHealth();
        expect(fallbackMock).toEqual(
            expect.objectContaining({
                backendOnline: true,
                aiServiceReachable: true,
                mode: 'FALLBACK_MOCK',
                workerState: 'IDLE',
                deviceName: 'Fallback Mock',
            }),
        );

        // 5) UNREACHABLE + OFFLINE (connection refused)
        const connErr = Object.assign(new Error('fetch failed'), {
            cause: { code: 'ECONNREFUSED' },
        });
        fetchSpy.mockRejectedValueOnce(connErr);
        const unreachable = await svc.getAiHealth();
        expect(unreachable).toEqual(
            expect.objectContaining({
                backendOnline: true,
                aiServiceReachable: false,
                mode: 'UNREACHABLE',
                workerState: 'OFFLINE',
                deviceName: null,
                queueDepth: 0,
                lastError: 'AI worker unreachable (connection refused)',
                status: 'offline',
                legacyMode: null,
            }),
        );
    });

    it('resolves frontend lanUrls (http://<LAN-IP>:5173) while filtering loopback, link-local, and virtual adapters', () => {
        const urls = resolveFrontendLanUrls(5173, {
            'Wi-Fi': [
                {
                    address: '192.168.1.42',
                    netmask: '255.255.255.0',
                    family: 'IPv4',
                    mac: '00:11:22:33:44:55',
                    internal: false,
                    cidr: '192.168.1.42/24',
                },
                {
                    address: 'fe80::1',
                    netmask: 'ffff:ffff:ffff:ffff::',
                    family: 'IPv6',
                    mac: '00:11:22:33:44:55',
                    internal: false,
                    cidr: 'fe80::1/64',
                    scopeid: 1,
                },
            ],
            'vEthernet (WSL)': [
                {
                    address: '172.24.16.1',
                    netmask: '255.255.240.0',
                    family: 'IPv4',
                    mac: '00:15:5d:00:01:02',
                    internal: false,
                    cidr: '172.24.16.1/20',
                },
            ],
            'Loopback Pseudo-Interface 1': [
                {
                    address: '127.0.0.1',
                    netmask: '255.0.0.0',
                    family: 'IPv4',
                    mac: '00:00:00:00:00:00',
                    internal: true,
                    cidr: '127.0.0.1/8',
                },
            ],
            Ethernet: [
                {
                    address: '169.254.10.20',
                    netmask: '255.255.0.0',
                    family: 'IPv4',
                    mac: '00:11:22:33:44:66',
                    internal: false,
                    cidr: '169.254.10.20/16',
                },
                {
                    address: '10.0.0.15',
                    netmask: '255.255.255.0',
                    family: 'IPv4',
                    mac: '00:11:22:33:44:66',
                    internal: false,
                    cidr: '10.0.0.15/24',
                },
            ],
        });

        expect(urls).toEqual(['http://10.0.0.15:5173', 'http://192.168.1.42:5173']);
    });

    it('sanitizes lastError to strip filesystem paths, stack traces, URL credentials, and tokens', async () => {
        const rawTraceback = [
            'Traceback (most recent call last):',
            'Checkpoint missing at C:\\Users\\manht\\models\\TCPFormer_h36m_81.pth and /content/DanceSkillSystem/_external_models/ckpt.pth with key 0123456789abcdef0123456789abcdef and postgresql://dance_skill:secretpw@localhost:5432/dance_skill',
            '    at AiJobsService.getAiHealth (C:\\Users\\manht\\backend\\src\\ai-jobs.service.ts:420:15)',
        ].join('\n');

        const cleaned = sanitizeHealthError(rawTraceback);
        expect(cleaned).not.toContain('C:\\Users');
        expect(cleaned).not.toContain('/content/DanceSkillSystem');
        expect(cleaned).not.toContain('secretpw');
        expect(cleaned).not.toContain('0123456789abcdef0123456789abcdef');
        expect(cleaned).not.toContain('Traceback');
        expect(cleaned).not.toContain('at AiJobsService');
        expect(cleaned).toContain('Checkpoint missing at [path]');

        // Degraded 503 response also sanitizes upstream detail & sets workerState = ERROR
        const svc = createService();
        jest.spyOn(global, 'fetch').mockResolvedValueOnce(
            jsonResponse(
                {
                    status: 'degraded',
                    mode: 'real',
                    gpuAvailable: false,
                    detail: 'Missing weights at /home/ubuntu/weights/yolo11s-pose.pt\n    at load (/home/ubuntu/app.py:12)',
                },
                503,
            ),
        );
        const degraded = await svc.getAiHealth();
        expect(degraded.mode).toBe('REAL_CPU');
        expect(degraded.workerState).toBe('ERROR');
        expect(degraded.lastError).toBe('Missing weights at [path]');
    });
});
