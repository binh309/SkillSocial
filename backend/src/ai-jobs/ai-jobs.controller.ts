import {
    Controller,
    ForbiddenException,
    Get,
    Headers,
    NotFoundException,
    Optional,
    Param,
    UnauthorizedException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.ts';
import { ResponseCode } from '../enums/response-code.enum.ts';
import { AiJobsService, resolveFrontendLanUrls } from './ai-jobs.service.ts';
import { Public } from '../common/decorators/public.decorator.ts';
import { Roles } from '../common/decorators/roles.decorator.ts';

@Controller('ai-jobs')
export class AiJobsController {
    constructor(
        private readonly prisma: PrismaService,
        @Optional() private readonly aiJobsService?: AiJobsService,
    ) {}

    @Public()
    @Get('health')
    async getHealth() {
        if (!this.aiJobsService) {
            return {
                backendOnline: true,
                aiServiceReachable: false,
                mode: 'UNREACHABLE' as const,
                workerState: 'OFFLINE' as const,
                deviceName: null,
                queueDepth: 0,
                lanUrls: resolveFrontendLanUrls(5173),
                lastError: 'AI jobs service is not configured',
                checkedAt: new Date().toISOString(),
                status: 'offline' as const,
                legacyMode: null,
                gpuAvailable: false,
                queuedJobs: 0,
                runningJobs: 0,
                version: null,
            };
        }
        return this.aiJobsService.getAiHealth();
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Get('posts/:postId/latest')
    async getLatestForPost(
        @Param('postId') postId: string,
        @Headers('x-user-token') token?: string,
    ) {
        const user = token
            ? await this.prisma.user.findFirst({ where: { token, status: 'ACTIVE' } })
            : null;
        if (!user) {
            throw new UnauthorizedException({
                code: ResponseCode.TOKEN_INVALID,
                message: 'Valid X-User-Token header is required',
            });
        }
        const post = await this.prisma.post.findUnique({ where: { id: postId } });
        if (!post) {
            throw new NotFoundException({
                code: ResponseCode.POST_NOT_FOUND,
                message: 'Post not found',
            });
        }
        const job = await this.prisma.aiJob.findFirst({
            where: { postId },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            include: { referencePost: { select: { ownerId: true } } },
        });
        if (!job) {
            throw new NotFoundException({
                code: ResponseCode.POST_NOT_FOUND,
                message: 'AI job has not started',
            });
        }
        if (
            user.role !== UserRole.ADMIN &&
            post.ownerId !== user.id &&
            job.referencePost?.ownerId !== user.id
        ) {
            throw new ForbiddenException({
                code: ResponseCode.NOT_ACCESS,
                message: 'You cannot access this AI job',
            });
        }
        const result = job.resultPayload as Record<string, unknown> | null;
        const latest = {
            id: job.id,
            externalJobId: job.externalJobId,
            jobType: job.jobType,
            status: job.status,
            stage: job.stage,
            progress: job.progress,
            score: result?.score ?? null,
            summaryComment: result?.summaryComment ?? null,
            mistakes: result?.mistakes ?? [],
            timeline: result?.timeline ?? [],
            error: job.errorPayload,
            hasReportHtml: Boolean(job.reportHtmlPath),
            hasReportZip: Boolean(job.reportZipPath),
            createdAt: job.createdAt.toISOString(),
            completedAt: job.completedAt?.toISOString() ?? null,
        };
        if (job.status === 'completed') return latest;

        // Keep the latest attempt available for progress/retry screens, alongside the saved result.
        const completed = await this.prisma.aiJob.findFirst({
            where: {
                postId,
                jobType: job.jobType,
                status: 'completed',
                ...(user.role === UserRole.ADMIN || post.ownerId === user.id
                    ? {}
                    : { referencePost: { ownerId: user.id } }),
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        if (!completed) return latest;
        const savedResult = completed.resultPayload as Record<string, unknown> | null;
        return {
            ...latest,
            completedResult: {
                ...latest,
                id: completed.id,
                externalJobId: completed.externalJobId,
                status: completed.status,
                stage: completed.stage,
                progress: completed.progress,
                score: savedResult?.score ?? null,
                summaryComment: savedResult?.summaryComment ?? null,
                mistakes: savedResult?.mistakes ?? [],
                timeline: savedResult?.timeline ?? [],
                error: completed.errorPayload,
                hasReportHtml: Boolean(completed.reportHtmlPath),
                hasReportZip: Boolean(completed.reportZipPath),
                createdAt: completed.createdAt.toISOString(),
                completedAt: completed.completedAt?.toISOString() ?? null,
            },
        };
    }
}
