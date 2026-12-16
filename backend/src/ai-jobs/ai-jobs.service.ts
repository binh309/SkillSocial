import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service.ts';
import { SYSTEM_BOT_USER_ID } from '../common/constants/system-bot.constant.ts';

export type AiHealthMode =
    | 'REAL_GPU'
    | 'REAL_CPU'
    | 'CONFIGURED_MOCK'
    | 'FALLBACK_MOCK'
    | 'UNREACHABLE';

export type AiWorkerState = 'IDLE' | 'BUSY' | 'ERROR' | 'OFFLINE';

export interface AiHealthTelemetry {
    backendOnline: boolean;
    aiServiceReachable: boolean;
    mode: AiHealthMode;
    workerState: AiWorkerState;
    deviceName: string | null;
    queueDepth: number;
    lanUrls: string[];
    lastError: string | null;
    checkedAt: string;
    // Backward-compatible legacy fields
    status: 'ok' | 'degraded' | 'offline';
    legacyMode: 'mock' | 'real' | null;
    gpuAvailable: boolean;
    queuedJobs: number;
    runningJobs: number;
    version: string | null;
}

const VIRTUAL_IFACE_REGEX =
    /^(lo|loopback|vethernet|wsl|docker|br-|veth|vmware|vbox|virtualbox|tailscale|zerotier|tun|tap|utun|hamachi|npcap)/i;

export function resolveFrontendLanUrls(
    frontendPort = 5173,
    interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): string[] {
    const urls = new Set<string>();
    for (const [name, entries] of Object.entries(interfaces)) {
        if (!entries || VIRTUAL_IFACE_REGEX.test(name.trim())) {
            continue;
        }
        for (const info of entries) {
            const isIpv4 =
                info.family === 'IPv4' || (info as unknown as { family: number }).family === 4;
            if (!isIpv4 || info.internal) {
                continue;
            }
            const addr = (info.address || '').trim();
            if (!addr || addr.startsWith('127.') || addr.startsWith('169.254.')) {
                continue;
            }
            urls.add(`http://${addr}:${frontendPort}`);
        }
    }
    return [...urls].sort();
}

export function sanitizeHealthError(raw: unknown): string | null {
    if (raw === null || raw === undefined) {
        return null;
    }
    let message = '';
    if (raw instanceof Error) {
        if (raw.name === 'AbortError' || /abort|timed?\s*out/i.test(raw.message)) {
            return 'AI worker health probe timed out';
        }
        const causeCode =
            (raw as { cause?: { code?: string }; code?: string }).cause?.code ||
            (raw as { code?: string }).code;
        if (causeCode === 'ECONNREFUSED' || /ECONNREFUSED|fetch failed/i.test(raw.message)) {
            return 'AI worker unreachable (connection refused)';
        }
        if (
            causeCode === 'ENOTFOUND' ||
            causeCode === 'EAI_AGAIN' ||
            /ENOTFOUND/i.test(raw.message)
        ) {
            return 'AI worker host could not be resolved';
        }
        message = raw.message || 'AI worker error';
    } else if (typeof raw === 'string') {
        message = raw;
    } else {
        return 'AI worker reported an unexpected error';
    }

    // Take first line only (strip stack traces / multi-line Python tracebacks)
    const firstLine = message
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0 && !/^traceback\b|^at\s+/i.test(line));
    if (!firstLine) {
        return 'AI worker reported an internal error';
    }

    const sanitized = firstLine
        // Strip URIs containing embedded credentials (http, https, postgresql, redis, etc.)
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@[^\s]+/gi, '[redacted-url]')
        // Strip Windows absolute paths (e.g. C:\Users\..., D:/models/...)
        .replace(/\b[A-Za-z]:[\\/][^\s'":;,)<>]+/g, '[path]')
        // Strip POSIX multi-segment filesystem paths (e.g. /content/..., /home/user/..., /tmp/...)
        .replace(/(?:^|[\s'"(])(\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+)/g, ' [path]')
        // Strip long token/secret-like hex or bearer strings
        .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[redacted]')
        .replace(/\b[a-f0-9]{32,}\b/gi, '[redacted]')
        .replace(/\s+/g, ' ')
        .trim();

    if (!sanitized) {
        return 'AI worker reported an internal error';
    }
    return sanitized.length > 140 ? `${sanitized.slice(0, 137)}...` : sanitized;
}

type JobType = 'reference' | 'grading';
type JobStatus = 'queued' | 'processing' | 'completed' | 'failed';

interface CreateJobRequest {
    jobType: JobType;
    inputMode: 'monocular' | 'multiview';
    subjectId: string;
    referencePoseUrl?: string;
    videos: { leftUrl: string | null; rightUrl: string | null };
    metadata: Record<string, string>;
    options: { targetFps: number; generateReport: boolean };
}

interface JobArtifacts {
    pose3dUrl: string;
    reportHtmlUrl: string | null;
    reportZipUrl: string | null;
}

interface JobResponse {
    jobId: string;
    jobType: JobType;
    status: JobStatus;
    stage: string;
    progress: number;
    score: number | null;
    summaryComment: string | null;
    mistakes: unknown[];
    timeline: unknown[];
    artifacts: JobArtifacts | null;
    error: { code: string; message: string; stage: string; retryable?: boolean } | null;
    createdAt: string;
    startedAt: string | null;
    completedAt: string | null;
}

interface StoredArtifactPaths {
    pose3dPath: string;
    reportHtmlPath: string | null;
    reportZipPath: string | null;
}

@Injectable()
export class AiJobsService {
    private readonly logger = new Logger(AiJobsService.name);
    private readonly baseUrl: string;
    private readonly apiKey: string;
    private readonly backendPublicBaseUrl: string;
    private readonly artifactStorageDir: string;
    private readonly pollIntervalMs: number;
    private readonly timeoutMs: number;

    constructor(
        private readonly prisma: PrismaService,
        private readonly config: ConfigService,
    ) {
        this.baseUrl = (
            this.config.get<string>('AI_SERVICE_BASE_URL') || 'http://127.0.0.1:8000'
        ).replace(/\/$/, '');
        this.apiKey = this.config.get<string>('AI_API_KEY') || '';
        this.backendPublicBaseUrl = (
            this.config.get<string>('BACKEND_PUBLIC_BASE_URL') ||
            this.config.get<string>('SERVER_URL') ||
            'http://127.0.0.1:3000'
        ).replace(/\/$/, '');
        this.artifactStorageDir = path.resolve(
            process.cwd(),
            this.config.get<string>('AI_ARTIFACT_STORAGE_DIR') || './storage/ai-artifacts',
        );
        this.pollIntervalMs = this.readPositiveInteger('AI_POLL_INTERVAL_MS', 1000);
        this.timeoutMs = this.readPositiveInteger('AI_JOB_TIMEOUT_MS', 300000);
        fs.mkdirSync(this.artifactStorageDir, { recursive: true });
    }

    private readPositiveInteger(key: string, fallback: number): number {
        const value = Number(this.config.get<string>(key));
        return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
    }

    private headers(idempotencyKey?: string): Record<string, string> {
        return {
            accept: 'application/json',
            ...(this.apiKey ? { 'X-API-Key': this.apiKey } : {}),
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        };
    }

    private async parseError(response: Response): Promise<string> {
        const text = await response.text();
        try {
            const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string };
            return parsed.error?.message || parsed.message || text || response.statusText;
        } catch {
            return text || response.statusText;
        }
    }

    private async sleep(): Promise<void> {
        if (this.pollIntervalMs === 0) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
    }

    private parseDate(value: string | null): Date | null {
        if (!value) {
            return null;
        }
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }

    private artifactUrl(url: string): string {
        return new URL(url, `${this.baseUrl}/`).toString();
    }

    private async downloadArtifact(url: string, destination: string): Promise<void> {
        const response = await fetch(this.artifactUrl(url), { headers: this.headers() });
        if (!response.ok) {
            throw new Error(`Artifact download failed: ${await this.parseError(response)}`);
        }
        const content = new Uint8Array(await response.arrayBuffer());
        await fs.promises.writeFile(destination, content);
    }

    private async storeArtifacts(
        internalJobId: string,
        artifacts: JobArtifacts,
    ): Promise<StoredArtifactPaths> {
        const directory = path.join(this.artifactStorageDir, internalJobId);
        await fs.promises.mkdir(directory, { recursive: true });
        const paths: StoredArtifactPaths = {
            pose3dPath: path.join(directory, 'pose3d.json'),
            reportHtmlPath: artifacts.reportHtmlUrl ? path.join(directory, 'report.html') : null,
            reportZipPath: artifacts.reportZipUrl ? path.join(directory, 'report.zip') : null,
        };
        await this.downloadArtifact(artifacts.pose3dUrl, paths.pose3dPath);
        if (artifacts.reportHtmlUrl && paths.reportHtmlPath) {
            await this.downloadArtifact(artifacts.reportHtmlUrl, paths.reportHtmlPath);
        }
        if (artifacts.reportZipUrl && paths.reportZipPath) {
            await this.downloadArtifact(artifacts.reportZipUrl, paths.reportZipPath);
        }
        return paths;
    }

    private async submitAndWait(
        postId: string,
        referencePostId: string | null,
        request: CreateJobRequest,
        explicitRetry: boolean,
    ): Promise<{ internalJobId: string; response: JobResponse; paths: StoredArtifactPaths }> {
        const idempotencyKey = explicitRetry
            ? `${request.jobType}:${postId}:retry:${randomUUID()}`
            : `${request.jobType}:${postId}:v1`;
        const stored = await this.prisma.aiJob.upsert({
            where: { idempotencyKey },
            update: {},
            create: {
                postId,
                referencePostId,
                idempotencyKey,
                jobType: request.jobType,
                requestPayload: request as unknown as Prisma.InputJsonValue,
            },
        });

        if (stored.status === 'completed' && stored.resultPayload && stored.pose3dPath) {
            return {
                internalJobId: stored.id,
                response: stored.resultPayload as unknown as JobResponse,
                paths: {
                    pose3dPath: stored.pose3dPath,
                    reportHtmlPath: stored.reportHtmlPath,
                    reportZipPath: stored.reportZipPath,
                },
            };
        }

        try {
            const createResponse = await fetch(`${this.baseUrl}/v1/jobs`, {
                method: 'POST',
                headers: {
                    ...this.headers(idempotencyKey),
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(request),
            });
            if (!createResponse.ok) {
                throw new Error(
                    `AI job submission failed: ${await this.parseError(createResponse)}`,
                );
            }
            const created = (await createResponse.json()) as {
                jobId: string;
                status: JobStatus;
            };
            await this.prisma.aiJob.updateMany({
                where: { id: stored.id, status: { not: 'completed' } },
                data: { externalJobId: created.jobId, status: created.status },
            });

            const deadline = Date.now() + this.timeoutMs;
            while (Date.now() <= deadline) {
                const statusResponse = await fetch(`${this.baseUrl}/v1/jobs/${created.jobId}`, {
                    headers: this.headers(),
                });
                if (!statusResponse.ok) {
                    throw new Error(
                        `AI job polling failed: ${await this.parseError(statusResponse)}`,
                    );
                }
                const result = (await statusResponse.json()) as JobResponse;
                const isFinalizingArtifacts = result.status === 'completed';
                await this.prisma.aiJob.updateMany({
                    where: { id: stored.id, status: { not: 'completed' } },
                    data: {
                        // Do not expose "completed" until every artifact is durably stored.
                        // Otherwise clients can stop polling before report paths are available.
                        status: isFinalizingArtifacts ? 'processing' : result.status,
                        stage: isFinalizingArtifacts ? 'reporting' : result.stage,
                        progress: isFinalizingArtifacts ? 99 : result.progress,
                        resultPayload: result as unknown as Prisma.InputJsonValue,
                        errorPayload: result.error
                            ? (result.error as unknown as Prisma.InputJsonValue)
                            : undefined,
                        startedAt: this.parseDate(result.startedAt),
                        completedAt: this.parseDate(result.completedAt),
                    },
                });
                if (result.status === 'failed') {
                    throw new Error(result.error?.message || 'AI job failed');
                }
                if (result.status === 'completed') {
                    if (!result.artifacts) {
                        throw new Error('Completed AI job did not return artifacts');
                    }
                    const paths = await this.storeArtifacts(stored.id, result.artifacts);
                    await this.prisma.aiJob.update({
                        where: { id: stored.id },
                        data: {
                            ...paths,
                            status: 'completed',
                            stage: 'completed',
                            progress: 100,
                        },
                    });
                    return { internalJobId: stored.id, response: result, paths };
                }
                await this.sleep();
            }
            throw new Error(`AI job ${created.jobId} timed out`);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            await this.prisma.aiJob.updateMany({
                where: { id: stored.id, status: { not: 'completed' } },
                data: {
                    status: 'failed',
                    stage: 'failed',
                    errorPayload: {
                        code: 'BACKEND_AI_ERROR',
                        message,
                        stage: 'backend',
                    },
                    completedAt: new Date(),
                },
            });
            throw error;
        }
    }

    private inputMode(leftUrl: string | null, rightUrl: string | null): 'monocular' | 'multiview' {
        return leftUrl && rightUrl ? 'multiview' : 'monocular';
    }

    async processReference(postId: string, explicitRetry = false): Promise<void> {
        const post = await this.prisma.post.findUnique({
            where: { id: postId },
            include: { owner: true },
        });
        if (!post || (!post.leftVideo && !post.rightVideo)) {
            throw new Error(`Reference post ${postId} has no usable video`);
        }
        const request: CreateJobRequest = {
            jobType: 'reference',
            inputMode: this.inputMode(post.leftVideo, post.rightVideo),
            subjectId: post.id,
            videos: { leftUrl: post.leftVideo, rightUrl: post.rightVideo },
            metadata: {
                postId: post.id,
                courseId: post.courseId || post.ownerId,
                exerciseId: post.id,
                exerciseTitle: post.content || 'Dance exercise',
                authorName: post.owner.username || post.owner.phonenumber,
            },
            options: { targetFps: 15, generateReport: true },
        };
        const completed = await this.submitAndWait(post.id, null, request, explicitRetry);
        await this.prisma.referenceArtifact.upsert({
            where: { postId: post.id },
            update: {
                aiJobId: completed.internalJobId,
                sourceJobId: completed.response.jobId,
                ...completed.paths,
            },
            create: {
                postId: post.id,
                aiJobId: completed.internalJobId,
                sourceJobId: completed.response.jobId,
                ...completed.paths,
            },
        });
        this.logger.log(`Reference pose ready for post ${post.id}`);
    }

    async processGrading(postId: string, explicitRetry = false): Promise<void> {
        const post = await this.prisma.post.findUnique({
            where: { id: postId },
            include: { owner: true },
        });
        if (!post?.exerciseId || (!post.leftVideo && !post.rightVideo)) {
            throw new Error(`Submission ${postId} is missing its exercise or video`);
        }
        let reference = await this.prisma.referenceArtifact.findUnique({
            where: { postId: post.exerciseId },
        });
        if (!reference) {
            await this.processReference(post.exerciseId);
            reference = await this.prisma.referenceArtifact.findUnique({
                where: { postId: post.exerciseId },
            });
        }
        if (!reference) {
            throw new Error(`Reference pose for exercise ${post.exerciseId} is unavailable`);
        }
        const request: CreateJobRequest = {
            jobType: 'grading',
            inputMode: this.inputMode(post.leftVideo, post.rightVideo),
            subjectId: post.id,
            referencePoseUrl: `${this.backendPublicBaseUrl}/it4788/ai-artifacts/${post.exerciseId}/pose3d.json`,
            videos: { leftUrl: post.leftVideo, rightUrl: post.rightVideo },
            metadata: {
                postId: post.id,
                courseId: post.courseId || '',
                exerciseId: post.exerciseId,
                exerciseTitle: post.content || 'Dance submission',
                authorName: post.owner.username || post.owner.phonenumber,
            },
            options: { targetFps: 15, generateReport: true },
        };
        const completed = await this.submitAndWait(
            post.id,
            post.exerciseId,
            request,
            explicitRetry,
        );
        const result = completed.response;
        const comment = {
                postId: post.id,
                authorId: SYSTEM_BOT_USER_ID,
                content: result.summaryComment,
                score: result.score?.toString() ?? null,
                detailMistakes: JSON.stringify({
                    schemaVersion: '1.0',
                    jobId: completed.internalJobId,
                    summaryComment: result.summaryComment,
                    mistakes: result.mistakes,
                    timeline: result.timeline,
                    artifacts: {
                        pose3dUrl: `/it4788/ai-artifacts/jobs/${completed.internalJobId}/pose3d.json`,
                        reportHtmlUrl: completed.paths.reportHtmlPath
                            ? `/it4788/ai-artifacts/jobs/${completed.internalJobId}/report.html`
                            : null,
                        reportZipUrl: completed.paths.reportZipPath
                            ? `/it4788/ai-artifacts/jobs/${completed.internalJobId}/report.zip`
                            : null,
                    },
                }),
        };
        let published = false;
        try {
            published = await this.prisma.$transaction(async (tx) => {
                // Serialize comment replacement per post. The completed job is already durable.
                await tx.$queryRaw`SELECT id FROM "posts" WHERE id = ${post.id}::uuid FOR UPDATE`;
                const newest = await tx.aiJob.findFirst({
                    where: { postId: post.id, jobType: 'grading', status: 'completed' },
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                    select: { id: true },
                });
                if (newest?.id !== completed.internalJobId) return false;
                const where = { postId: post.id, authorId: SYSTEM_BOT_USER_ID };
                const existing = await tx.comment.findMany({ where, select: { detailMistakes: true } });
                if (existing.length === 1 && existing[0].detailMistakes === comment.detailMistakes) return false;
                await tx.comment.deleteMany({ where });
                await tx.comment.create({ data: comment });
                return true;
            });
        } catch (error) {
            this.logger.warn(`Completed grading ${completed.internalJobId} could not publish its comment: ${error}`);
        }
        if (published && this.prisma.notification?.create) {
            const scoreLabel =
                typeof result.score === 'number' ? ` (Score: ${result.score.toFixed(1)}/100)` : '';
            try {
                await this.prisma.notification.create({
                    data: {
                        userId: post.ownerId,
                        actorId: SYSTEM_BOT_USER_ID,
                        type: 'comment',
                        objectId: post.id,
                        title: `AI grading completed for your practice submission${scoreLabel}`,
                        avatar: 'default_avatar.jpg',
                        groupType: 2,
                        isRead: false,
                    },
                });
            } catch (err) {
                this.logger.warn(
                    `Could not create grading notification for post ${post.id}: ${String(err)}`,
                );
            }
        }
        this.logger.log(`Grading completed for submission ${post.id}`);
    }

    async getAiHealth(): Promise<AiHealthTelemetry> {
        const checkedAt = new Date().toISOString();
        const frontendPort = this.readPositiveInteger('FRONTEND_PORT', 5173) || 5173;
        const lanUrls = resolveFrontendLanUrls(frontendPort);
        const expectedMode = (this.config.get<string>('AI_EXPECTED_MODE') || '')
            .trim()
            .toLowerCase();
        const fallbackMockEnabled =
            (this.config.get<string>('AI_FALLBACK_MOCK') || '').trim().toLowerCase() === 'true';

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2500);
        try {
            const response = await fetch(`${this.baseUrl}/v1/health`, {
                method: 'GET',
                headers: { accept: 'application/json' },
                signal: controller.signal,
            });
            const payload = (await response.json()) as {
                status?: string;
                mode?: string;
                fallbackMock?: boolean;
                gpuAvailable?: boolean;
                deviceName?: string | null;
                queuedJobs?: number;
                runningJobs?: number;
                version?: string;
                lastError?: string | null;
                detail?: string;
                error?: { message?: string } | string;
            };

            const legacyMode =
                payload.mode === 'real' || payload.mode === 'mock' ? payload.mode : null;
            const gpuAvailable = Boolean(payload.gpuAvailable);
            const queuedJobs = Math.max(0, Number(payload.queuedJobs ?? 0) || 0);
            const runningJobs = Math.max(0, Number(payload.runningJobs ?? 0) || 0);
            const queueDepth = queuedJobs;

            const isOk = response.ok && payload.status === 'ok';
            const isDegraded = payload.status === 'degraded' || response.status === 503;

            if (!isOk && !isDegraded) {
                const rawErr =
                    (typeof payload.error === 'object' ? payload.error?.message : payload.error) ||
                    payload.lastError ||
                    payload.detail ||
                    `AI worker returned HTTP ${response.status}`;
                return {
                    backendOnline: true,
                    aiServiceReachable: false,
                    mode: fallbackMockEnabled ? 'FALLBACK_MOCK' : 'UNREACHABLE',
                    workerState: fallbackMockEnabled ? 'IDLE' : 'OFFLINE',
                    deviceName: fallbackMockEnabled ? 'Fallback Mock' : null,
                    queueDepth: 0,
                    lanUrls,
                    lastError: sanitizeHealthError(rawErr),
                    checkedAt,
                    status: fallbackMockEnabled ? 'degraded' : 'offline',
                    legacyMode: fallbackMockEnabled ? 'mock' : null,
                    gpuAvailable: false,
                    queuedJobs: 0,
                    runningJobs: 0,
                    version: null,
                };
            }

            let mode: AiHealthMode;
            let deviceName: string | null;
            const cleanUpstreamDevice =
                typeof payload.deviceName === 'string' && payload.deviceName.trim()
                    ? sanitizeHealthError(payload.deviceName.trim())
                    : null;

            if (legacyMode === 'real') {
                mode = gpuAvailable ? 'REAL_GPU' : 'REAL_CPU';
                deviceName = cleanUpstreamDevice || (gpuAvailable ? 'CUDA GPU' : 'CPU');
            } else if (legacyMode === 'mock') {
                const isFallback = Boolean(payload.fallbackMock) || expectedMode === 'real';
                mode = isFallback ? 'FALLBACK_MOCK' : 'CONFIGURED_MOCK';
                deviceName =
                    cleanUpstreamDevice || (isFallback ? 'Fallback Mock' : 'Deterministic Mock');
            } else {
                mode = 'UNREACHABLE';
                deviceName = null;
            }

            const workerState: AiWorkerState =
                mode === 'UNREACHABLE'
                    ? 'OFFLINE'
                    : isDegraded
                      ? 'ERROR'
                      : runningJobs > 0 || queuedJobs > 0
                        ? 'BUSY'
                        : 'IDLE';

            const rawIssue = isDegraded
                ? (typeof payload.error === 'object' ? payload.error?.message : payload.error) ||
                  payload.lastError ||
                  payload.detail ||
                  'AI worker reported degraded state (checkpoints or runtime not ready)'
                : payload.lastError || null;

            return {
                backendOnline: true,
                aiServiceReachable: mode !== 'UNREACHABLE',
                mode,
                workerState,
                deviceName,
                queueDepth,
                lanUrls,
                lastError: rawIssue ? sanitizeHealthError(rawIssue) : null,
                checkedAt,
                status: mode === 'UNREACHABLE' ? 'offline' : isDegraded ? 'degraded' : 'ok',
                legacyMode,
                gpuAvailable,
                queuedJobs,
                runningJobs,
                version: payload.version ?? null,
            };
        } catch (error) {
            return {
                backendOnline: true,
                aiServiceReachable: false,
                mode: fallbackMockEnabled ? 'FALLBACK_MOCK' : 'UNREACHABLE',
                workerState: fallbackMockEnabled ? 'IDLE' : 'OFFLINE',
                deviceName: fallbackMockEnabled ? 'Fallback Mock' : null,
                queueDepth: 0,
                lanUrls,
                lastError: sanitizeHealthError(error),
                checkedAt,
                status: fallbackMockEnabled ? 'degraded' : 'offline',
                legacyMode: fallbackMockEnabled ? 'mock' : null,
                gpuAvailable: false,
                queuedJobs: 0,
                runningJobs: 0,
                version: null,
            };
        } finally {
            clearTimeout(timer);
        }
    }
}
