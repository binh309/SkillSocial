import {
    Controller,
    ConflictException,
    ForbiddenException,
    Get,
    Headers,
    NotFoundException,
    Param,
    Res,
    UnauthorizedException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { Response } from 'express';
import * as fs from 'fs';
import { PrismaService } from '../prisma/prisma.service.ts';
import { ResponseCode } from '../enums/response-code.enum.ts';
import { Public } from '../common/decorators/public.decorator.ts';
import { Roles } from '../common/decorators/roles.decorator.ts';

@Controller('ai-artifacts')
export class AiArtifactsController {
    constructor(private readonly prisma: PrismaService) {}

    private async requireUser(token?: string): Promise<{ id: string; role: UserRole }> {
        const user = token
            ? await this.prisma.user.findFirst({
                  where: { token, status: 'ACTIVE' },
                  select: { id: true, role: true },
              })
            : null;
        if (!user) {
            throw new UnauthorizedException({
                code: ResponseCode.TOKEN_INVALID,
                message: 'Valid X-User-Token header is required',
            });
        }
        return user;
    }

    private assertJobAccess(
        user: { id: string; role: UserRole },
        job: { post: { ownerId: string }; referencePost: { ownerId: string } | null },
    ): void {
        if (
            user.role !== UserRole.ADMIN &&
            job.post.ownerId !== user.id &&
            job.referencePost?.ownerId !== user.id
        ) {
            throw new ForbiddenException({
                code: ResponseCode.NOT_ACCESS,
                message: 'You cannot access this AI report',
            });
        }
    }

    @Public()
    @Get(':postId/pose3d.json')
    async getReferencePose(
        @Param('postId') postId: string,
        @Headers('x-ai-service-key') serviceKey: string | undefined,
        @Headers('x-user-token') userToken: string | undefined,
        @Res() response: Response,
    ) {
        const post = await this.prisma.post.findUnique({
            where: { id: postId },
            select: {
                id: true,
                ownerId: true,
                courseId: true,
                exerciseId: true,
                isLocked: true,
                owner: { select: { role: true, status: true } },
            },
        });
        if (!post) {
            throw new NotFoundException({
                code: ResponseCode.POST_NOT_FOUND,
                message: 'Reference pose is not available',
            });
        }

        const isActiveTeacherReference =
            !post.isLocked &&
            (!post.exerciseId || post.exerciseId.trim() === '') &&
            post.owner.role === UserRole.GV &&
            post.owner.status === 'ACTIVE';

        if (isActiveTeacherReference) {
            const configuredServiceKey = process.env.AI_SERVICE_KEY?.trim();
            if (configuredServiceKey && serviceKey !== configuredServiceKey) {
                // Allow either valid X-AI-Service-Key or an active authenticated user token
                if (!userToken) {
                    throw new UnauthorizedException({
                        code: ResponseCode.TOKEN_INVALID,
                        message: 'Valid X-AI-Service-Key header is required',
                    });
                }
                await this.requireUser(userToken);
            }
        } else {
            // Student submissions (or locked/non-GV posts) strictly require an authorized user token
            const user = await this.requireUser(userToken);
            let isCourseTeacher = false;
            if (user.role === UserRole.GV) {
                if (post.courseId === user.id) {
                    isCourseTeacher = true;
                } else if (post.exerciseId) {
                    const refPost = await this.prisma.post.findUnique({
                        where: { id: post.exerciseId },
                        select: { ownerId: true },
                    });
                    isCourseTeacher = refPost?.ownerId === user.id;
                }
            }
            if (user.role !== UserRole.ADMIN && post.ownerId !== user.id && !isCourseTeacher) {
                throw new ForbiddenException({
                    code: ResponseCode.NOT_ACCESS,
                    message: 'You cannot access this pose artifact',
                });
            }
        }

        const artifact = await this.prisma.referenceArtifact.findUnique({ where: { postId } });
        if (!artifact || !fs.existsSync(artifact.pose3dPath)) {
            throw new NotFoundException({
                code: ResponseCode.POST_NOT_FOUND,
                message: 'Reference pose is not available',
            });
        }
        response.sendFile(artifact.pose3dPath);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Get('jobs/:jobId/pose3d.json')
    async getJobPose3d(
        @Param('jobId') jobId: string,
        @Headers('x-user-token') token: string | undefined,
        @Res() response: Response,
    ) {
        const user = await this.requireUser(token);
        const job = await this.prisma.aiJob.findUnique({
            where: { id: jobId },
            include: {
                post: { select: { ownerId: true } },
                referencePost: { select: { ownerId: true } },
            },
        });
        if (!job?.pose3dPath || !fs.existsSync(job.pose3dPath)) {
            throw new NotFoundException({
                code: ResponseCode.POST_NOT_FOUND,
                message: 'Pose3D artifact is not available',
            });
        }
        this.assertJobAccess(user, job);
        response.sendFile(job.pose3dPath);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Get('jobs/:jobId/report.html')
    async getReportHtml(
        @Param('jobId') jobId: string,
        @Headers('x-user-token') token: string | undefined,
        @Res() response: Response,
    ) {
        const user = await this.requireUser(token);
        const job = await this.prisma.aiJob.findUnique({
            where: { id: jobId },
            include: {
                post: { select: { ownerId: true } },
                referencePost: { select: { ownerId: true } },
            },
        });
        if (!job) {
            throw new NotFoundException({
                code: ResponseCode.POST_NOT_FOUND,
                message: 'HTML report is not available',
            });
        }
        this.assertJobAccess(user, job);
        if (job.status === 'queued' || job.status === 'processing') {
            throw new ConflictException('HTML report is not ready');
        }
        if (job.status !== 'completed' || !job.reportHtmlPath || !fs.existsSync(job.reportHtmlPath)) {
            throw new NotFoundException({ code: ResponseCode.POST_NOT_FOUND, message: 'HTML report is not available' });
        }
        response.sendFile(job.reportHtmlPath);
    }

    @Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)
    @Get('jobs/:jobId/report.zip')
    async getReportZip(
        @Param('jobId') jobId: string,
        @Headers('x-user-token') token: string | undefined,
        @Res() response: Response,
    ) {
        const user = await this.requireUser(token);
        const job = await this.prisma.aiJob.findUnique({
            where: { id: jobId },
            include: {
                post: { select: { ownerId: true } },
                referencePost: { select: { ownerId: true } },
            },
        });
        if (!job) {
            throw new NotFoundException({
                code: ResponseCode.POST_NOT_FOUND,
                message: 'ZIP report is not available',
            });
        }
        this.assertJobAccess(user, job);
        if (job.status === 'queued' || job.status === 'processing') {
            throw new ConflictException('ZIP report is not ready');
        }
        if (job.status !== 'completed' || !job.reportZipPath || !fs.existsSync(job.reportZipPath)) {
            throw new NotFoundException({ code: ResponseCode.POST_NOT_FOUND, message: 'ZIP report is not available' });
        }
        response.download(job.reportZipPath, 'dance-skill-report.zip');
    }
}
