import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma, Post, User } from '@prisma/client';
import { ResponseCode } from '../enums/response-code.enum';
import { IPostQuery, IPostCommand, PostResponse } from './posts.interfaces.ts';
import { ApiException } from '../common/exceptions/api.exception.ts';

import { MediaService } from './media.service';
import { EventsGateway } from '../events/events.gateway.ts';
import { SearchService } from '../search/search.service.ts';
import { AiJobsService } from '../ai-jobs/ai-jobs.service.ts';
import 'multer';

// Fixed UUID of the system bot user seeded via migration.
// This account is the author of all auto-generated score comments.
const SYSTEM_BOT_USER_ID = '00000000-0000-0000-0000-000000000001';
const MAX_WORD_COUNT = 500;

function countWords(text?: string): number {
    if (!text) {
        return 0;
    }
    const trimmed = text.trim();
    if (!trimmed) {
        return 0;
    }
    return trimmed.split(/\s+/).filter(Boolean).length;
}

function assertWordLimit(text: string | undefined, label: string): void {
    if (countWords(text) > MAX_WORD_COUNT) {
        throw new ApiException(
            ResponseCode.INVALID_PARAMETER_VALUE,
            `${label} must not exceed ${MAX_WORD_COUNT} words`,
        );
    }
}

function sanitizeTagToken(raw: string): string {
    const cleaned = raw
        .trim()
        .replace(/^#+/, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_]+/gu, '_')
        .replace(/^_+|_+$/g, '');
    return cleaned.slice(0, 32) || 'lesson';
}

function prependMissingHashtags(content: string, tags: string[]): string {
    const existing = new Set(
        (content.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.toLowerCase()),
    );
    const missing = tags
        .map((t) => (t.startsWith('#') ? t.toLowerCase() : `#${sanitizeTagToken(t)}`))
        .filter((t, idx, arr) => t.length > 1 && arr.indexOf(t) === idx && !existing.has(t));
    if (missing.length === 0) {
        return content;
    }
    const prefix = missing.join(' ');
    return content.trim() ? `${prefix} ${content.trim()}` : prefix;
}

interface PostWithThumbs {
    leftVideoThumb?: string | null;
    rightVideoThumb?: string | null;
}

@Injectable()
export class PostsService implements IPostQuery, IPostCommand {
    constructor(
        private prisma: PrismaService,
        private mediaService: MediaService,
        private eventsGateway: EventsGateway,
        private searchService: SearchService,
        @Optional() private readonly aiJobsService?: AiJobsService,
    ) {}

    async addPost(
        token: string,
        left_video?: Express.Multer.File,
        right_video?: Express.Multer.File,
        described?: string,
        device_slave?: string,
        course_id?: string,
        exercise_id?: string,
        device_master?: string,
        reference_post_id?: string,
        exercise_tag?: string,
    ) {
        // Validate token - get user from token
        const user = await this.prisma.user.findFirst({
            where: { token },
        });

        if (!user) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }

        // Check if user account is active
        if (user.status !== 'ACTIVE') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        // ADMIN is strictly moderation/management and cannot publish course/student posts
        if (user.role === 'ADMIN') {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                'Administrators cannot create lesson or practice posts',
                HttpStatus.FORBIDDEN,
            );
        }

        // Enforce Slide 24 500-word limit on post descriptions
        assertWordLimit(described, 'Post content');

        // Monocular submissions are valid; reject only when both views are missing.
        if (!left_video && !right_video) {
            throw new ApiException(
                ResponseCode.MISSING_PARAMETER,
                'At least one of left_video or right_video is required',
            );
        }

        let effectiveExerciseId = exercise_id || reference_post_id;
        let effectiveCourseId = course_id;
        let generatedTeacherPostId: string | undefined;
        let submissionTeacherId: string | null = null;
        const autoHashtags: string[] = [];

        if (user.role === 'HV') {
            // If student is posting, exercise_id (or reference_post_id) is mandatory
            if (!effectiveExerciseId || (!effectiveCourseId && !reference_post_id)) {
                throw new ApiException(
                    ResponseCode.MISSING_PARAMETER,
                    'exercise_id and course_id are required for students',
                );
            }

            // Check if the exercise post exists
            const exercisePost = await this.prisma.post.findUnique({
                where: { id: effectiveExerciseId },
                include: { owner: true },
            });

            if (!exercisePost) {
                throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Exercise post not found');
            }

            if (exercisePost.owner.role !== 'GV') {
                throw new ApiException(
                    ResponseCode.INVALID_PARAMETER_VALUE,
                    'Students can only submit assignments to teacher posts',
                );
            }

            if (!effectiveCourseId) {
                effectiveCourseId = exercisePost.ownerId;
            }

            // Requirement states: course_id must match teacher's ID (the owner of the exercise post)
            if (effectiveCourseId !== exercisePost.ownerId) {
                throw new ApiException(
                    ResponseCode.INVALID_PARAMETER_VALUE,
                    'course_id must match the owner of the exercise post',
                );
            }

            // Require active enrollment between the student and the reference lesson's teacher
            const enrollment = await this.prisma.enrollment.findUnique({
                where: {
                    studentId_teacherId: {
                        studentId: user.id,
                        teacherId: exercisePost.ownerId,
                    },
                },
            });
            if (!enrollment) {
                throw new ApiException(
                    ResponseCode.NOT_ACCESS,
                    'You must be enrolled in this course to submit an assignment',
                    HttpStatus.FORBIDDEN,
                );
            }
            submissionTeacherId = exercisePost.ownerId;

            // Inherit or derive matching course + exercise hashtags (Slide 6)
            const refTags = Array.isArray(exercisePost.hashtags) ? exercisePost.hashtags : [];
            const refCourseTag = refTags.find((t) => t.startsWith('#course_'));
            const refExerciseTag = refTags.find((t) => t.startsWith('#ex_'));
            autoHashtags.push(
                refCourseTag || `#course_${sanitizeTagToken(effectiveCourseId.slice(0, 8))}`,
                refExerciseTag ||
                    `#ex_${sanitizeTagToken(exercise_tag || effectiveExerciseId.slice(0, 8))}`,
            );
        } else if (user.role === 'GV') {
            if (effectiveExerciseId?.trim()) {
                throw new ApiException(
                    ResponseCode.INVALID_PARAMETER_VALUE,
                    'Teacher reference lessons cannot reference another exercise or submission',
                    HttpStatus.BAD_REQUEST,
                );
            }
            effectiveExerciseId = undefined;

            // Canonical one-course-per-teacher invariant: course_id is strictly the teacher's own user ID
            const requestedCourseId = course_id?.trim();
            if (requestedCourseId && requestedCourseId !== user.id) {
                throw new ApiException(
                    ResponseCode.NOT_ACCESS,
                    'Teachers can only have one course and cannot publish under another course ID',
                    HttpStatus.FORBIDDEN,
                );
            }
            effectiveCourseId = user.id;
            generatedTeacherPostId = randomUUID();

            // Auto-prepend course & exercise hashtags on teacher posts using the new reference's own ID (Slide 24)
            const courseKey = sanitizeTagToken(user.id.slice(0, 8));
            const exKey = sanitizeTagToken(exercise_tag || generatedTeacherPostId.slice(0, 8));
            autoHashtags.push(`#course_${courseKey}`, `#ex_${exKey}`);
        }

        // Validate newly uploaded video files before any permanent persistence or AI job scheduling
        if (typeof this.mediaService.validateVideoFile === 'function') {
            if (left_video) {
                await this.mediaService.validateVideoFile(left_video);
            }
            if (right_video) {
                await this.mediaService.validateVideoFile(right_video);
            }
        }

        // Upload videos to media server
        let leftVideoUrl = '';
        let rightVideoUrl = '';
        let leftVideoThumbUrl = '';
        let rightVideoThumbUrl = '';

        if (left_video) {
            leftVideoUrl = await this.mediaService.uploadFile(left_video);
            try {
                leftVideoThumbUrl = await this.mediaService.generateAndUploadThumbnail(
                    left_video,
                    leftVideoUrl,
                );
            } catch (err) {
                console.error('Failed to generate thumbnail for left video:', err);
            }
        }
        if (right_video) {
            rightVideoUrl = await this.mediaService.uploadFile(right_video);
            try {
                rightVideoThumbUrl = await this.mediaService.generateAndUploadThumbnail(
                    right_video,
                    rightVideoUrl,
                );
            } catch (err) {
                console.error('Failed to generate thumbnail for right video:', err);
            }
        }

        // Create media array with video URLs
        const media: string[] = [];
        if (leftVideoUrl) {
            media.push(leftVideoUrl);
        }
        if (rightVideoUrl) {
            media.push(rightVideoUrl);
        }

        const finalContent = prependMissingHashtags(described || '', autoHashtags);
        const extractedHashtags = finalContent
            ? (finalContent.match(/#[\p{L}\p{N}_]+/gu) || []).map((t: string) => t.toLowerCase())
            : [];
        const uniqueHashtags = Array.from(new Set(extractedHashtags));

        // Create the post
        const post = await this.prisma.post.create({
            data: {
                ...(generatedTeacherPostId ? { id: generatedTeacherPostId } : {}),
                ownerId: user.id,
                content: finalContent,
                media,
                hashtags: uniqueHashtags,
                courseId: effectiveCourseId || null,
                exerciseId: user.role === 'GV' ? null : effectiveExerciseId || null,
                deviceMaster: device_master || null,
                deviceSlave: device_slave || null,
                leftVideo: leftVideoUrl || null,
                rightVideo: rightVideoUrl || null,
                leftVideoThumb: leftVideoThumbUrl || null,
                rightVideoThumb: rightVideoThumbUrl || null,
            },
        });

        await this.searchService.indexPost(post);

        // Trigger pose grading in background if this is a student's submission to a teacher's exercise
        if (user.role === 'HV' && (post.exerciseId || effectiveExerciseId)) {
            this.triggerPoseGrading(post.id).catch((err) => {
                console.error('[PoseGrade] Background grading initialization failed:', err);
            });

            if (
                submissionTeacherId &&
                submissionTeacherId !== user.id &&
                this.prisma.pushSetting &&
                this.prisma.notification
            ) {
                try {
                    const isBlocked = await this.isBilateralBlock(user.id, submissionTeacherId);
                    if (!isBlocked) {
                        let teacherPushSetting = await this.prisma.pushSetting.findUnique({
                            where: { userId: submissionTeacherId },
                        });
                        if (!teacherPushSetting) {
                            teacherPushSetting = await this.prisma.pushSetting.upsert({
                                where: { userId: submissionTeacherId },
                                update: {},
                                create: { userId: submissionTeacherId },
                            });
                        }
                        if (
                            teacherPushSetting &&
                            teacherPushSetting.notificationOn === 1 &&
                            teacherPushSetting.video === 1
                        ) {
                            const notification = await this.prisma.notification.create({
                                data: {
                                    userId: submissionTeacherId,
                                    actorId: user.id,
                                    type: 'new_post',
                                    objectId: post.id,
                                    title: `${user.username || 'Student'} submitted a practice video`,
                                    avatar: user.avatar || 'default_avatar.jpg',
                                    groupType: 1,
                                    isRead: false,
                                },
                            });
                            this.eventsGateway?.sendPushNotification(submissionTeacherId, {
                                type: notification.type,
                                object_id: notification.objectId,
                                title: notification.title,
                                notificationId: notification.id,
                                created: notification.createdAt.toISOString(),
                                avatar: notification.avatar,
                                group: notification.groupType.toString(),
                                read: '0',
                            });
                        }
                    }
                } catch {
                    // Non-blocking teacher notification
                }
            }
        }

        if (user.role === 'GV' && this.aiJobsService) {
            this.aiJobsService.processReference(post.id).catch((err) => {
                console.error('[PoseGrade] Background reference initialization failed:', err);
            });
        }

        if (user.role === 'GV') {
            try {
                const enrollments = await this.prisma.enrollment.findMany({
                    where: { teacherId: user.id },
                    include: { student: { include: { pushSetting: true } } },
                });

                const notificationsToCreate: {
                    userId: string;
                    actorId: string;
                    type: string;
                    objectId: string;
                    title: string;
                    avatar: string | null;
                    groupType: number;
                    isRead: boolean;
                }[] = [];

                for (const enrollment of enrollments) {
                    const student = enrollment.student;
                    let pushSetting = student.pushSetting;
                    if (!pushSetting) {
                        // Use upsert to avoid Unique constraint violation on concurrent requests
                        pushSetting = await this.prisma.pushSetting.upsert({
                            where: { userId: student.id },
                            update: {},
                            create: { userId: student.id },
                        });
                    }
                    const canSend =
                        pushSetting && pushSetting.notificationOn === 1 && pushSetting.video === 1;

                    if (canSend) {
                        const title = exercise_id
                            ? `${user.username || 'Teacher'} posted a new exercise`
                            : `${user.username || 'Teacher'} published a new lesson`;

                        notificationsToCreate.push({
                            userId: student.id,
                            actorId: user.id,
                            type: 'new_post',
                            objectId: post.id,
                            title,
                            avatar: user.avatar,
                            groupType: 1,
                            isRead: false,
                        });
                    }
                }

                if (notificationsToCreate.length > 0) {
                    Promise.all(
                        notificationsToCreate.map(async (n) => {
                            try {
                                const notification = await this.prisma.notification.create({
                                    data: n,
                                });
                                this.eventsGateway.sendPushNotification(n.userId, {
                                    type: notification.type,
                                    object_id: notification.objectId,
                                    title: notification.title,
                                    notificationId: notification.id,
                                    created: notification.createdAt.toISOString(),
                                    avatar: notification.avatar,
                                    group: notification.groupType.toString(),
                                    read: '0',
                                });
                            } catch {
                                // Ignore error for individual notification
                            }
                        }),
                    ).catch(() => {});
                }
            } catch (error) {
                console.error('Lỗi khi xử lý notification cho GV', error);
            }
        }

        return {
            id: post.id,
        };
    }

    async editPost(
        token: string,
        postId: string,
        described?: string,
        video_indices?: string,
        left_video?: Express.Multer.File,
        right_video?: Express.Multer.File,
    ) {
        // 1. Validate token - get user
        const user = await this.prisma.user.findFirst({
            where: { token },
        });

        if (!user) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }

        // 2. Check if user account is active
        if (user.status !== 'ACTIVE') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        // Enforce Slide 24 500-word limit on edited content
        assertWordLimit(described, 'Post content');

        // 3. Get the post
        const post = await this.prisma.post.findUnique({
            where: { id: postId },
        });

        if (!post) {
            throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Post not found');
        }

        // 4. Check if the user owns this post (both HV and GV may only edit their own posts)
        if (post.ownerId !== user.id) {
            throw new ApiException(ResponseCode.NOT_ACCESS, 'You do not own this post');
        }

        // 5. Teacher restriction (Slide 28): published reference posts cannot be edited
        if (user.role === 'GV') {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                'Teachers cannot edit published reference posts',
                HttpStatus.FORBIDDEN,
            );
        }

        // 7. Parse video_indices to determine which videos to delete
        const videosToDelete: string[] = [];

        if (video_indices) {
            const indices = video_indices.split(',').map((s) => s.trim().toLowerCase());

            for (const index of indices) {
                if (index === 'l' || index === 'left') {
                    videosToDelete.push('left');
                } else if (index === 'r' || index === 'right') {
                    videosToDelete.push('right');
                } else if (index === 'all' || index === 'lr') {
                    videosToDelete.push('left');
                    videosToDelete.push('right');
                } else if (index === '0' || index === '1') {
                    const idx = parseInt(index, 10);
                    if (post.media && post.media[idx]) {
                        const url = post.media[idx];
                        if (url === post.leftVideo) {
                            videosToDelete.push('left');
                        } else if (url === post.rightVideo) {
                            videosToDelete.push('right');
                        }
                    }
                }
            }
        }

        // 8. Validate video retention/replacement logic (C19 + TC 6/7/8)
        const hasLeftVideoToDelete = videosToDelete.includes('left');
        const hasRightVideoToDelete = videosToDelete.includes('right');
        const hasLeftVideoToAdd = !!left_video;
        const hasRightVideoToAdd = !!right_video;

        const nextHasLeft = hasLeftVideoToAdd || (Boolean(post.leftVideo) && !hasLeftVideoToDelete);
        const nextHasRight =
            hasRightVideoToAdd || (Boolean(post.rightVideo) && !hasRightVideoToDelete);

        // Reject deletions that leave zero videos on the post (preserves TC 6/7 while allowing 2-view -> 1-view)
        if (!nextHasLeft && !nextHasRight && (post.leftVideo || post.rightVideo)) {
            throw new ApiException(
                ResponseCode.INVALID_PARAMETER_VALUE,
                'Must provide replacement video or retain at least one video view',
            );
        }

        const videoChanged =
            hasLeftVideoToAdd ||
            hasRightVideoToAdd ||
            hasLeftVideoToDelete ||
            hasRightVideoToDelete;

        // Recheck active enrollment before uploading media or triggering a new grading job
        if (user.role === 'HV' && videoChanged && post.exerciseId) {
            await this.assertStudentEnrolledInReference(
                user.id,
                post.exerciseId,
                'regrade this submission',
            );
        }

        // Validate only newly uploaded replacement/additional videos (preserve historical videos)
        if (typeof this.mediaService.validateVideoFile === 'function') {
            if (hasLeftVideoToAdd) {
                await this.mediaService.validateVideoFile(left_video);
            }
            if (hasRightVideoToAdd) {
                await this.mediaService.validateVideoFile(right_video);
            }
        }

        // 9. Build the updated media array
        let finalLeftVideo = post.leftVideo;
        let finalRightVideo = post.rightVideo;

        let leftVideoThumbUrl = (post as unknown as PostWithThumbs).leftVideoThumb;
        let rightVideoThumbUrl = (post as unknown as PostWithThumbs).rightVideoThumb;

        if (hasLeftVideoToAdd) {
            const url = await this.mediaService.uploadFile(left_video);
            finalLeftVideo = url;
            try {
                leftVideoThumbUrl = await this.mediaService.generateAndUploadThumbnail(
                    left_video,
                    url,
                );
            } catch (err) {
                console.error('Failed to generate left video thumb on edit:', err);
                leftVideoThumbUrl = null;
            }
        } else if (hasLeftVideoToDelete) {
            finalLeftVideo = null;
            leftVideoThumbUrl = null;
        }

        if (hasRightVideoToAdd) {
            const url = await this.mediaService.uploadFile(right_video);
            finalRightVideo = url;
            try {
                rightVideoThumbUrl = await this.mediaService.generateAndUploadThumbnail(
                    right_video,
                    url,
                );
            } catch (err) {
                console.error('Failed to generate right video thumb on edit:', err);
                rightVideoThumbUrl = null;
            }
        } else if (hasRightVideoToDelete) {
            finalRightVideo = null;
            rightVideoThumbUrl = null;
        }

        const newMedia: string[] = [];
        if (finalLeftVideo) {
            newMedia.push(finalLeftVideo);
        }
        if (finalRightVideo) {
            newMedia.push(finalRightVideo);
        }

        // Ensure at least one video exists
        if (newMedia.length === 0 && (post.leftVideo || post.rightVideo)) {
            throw new ApiException(
                ResponseCode.INVALID_PARAMETER_VALUE,
                'Post must have at least one video',
            );
        }

        let finalContent = post.content;
        let uniqueHashtags = post.hashtags || [];
        if (described !== undefined) {
            finalContent = described;
            if (user.role === 'HV' && post.exerciseId) {
                const refPost = await this.prisma.post.findUnique({
                    where: { id: post.exerciseId },
                    select: { ownerId: true, hashtags: true },
                });
                const refTags = Array.isArray(refPost?.hashtags) ? refPost.hashtags : [];
                const existingPostTags = Array.isArray(post.hashtags) ? post.hashtags : [];
                const courseOwnerId = refPost?.ownerId || post.courseId;
                const authoritativeCourseTag =
                    refTags.find((t) => t.startsWith('#course_')) ||
                    existingPostTags.find((t) => t.startsWith('#course_')) ||
                    (courseOwnerId
                        ? `#course_${sanitizeTagToken(courseOwnerId.slice(0, 8))}`
                        : '');
                const authoritativeExTag =
                    refTags.find((t) => t.startsWith('#ex_')) ||
                    existingPostTags.find((t) => t.startsWith('#ex_')) ||
                    `#ex_${sanitizeTagToken(post.exerciseId.slice(0, 8))}`;
                const authoritativeTags = [authoritativeCourseTag, authoritativeExTag].filter(
                    Boolean,
                );
                finalContent = prependMissingHashtags(described, authoritativeTags);
            }
            const extractedHashtags = (finalContent.match(/#[\p{L}\p{N}_]+/gu) || []).map(
                (t: string) => t.toLowerCase(),
            );
            uniqueHashtags = Array.from(new Set(extractedHashtags));
        }

        // 10. Update the post
        const updatedPost = await this.prisma.post.update({
            where: { id: postId },
            data: {
                content: finalContent,
                hashtags: uniqueHashtags,
                media: newMedia,
                leftVideo: finalLeftVideo,
                rightVideo: finalRightVideo,
                leftVideoThumb: leftVideoThumbUrl,
                rightVideoThumb: rightVideoThumbUrl,
            },
        });

        await this.searchService.indexPost(updatedPost);

        if (videoChanged && this.aiJobsService) {
            if (user.role === 'HV' && (updatedPost.exerciseId || post.exerciseId)) {
                this.aiJobsService.processGrading(updatedPost.id, true).catch((err) => {
                    console.error('[PoseGrade] Background re-grading on student edit failed:', err);
                });
            }
        }

        return {
            id: updatedPost.id,
        };
    }

    async deletePost(token: string, postId: string) {
        if (!token) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }

        const user = await this.prisma.user.findFirst({
            where: { token },
        });
        if (!user) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }
        if (user.status !== 'ACTIVE') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        const post = await this.prisma.post.findUnique({
            where: { id: postId },
        });
        if (!post) {
            throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Post not found');
        }
        // Slide 29 & Slide 31:
        // - ADMIN may delete any post for moderation.
        // - Students (HV) may delete only their own posts.
        // - Teachers (GV) cannot delete published reference posts.
        if (user.role !== 'ADMIN') {
            if (user.role === 'GV') {
                throw new ApiException(
                    ResponseCode.NOT_ACCESS,
                    'Teachers cannot delete published reference posts',
                    HttpStatus.FORBIDDEN,
                );
            }
            if (post.ownerId !== user.id) {
                throw new ApiException(
                    ResponseCode.NOT_ACCESS,
                    'You do not own this post',
                    HttpStatus.FORBIDDEN,
                );
            }
        }

        await this.prisma.post.delete({
            where: { id: postId },
        });
        await this.searchService.removePost(postId);
        return { message: 'Post deleted successfully' };
    }

    async getPost(token: string, postId: string, user_id?: string) {
        if (!token) {
            throw new ApiException(
                ResponseCode.TOKEN_INVALID,
                'Token is invalid',
                HttpStatus.UNAUTHORIZED,
            );
        }

        const requester = await this.prisma.user.findFirst({
            where: { token },
        });

        if (!requester) {
            throw new ApiException(
                ResponseCode.TOKEN_INVALID,
                'Token is invalid',
                HttpStatus.UNAUTHORIZED,
            );
        }

        if (requester.status === 'LOCKED') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        // Determine effective viewer (cross-user view impersonation is strictly ADMIN-only)
        let viewer = requester;
        if (user_id && user_id !== requester.id) {
            if (requester.role !== 'ADMIN') {
                throw new ApiException(ResponseCode.NOT_ACCESS, 'Not access', HttpStatus.FORBIDDEN);
            }
            try {
                const targetUser = await this.prisma.user.findUnique({
                    where: { id: user_id },
                });
                if (!targetUser) {
                    throw new ApiException(
                        ResponseCode.INVALID_PARAMETER_VALUE,
                        'Invalid parameter value',
                    );
                }
                viewer = targetUser;
            } catch (err) {
                if (err instanceof ApiException) {
                    throw err;
                }
                throw new ApiException(
                    ResponseCode.INVALID_PARAMETER_VALUE,
                    'Invalid parameter value',
                );
            }
        }

        let post: (Post & { owner: User }) | null = null;
        try {
            post = await this.prisma.post.findUnique({
                where: { id: postId },
                include: {
                    owner: true,
                },
            });
        } catch {
            throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Post not found');
        }

        if (!post) {
            throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Post not found');
        }

        // Check if post is locked (violation) -> Return 9992 as per Test Case 3
        if (post.isLocked) {
            throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Post not found');
        }

        // Check if the post owner has blocked the viewer
        const isBlockedRelation = await this.prisma.block.findFirst({
            where: {
                blockerId: post.ownerId,
                blockedId: viewer.id,
            },
        });

        const is_blocked = isBlockedRelation ? '1' : '0';

        // Calculate counts
        const commentCount = await this.prisma.comment.count({ where: { postId: post.id } });
        const likeCount = post.likeIds?.length || 0;
        const isLiked = (post.likeIds || []).includes(viewer.id);

        // Lecturer and Author
        const author = {
            id: post.owner.id,
            name: post.owner.username || 'Người dùng',
            avatar: post.owner.avatar || 'default_avatar.jpg',
        };

        let lecturer: { id: string; name: string; avatar: string } | undefined;
        // Add lecturer info if exercise_id exists and author != lecturer
        if (post.exerciseId && post.ownerId !== post.courseId && post.courseId) {
            try {
                const lecturerUser = await this.prisma.user.findFirst({
                    where: { id: post.courseId },
                });
                if (lecturerUser) {
                    lecturer = {
                        id: lecturerUser.id,
                        name: lecturerUser.username || 'Giảng viên',
                        avatar: lecturerUser.avatar || 'default_lecturer_avatar.jpg',
                    };
                }
            } catch {
                // Ignore: courseId may not be a valid UUID
            }
        }

        // [Test Case 4]: If blocked, return empty fields except id and is_blocked
        const responseData: PostResponse = {
            id: post.id,
            is_blocked,
        };

        if (is_blocked === '0') {
            responseData.described = post.content || '';
            responseData.created = Math.floor(post.createdAt.getTime() / 1000).toString();
            responseData.modified = Math.floor(post.updatedAt.getTime() / 1000).toString();
            responseData.like = likeCount.toString();
            responseData.comment = commentCount.toString();
            responseData.is_liked = isLiked ? '1' : '0';
            responseData.video = post.media.map((url, index) => {
                let thumbUrl = '';
                let side: 'left' | 'right' | undefined;
                const postWithThumbs = post as unknown as PostWithThumbs;
                if (url === post.leftVideo) {
                    side = 'left';
                    if (postWithThumbs.leftVideoThumb) {
                        thumbUrl = this.mediaService.getProxiedUrl(postWithThumbs.leftVideoThumb);
                    }
                } else if (url === post.rightVideo) {
                    side = 'right';
                    if (postWithThumbs.rightVideoThumb) {
                        thumbUrl = this.mediaService.getProxiedUrl(postWithThumbs.rightVideoThumb);
                    }
                }
                return {
                    url: this.mediaService.getProxiedUrl(url),
                    thumb: thumbUrl || `thumbnail_${index}.jpg`,
                    ...(side ? { side } : {}),
                };
            });
            responseData.left_video = post.leftVideo
                ? this.mediaService.getProxiedUrl(post.leftVideo)
                : null;
            responseData.right_video = post.rightVideo
                ? this.mediaService.getProxiedUrl(post.rightVideo)
                : null;
            responseData.author = author;

            // "nếu author và lecturer là một thì không cần trường này"
            if (lecturer) {
                responseData.lecturer = lecturer;
                responseData.exercise_id = post.exerciseId || '';
            }

            responseData.edited_times = '0';

            if (lecturer) {
                responseData.lecturer = lecturer;
            }

            // Real ReferenceArtifact & latest AiJob metadata (replaces hardcoded nose stub)
            const refArtifact = this.prisma.referenceArtifact?.findUnique
                ? await this.prisma.referenceArtifact.findUnique({ where: { postId: post.id } })
                : null;
            if (refArtifact) {
                responseData.reference_pose = {
                    status: 'ready',
                    pose3d_url: `/it4788/ai-artifacts/${post.id}/pose3d.json`,
                    report_html_url: refArtifact.reportHtmlPath
                        ? `/it4788/ai-artifacts/jobs/${refArtifact.aiJobId}/report.html`
                        : null,
                    report_zip_url: refArtifact.reportZipPath
                        ? `/it4788/ai-artifacts/jobs/${refArtifact.aiJobId}/report.zip`
                        : null,
                };
            } else {
                responseData.reference_pose = null;
            }

            const latestJob = this.prisma.aiJob?.findFirst
                ? await this.prisma.aiJob.findFirst({
                      where: { postId: post.id },
                      orderBy: { createdAt: 'desc' },
                  })
                : null;
            if (latestJob) {
                const payload = latestJob.resultPayload as Record<string, unknown> | null;
                responseData.ai_result = {
                    job_id: latestJob.id,
                    job_type: latestJob.jobType,
                    status: latestJob.status,
                    stage: latestJob.stage,
                    progress: latestJob.progress,
                    score: typeof payload?.score === 'number' ? payload.score : null,
                    summary_comment:
                        typeof payload?.summaryComment === 'string' ? payload.summaryComment : null,
                    has_report_html: Boolean(latestJob.reportHtmlPath),
                    has_report_zip: Boolean(latestJob.reportZipPath),
                };
            } else {
                responseData.ai_result = null;
            }
        } else {
            // Blocked: return empty structures for required fields
            responseData.described = '';
            responseData.created = '';
            responseData.modified = '';
            responseData.like = '0';
            responseData.comment = '0';
            responseData.is_liked = '0';
            responseData.video = [];
            responseData.author = { id: '', name: '', avatar: '' };
            responseData.exercise_id = '';
            responseData.edited_times = '0';
        }

        return responseData;
    }

    async getListPosts(
        token: string,
        category_id?: string,
        last_id?: string,
        index?: string,
        count?: string,
        user_id?: string,
    ) {
        if (!token) {
            throw new ApiException(
                ResponseCode.TOKEN_INVALID,
                'Token is invalid',
                HttpStatus.UNAUTHORIZED,
            );
        }

        const requester = await this.prisma.user.findFirst({ where: { token } });
        if (!requester) {
            throw new ApiException(
                ResponseCode.TOKEN_INVALID,
                'Token is invalid',
                HttpStatus.UNAUTHORIZED,
            );
        }
        if (requester.status === 'LOCKED') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        const nIndex = index ? parseInt(index, 10) : 0;
        const nCount = count ? parseInt(count, 10) : 10;

        if (isNaN(nIndex) || isNaN(nCount) || nIndex < 0 || nCount <= 0) {
            throw new ApiException(ResponseCode.INVALID_PARAMETER_VALUE, 'Invalid parameter value');
        }

        // Non-admin callers always evaluate visibility, blocks, likes, and edit rights as requester.id.
        // Cross-user view impersonation is restricted strictly to ADMIN.
        let viewerId: string = requester.id;
        if (user_id && user_id !== requester.id && requester.role === 'ADMIN') {
            const targetUser = await this.prisma.user.findUnique({ where: { id: user_id } });
            if (targetUser) {
                viewerId = targetUser.id;
            }
        }

        // [REQ]: Không hiển thị bài của những người bị chặn
        let blockedIds: string[] = [];
        if (viewerId) {
            const blockedUsers = await this.prisma.block.findMany({
                where: {
                    OR: [{ blockerId: viewerId }, { blockedId: viewerId }],
                },
            });
            blockedIds = blockedUsers.map((b) =>
                b.blockerId === viewerId ? b.blockedId : b.blockerId,
            );
        }

        const where: Prisma.PostWhereInput = {};

        if (blockedIds.length > 0) {
            where.ownerId = { notIn: blockedIds };
        }

        if (user_id) {
            if (blockedIds.includes(user_id)) {
                // Blocked user's posts are hidden without querying invalid UUIDs
                if (nIndex === 0) {
                    throw new ApiException(ResponseCode.NO_DATA, 'No data');
                }
                return {
                    posts: [],
                    new_items: '0',
                    last_id: last_id || '',
                };
            }
            where.ownerId = user_id;
        }

        let lastPost: Post | null = null;
        if (last_id) {
            lastPost = await this.prisma.post.findUnique({
                where: { id: last_id },
            });
            if (lastPost && lastPost.createdAt) {
                where.createdAt = { lt: lastPost.createdAt };
            }
        }

        // [REQ]: Prioritize all visible posts belonging to courses in which the viewer has an active enrollment
        // (both teacher reference lessons and student submissions associated with those courses).
        let teacherIds: string[] = [];
        let enrolledRefIds: string[] = [];
        if (viewerId) {
            const enrollments = await this.prisma.enrollment.findMany({
                where: { studentId: viewerId },
                select: { teacherId: true },
            });
            teacherIds = enrollments.map((e) => e.teacherId);

            if (teacherIds.length > 0) {
                const refPosts = await this.prisma.post.findMany({
                    where: {
                        ownerId: { in: teacherIds },
                        exerciseId: null,
                    },
                    select: { id: true },
                });
                enrolledRefIds = refPosts.map((p) => p.id);
            }
        }

        const skipTotal = nIndex * nCount;
        const takeTotal = nCount;

        const postInclude = { owner: true, _count: { select: { comments: true } } } as const;
        type PostWithCount = Post & { owner: User; _count: { comments: number } };

        let finalPosts: PostWithCount[] = [];

        if (user_id) {
            // When filtering by a specific user, skip course-priority logic entirely
            finalPosts = await this.prisma.post.findMany({
                where,
                include: postInclude,
                orderBy: { createdAt: 'desc' },
                skip: skipTotal,
                take: takeTotal,
            });
        } else if (teacherIds.length === 0) {
            // No active enrollments (e.g., unenrolled student, teacher, or admin):
            // return discovery posts in recency-favored stable randomized page order.
            const oPosts = await this.prisma.post.findMany({
                where,
                include: postInclude,
                orderBy: { createdAt: 'desc' },
                skip: skipTotal,
                take: takeTotal,
            });
            finalPosts = this.stableShufflePage(oPosts, viewerId);
        } else {
            const existingAnd = where.AND
                ? Array.isArray(where.AND)
                    ? where.AND
                    : [where.AND]
                : [];

            const enrolledCourseFilter: Prisma.PostWhereInput = {
                OR: [
                    { ownerId: { in: teacherIds } },
                    { courseId: { in: teacherIds } },
                    ...(enrolledRefIds.length > 0 ? [{ exerciseId: { in: enrolledRefIds } }] : []),
                ],
            };

            const courseWhere: Prisma.PostWhereInput = {
                ...where,
                AND: [...existingAnd, enrolledCourseFilter],
            };

            const totalCoursePosts = await this.prisma.post.count({ where: courseWhere });

            const othersWhere: Prisma.PostWhereInput = {
                ...where,
                NOT: enrolledCourseFilter,
            };

            if (skipTotal < totalCoursePosts) {
                // Fetch enrolled-course posts first (ordered by recency)
                const cPosts = await this.prisma.post.findMany({
                    where: courseWhere,
                    include: postInclude,
                    orderBy: { createdAt: 'desc' },
                    skip: skipTotal,
                    take: takeTotal,
                });
                finalPosts = [...cPosts];

                if (finalPosts.length < takeTotal) {
                    const remaining = takeTotal - finalPosts.length;
                    const oPosts = await this.prisma.post.findMany({
                        where: othersWhere,
                        include: postInclude,
                        orderBy: { createdAt: 'desc' },
                        skip: 0,
                        take: remaining,
                    });
                    finalPosts = [...finalPosts, ...this.stableShufflePage(oPosts, viewerId)];
                }
            } else {
                // Skip past enrolled-course posts, fetch discovery posts
                const othersSkip = skipTotal - totalCoursePosts;
                const oPosts = await this.prisma.post.findMany({
                    where: othersWhere,
                    include: postInclude,
                    orderBy: { createdAt: 'desc' },
                    skip: othersSkip,
                    take: takeTotal,
                });
                finalPosts = this.stableShufflePage(oPosts, viewerId);
            }
        }

        const posts: PostWithCount[] = finalPosts;

        if (posts.length === 0 && nIndex === 0) {
            throw new ApiException(ResponseCode.NO_DATA, 'No data');
        }

        const lastIdReported = posts.length > 0 ? posts[posts.length - 1].id : last_id || '';

        // Calculate new_items count
        let newItemsCount = 0;
        if (lastPost) {
            newItemsCount = await this.prisma.post.count({
                where: {
                    createdAt: { gt: lastPost.createdAt },
                },
            });
        }

        const blockedIdSet = new Set(blockedIds);
        const mappedPosts = posts.map((post) => {
            const content = post.content || '';
            const media = post.media || [];

            const isLiked = viewerId ? (post.likeIds || []).includes(viewerId) : false;
            const isBlocked = blockedIdSet.has(post.ownerId);

                    const canEdit = viewerId ? post.ownerId === viewerId && !post.isLocked : false;
                    const canComment = !post.isLocked;

                    return {
                        post_id: post.id,
                        described: content,
                        video: media.map((url, idx) => {
                            let thumbUrl = '';
                            let side: 'left' | 'right' | undefined;
                            const postWithThumbs = post as unknown as PostWithThumbs;
                            if (url === post.leftVideo) {
                                side = 'left';
                                if (postWithThumbs.leftVideoThumb) {
                                    thumbUrl = this.mediaService.getProxiedUrl(
                                        postWithThumbs.leftVideoThumb,
                                    );
                                }
                            } else if (url === post.rightVideo) {
                                side = 'right';
                                if (postWithThumbs.rightVideoThumb) {
                                    thumbUrl = this.mediaService.getProxiedUrl(
                                        postWithThumbs.rightVideoThumb,
                                    );
                                }
                            }
                            return {
                                url: this.mediaService.getProxiedUrl(url),
                                thumb: thumbUrl || `thumbnail_${idx}.jpg`,
                                ...(side ? { side } : {}),
                            };
                        }),
                        left_video: post.leftVideo
                            ? this.mediaService.getProxiedUrl(post.leftVideo)
                            : null,
                        right_video: post.rightVideo
                            ? this.mediaService.getProxiedUrl(post.rightVideo)
                            : null,
                        created: (post.createdAt.getTime() / 1000).toString(),
                        like: (post.likeIds?.length || 0).toString(),
                        comment: (post._count?.comments || 0).toString(),
                        is_liked: isLiked ? '1' : '0',
                        is_blocked: isBlocked ? '1' : '0',
                        can_comment: canComment ? '1' : '0',
                        can_edit: canEdit ? '1' : '0',
                        banned: post.owner.status === 'LOCKED' ? '1' : '0',
                        author: {
                            id: post.owner.id,
                            username: post.owner.username || '',
                            avatar: post.owner.avatar || '',
                            role: post.owner.role,
                        },
                        exercise_id: post.exerciseId || '',
                        time_series_poses: post.owner.role === 'GV' ? [] : undefined,
                    };
        }).filter((post) => post !== null && (post.described !== '' || post.video.length > 0));

        if (mappedPosts.length === 0 && posts.length > 0 && nIndex === 0) {
            throw new ApiException(ResponseCode.NO_DATA, 'No data');
        }

        return {
            posts: mappedPosts,
            new_items: newItemsCount.toString(),
            last_id: lastIdReported || '',
        };
    }

    private stableShufflePage<T extends { id: string }>(items: T[], seedKey: string): T[] {
        if (items.length <= 1) {
            return items;
        }
        return [...items].sort((a, b) => {
            const ha = this.fnv1aHash(`${seedKey}:${a.id}`);
            const hb = this.fnv1aHash(`${seedKey}:${b.id}`);
            return ha - hb;
        });
    }

    private fnv1aHash(input: string): number {
        let hash = 2166136261;
        for (let i = 0; i < input.length; i += 1) {
            hash ^= input.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return hash >>> 0;
    }

    async checkNewItem(last_id?: string, _category_id?: string) {
        if (!last_id) {
            return { new_items: '0' };
        }

        const lastPost = await this.prisma.post.findUnique({
            where: { id: last_id },
        });

        if (!lastPost || !lastPost.createdAt) {
            return { new_items: '0' };
        }

        const newCount = await this.prisma.post.count({
            where: {
                createdAt: { gt: lastPost.createdAt },
            },
        });

        return { new_items: newCount.toString() };
    }

    async searchPosts(
        token?: string,
        keyword?: string,
        category_id?: string,
        duration_min?: string,
        duration_max?: string,
        user_id?: string,
        index?: string,
        count?: string,
    ) {
        if (!keyword) {
            throw new ApiException(ResponseCode.INVALID_PARAMETER_VALUE, 'Invalid keyword');
        }

        if (!token) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }

        const requester = await this.prisma.user.findFirst({ where: { token } });
        if (!requester) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }

        if (requester.status === 'LOCKED') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        // Ứng dụng phải tạo ra xâu chuẩn từ keyword
        const standardizedKeyword = keyword.trim().replace(/\s+/g, ' ').toLowerCase();
        if (!standardizedKeyword) {
            throw new ApiException(ResponseCode.INVALID_PARAMETER_VALUE, 'Invalid keyword');
        }

        // Save to SearchHistory (unless it's a hashtag)
        if (standardizedKeyword && !standardizedKeyword.startsWith('#')) {
            try {
                await this.prisma.searchHistory.create({
                    data: {
                        userId: requester.id,
                        keyword: standardizedKeyword,
                        durationMin: duration_min,
                        durationMax: duration_max,
                    },
                });
            } catch (err) {
                console.error('Failed to save search history:', err);
            }
        }

        const nIndex = index ? parseInt(index, 10) : 0;
        const nCount = count ? parseInt(count, 10) : 10;

        // [Test Case 13]: Kiểm tra index và count hợp lệ
        if (isNaN(nIndex) || isNaN(nCount) || nIndex < 0 || nCount <= 0) {
            throw new ApiException(ResponseCode.INVALID_PARAMETER_VALUE, 'Invalid index or count');
        }

        // Lấy danh sách những người liên quan đến block
        const allBlocks = await this.prisma.block.findMany({
            where: {
                OR: [{ blockerId: requester.id }, { blockedId: requester.id }],
            },
        });
        const blockedUserIds = allBlocks
            .flatMap((b) => [b.blockerId, b.blockedId])
            .filter((id) => id !== requester.id);

        let where: Prisma.PostWhereInput;
        const searchTags = Array.from(
            new Set(standardizedKeyword.split(' ').filter((w) => w !== '')),
        );
        const isHashtagSearch = searchTags.length > 0 && searchTags.every((w) => w.startsWith('#'));

        let esPostIds: string[] = [];
        try {
            const esResults = await this.searchService.searchPosts(
                isHashtagSearch ? '' : standardizedKeyword,
                isHashtagSearch ? searchTags : [],
            );
            esPostIds = esResults.map((res: any) => String(res.id));
        } catch (e) {
            console.error('ES search failed, fallback to DB', e);
        }

        if (esPostIds.length > 0) {
            where = { id: { in: esPostIds } };
        } else {
            if (isHashtagSearch) {
                where = {
                    hashtags: { hasEvery: searchTags },
                };
            } else if (searchTags.length > 1) {
                // Slide 31: token-insensitive keyword-subset matching regardless of word order
                where = {
                    AND: searchTags.map((tokenWord) => ({
                        content: { contains: tokenWord, mode: 'insensitive' },
                    })),
                };
            } else {
                where = {
                    content: { contains: searchTags[0], mode: 'insensitive' },
                };
            }
        }

        if (blockedUserIds.length > 0) {
            where.ownerId = { notIn: blockedUserIds };
        }

        const isBlockedTargetUser = Boolean(user_id && blockedUserIds.includes(user_id));
        if (user_id && !isBlockedTargetUser) {
            where.ownerId = user_id;
        }

        const skip = nIndex * nCount;

        const posts = isBlockedTargetUser
            ? []
            : await this.prisma.post.findMany({
                  where,
                  include: { owner: true, _count: { select: { comments: true } } },
                  orderBy: { createdAt: 'desc' },
                  skip,
                  take: nCount,
              });

        // Search for users whose username contains the keyword
        const users = await this.prisma.user.findMany({
            where: {
                username: { contains: standardizedKeyword, mode: 'insensitive' },
                id: { notIn: [...blockedUserIds, requester.id, SYSTEM_BOT_USER_ID] },
                status: 'ACTIVE',
            },
            select: {
                id: true,
                username: true,
                avatar: true,
                role: true,
            },
            take: nCount,
        });

        if (posts.length === 0 && users.length === 0 && nIndex === 0) {
            throw new ApiException(ResponseCode.NO_DATA, 'No data');
        }

        const mappedPosts = (
            await Promise.all(
                posts.map(async (post) => {
                    if (!post.owner || !post.owner.id) {
                        return null;
                    }

                    const content = post.content || '';
                    const media = post.media || [];

                    const isLiked = (post.likeIds || []).includes(requester.id);

                    const blockRelationship = await this.prisma.block.findFirst({
                        where: {
                            OR: [
                                { blockerId: post.ownerId, blockedId: requester.id },
                                { blockerId: requester.id, blockedId: post.ownerId },
                            ],
                        },
                    });
                    const isBlocked = !!blockRelationship;

                    const canEdit = post.ownerId === requester.id && !post.isLocked;
                    const canComment = !post.isLocked;

                    return {
                        post_id: post.id,
                        described: content,
                        video: media.map((url, idx) => {
                            let thumbUrl = '';
                            let side: 'left' | 'right' | undefined;
                            const postWithThumbs = post as unknown as PostWithThumbs;
                            if (url === post.leftVideo) {
                                side = 'left';
                                if (postWithThumbs.leftVideoThumb) {
                                    thumbUrl = this.mediaService.getProxiedUrl(
                                        postWithThumbs.leftVideoThumb,
                                    );
                                }
                            } else if (url === post.rightVideo) {
                                side = 'right';
                                if (postWithThumbs.rightVideoThumb) {
                                    thumbUrl = this.mediaService.getProxiedUrl(
                                        postWithThumbs.rightVideoThumb,
                                    );
                                }
                            }
                            return {
                                url: this.mediaService.getProxiedUrl(url),
                                thumb: thumbUrl || `thumbnail_${idx}.jpg`,
                                ...(side ? { side } : {}),
                            };
                        }),
                        left_video: post.leftVideo
                            ? this.mediaService.getProxiedUrl(post.leftVideo)
                            : null,
                        right_video: post.rightVideo
                            ? this.mediaService.getProxiedUrl(post.rightVideo)
                            : null,
                        created: post.createdAt.toISOString(),
                        like: (post.likeIds?.length || 0).toString(),
                        comment: (post._count?.comments || 0).toString(),
                        is_liked: isLiked ? '1' : '0',
                        is_blocked: isBlocked ? '1' : '0',
                        can_comment: canComment ? '1' : '0',
                        can_edit: canEdit ? '1' : '0',
                        banned: post.owner.status === 'LOCKED' ? '1' : '0',
                        author: {
                            id: post.owner.id,
                            username: post.owner.username || '',
                            avatar: post.owner.avatar || '',
                            role: post.owner.role,
                        },
                        exercise_id: post.exerciseId || '',
                        time_series_poses: post.owner.role === 'GV' ? [] : undefined,
                    };
                }),
            )
        ).filter((post) => post !== null && (post.described !== '' || post.video.length > 0));

        if (mappedPosts.length === 0 && posts.length > 0 && nIndex === 0) {
            throw new ApiException(ResponseCode.NO_DATA, 'No data');
        }

        return {
            posts: mappedPosts,
            users: users.map((u) => ({
                id: u.id,
                username: u.username || '',
                avatar: u.avatar || '',
                role: u.role,
            })),
        };
    }

    async getComment(
        token: string,
        postId: string,
        index: number,
        count: number,
        user_id?: string,
    ) {
        const requester = await this.prisma.user.findFirst({ where: { token } });
        if (!requester) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }

        if (requester.status === 'LOCKED') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        let viewer = requester;
        if (user_id && user_id !== requester.id) {
            if (requester.role !== 'ADMIN') {
                throw new ApiException(ResponseCode.NOT_ACCESS, 'Not access', HttpStatus.FORBIDDEN);
            }
            const targetUser = await this.prisma.user.findUnique({ where: { id: user_id } });
            if (!targetUser) {
                throw new ApiException(ResponseCode.USER_NOT_VALIDATED, 'User not validated');
            }
            viewer = targetUser;
        }

        const post = await this.prisma.post.findUnique({ where: { id: postId } });
        if (!post) {
            throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Post not found');
        }

        if (post.isLocked) {
            throw new ApiException(ResponseCode.ACTION_DONE_PREVIOUSLY, 'Action done previously');
        }

        if (isNaN(index) || isNaN(count) || index < 0 || count <= 0) {
            throw new ApiException(ResponseCode.INVALID_PARAMETER_VALUE, 'Invalid parameter value');
        }

        const isBlocked = await this.prisma.block.findFirst({
            where: {
                OR: [
                    { blockerId: post.ownerId, blockedId: viewer.id },
                    { blockerId: viewer.id, blockedId: post.ownerId },
                ],
            },
        });

        const allBlocks = await this.prisma.block.findMany({
            where: {
                OR: [{ blockerId: viewer.id }, { blockedId: viewer.id }],
            },
        });
        const blockedUserIds = allBlocks
            .flatMap((b) => [b.blockerId, b.blockedId])
            .filter((id) => id !== viewer.id);

        const skip = index * count;

        const comments = await this.prisma.comment.findMany({
            where: {
                postId,
                ...(blockedUserIds.length > 0 ? { authorId: { notIn: blockedUserIds } } : {}),
            },
            include: {
                author: {
                    select: { id: true, username: true, avatar: true },
                },
            },
            orderBy: { createdAt: 'desc' },
            skip,
            take: count,
        });

        if (comments.length === 0 && index === 0) {
            throw new ApiException(ResponseCode.NO_DATA, 'No data');
        }

        const data = comments.map((c) => ({
            id: c.id,
            comment: c.content,
            score: c.score,
            detail_mistakes: c.detailMistakes,
            created: c.createdAt.toISOString(),
            poster: {
                id: c.author.id,
                name: c.author.username ?? '',
                avatar: c.author.avatar ?? '',
            },
        }));

        return {
            data,
            is_blocked: isBlocked ? '1' : '0',
        };
    }

    async setComment(
        token: string,
        postId: string,
        index: number,
        count: number,
        comment?: string,
        score?: string,
        detail_mistakes?: string,
    ) {
        const user = await this.prisma.user.findFirst({ where: { token } });
        if (!user) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }

        if (user.status === 'LOCKED') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        const post = await this.prisma.post.findUnique({ where: { id: postId } });
        if (!post) {
            throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Post not found');
        }

        if (post.isLocked) {
            throw new ApiException(ResponseCode.ACTION_DONE_PREVIOUSLY, 'Action done previously');
        }

        const hasComment = comment !== undefined && comment.trim() !== '';
        const hasScore = score !== undefined && score.trim() !== '';
        const hasDetailMistakes =
            detail_mistakes !== undefined && String(detail_mistakes).trim() !== '';

        // Block client-side AI score / SystemBot forgery: only the backend AI grading pipeline writes scores.
        if (hasScore || hasDetailMistakes) {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                'AI grading scores can only be created by the grading pipeline',
                HttpStatus.FORBIDDEN,
            );
        }

        if (!hasComment) {
            throw new ApiException(ResponseCode.MISSING_PARAMETER, 'Missing parameter');
        }

        assertWordLimit(comment, 'Comment');

        if (await this.isBilateralBlock(user.id, post.ownerId)) {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                'Cannot comment on this post due to block relationship',
            );
        }

        await this.prisma.comment.create({
            data: {
                postId,
                authorId: user.id,
                content: comment,
            },
        });

        if (post.ownerId !== user.id && this.prisma.pushSetting && this.prisma.notification) {
            let ownerPushSetting = await this.prisma.pushSetting.findUnique({
                where: { userId: post.ownerId },
            });
            if (!ownerPushSetting) {
                ownerPushSetting = await this.prisma.pushSetting.create({
                    data: { userId: post.ownerId },
                });
            }

            if (
                ownerPushSetting &&
                ownerPushSetting.notificationOn === 1 &&
                ownerPushSetting.likeComment === 1
            ) {
                const notif = await this.prisma.notification.create({
                    data: {
                        userId: post.ownerId,
                        actorId: user.id,
                        type: 'comment',
                        objectId: post.id,
                        title: `${user.username || 'User'} commented on your post`,
                        avatar: user.avatar || 'default_avatar.jpg',
                        groupType: 2,
                        isRead: false,
                    },
                });

                if (this.eventsGateway) {
                    this.eventsGateway.sendPushNotification(post.ownerId, {
                        type: notif.type ?? 'home',
                        object_id: notif.objectId ?? '0',
                        title: notif.title,
                        notificationId: notif.id,
                        created: notif.createdAt.toISOString(),
                        avatar: notif.avatar ?? 'app_icon',
                        group: notif.groupType === 0 ? '0' : '1',
                        read: '0',
                    });
                }
            }
        }

        const allBlocks = await this.prisma.block.findMany({
            where: {
                OR: [{ blockerId: user.id }, { blockedId: user.id }],
            },
        });
        const blockedUserIds = allBlocks
            .flatMap((b) => [b.blockerId, b.blockedId])
            .filter((id) => id !== user.id);

        const skip = index * count;
        const comments = await this.prisma.comment.findMany({
            where: {
                postId,
                ...(blockedUserIds.length > 0 ? { authorId: { notIn: blockedUserIds } } : {}),
            },
            include: {
                author: {
                    select: { id: true, username: true, avatar: true },
                },
            },
            orderBy: { createdAt: 'desc' },
            skip,
            take: count,
        });

        const data = comments.map((c) => ({
            id: c.id,
            comment: c.content ?? '',
            created: c.createdAt.toISOString(),
            poster: {
                id: c.author.id,
                name: c.author.username ?? '',
                avatar: c.author.avatar ?? '',
            },
        }));

        return {
            data,
            is_blocked: '0',
        };
    }

    private async isBilateralBlock(userAId: string, userBId: string): Promise<boolean> {
        if (userAId === userBId || !this.prisma.block?.findFirst) {
            return false;
        }
        const block = await this.prisma.block.findFirst({
            where: {
                OR: [
                    { blockerId: userAId, blockedId: userBId },
                    { blockerId: userBId, blockedId: userAId },
                ],
            },
        });
        return !!block;
    }

    async likePost(token: string, postId: string) {
        const user = await this.prisma.user.findFirst({ where: { token } });
        if (!user) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }

        if (user.status === 'LOCKED') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        const post = await this.prisma.post.findUnique({ where: { id: postId } });
        if (!post) {
            throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Post not found');
        }

        if (post.isLocked) {
            throw new ApiException(ResponseCode.ACTION_DONE_PREVIOUSLY, 'Action done previously');
        }

        if (await this.isBilateralBlock(user.id, post.ownerId)) {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                'Cannot like this post due to block relationship',
            );
        }

        const alreadyLiked = post.likeIds.includes(user.id);

        const updated = await this.prisma.post.update({
            where: { id: postId },
            data: {
                likeIds: alreadyLiked
                    ? { set: post.likeIds.filter((id) => id !== user.id) }
                    : { push: user.id },
            },
        });

        if (
            !alreadyLiked &&
            post.ownerId !== user.id &&
            this.prisma.pushSetting &&
            this.prisma.notification
        ) {
            let ownerPushSetting = await this.prisma.pushSetting.findUnique({
                where: { userId: post.ownerId },
            });
            if (!ownerPushSetting) {
                ownerPushSetting = await this.prisma.pushSetting.create({
                    data: { userId: post.ownerId },
                });
            }

            if (
                ownerPushSetting &&
                ownerPushSetting.notificationOn === 1 &&
                ownerPushSetting.likeComment === 1
            ) {
                const notif = await this.prisma.notification.create({
                    data: {
                        userId: post.ownerId,
                        actorId: user.id,
                        type: 'like',
                        objectId: post.id,
                        title: `${user.username || 'User'} liked your post`,
                        avatar: user.avatar || 'default_avatar.jpg',
                        groupType: 1,
                        isRead: false,
                    },
                });

                if (this.eventsGateway) {
                    this.eventsGateway.sendPushNotification(post.ownerId, {
                        type: notif.type ?? 'home',
                        object_id: notif.objectId ?? '0',
                        title: notif.title,
                        notificationId: notif.id,
                        created: notif.createdAt.toISOString(),
                        avatar: notif.avatar ?? 'app_icon',
                        group: notif.groupType === 0 ? '0' : '1',
                        read: '0',
                    });
                }
            }
        }

        const rawCount = updated.likeIds.length;
        const safeCount = Math.max(0, rawCount);

        const isLiked = alreadyLiked ? '0' : '1';
        const correctedCount = isLiked === '1' && safeCount === 0 ? '1' : safeCount.toString();

        return {
            like: correctedCount,
            is_liked: isLiked,
        };
    }

    async reportPost(token: string, postId: string, subject: string, details: string) {
        const user = await this.prisma.user.findFirst({ where: { token } });
        if (!user) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }

        if (user.status === 'LOCKED') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        const post = await this.prisma.post.findUnique({ where: { id: postId } });
        if (!post) {
            throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Post not found');
        }

        if (post.isLocked) {
            throw new ApiException(ResponseCode.ACTION_DONE_PREVIOUSLY, 'Action done previously');
        }

        const existed = await this.prisma.report.findUnique({
            where: { postId_userId: { postId, userId: user.id } },
        });
        if (existed) {
            throw new ApiException(ResponseCode.ACTION_DONE_PREVIOUSLY, 'Action done previously');
        }

        await this.prisma.report.create({
            data: { postId, userId: user.id, subject, details },
        });

        // Send notification to post owner about the report
        if (post.ownerId !== user.id) {
            try {
                let ownerPushSetting = await this.prisma.pushSetting.findUnique({
                    where: { userId: post.ownerId },
                });
                if (!ownerPushSetting) {
                    ownerPushSetting = await this.prisma.pushSetting.upsert({
                        where: { userId: post.ownerId },
                        update: {},
                        create: { userId: post.ownerId },
                    });
                }

                if (
                    ownerPushSetting &&
                    ownerPushSetting.notificationOn === 1 &&
                    ownerPushSetting.report === 1
                ) {
                    const notif = await this.prisma.notification.create({
                        data: {
                            userId: post.ownerId,
                            actorId: user.id,
                            type: 'report',
                            objectId: post.id,
                            title: 'Your post has been reported for review',
                            avatar: user.avatar || 'default_avatar.jpg',
                            groupType: 1,
                            isRead: false,
                        },
                    });

                    if (this.eventsGateway) {
                        this.eventsGateway.sendPushNotification(post.ownerId, {
                            type: notif.type ?? 'home',
                            object_id: notif.objectId ?? '0',
                            title: notif.title,
                            notificationId: notif.id,
                            created: notif.createdAt.toISOString(),
                            avatar: notif.avatar ?? 'app_icon',
                            group: notif.groupType === 0 ? '0' : '1',
                            read: '0',
                        });
                    }
                }
            } catch (error) {
                console.error('Lỗi khi gửi thông báo report bài viết', error);
            }
        }

        return {};
    }

    async triggerPoseGrading(studentPostId: string, explicitRetry = false): Promise<void> {
        if (!this.aiJobsService) {
            throw new Error('AI jobs service is not available');
        }
        await this.aiJobsService.processGrading(studentPostId, explicitRetry);
    }

    async regradePost(token: string, postId: string) {
        const user = await this.prisma.user.findFirst({ where: { token } });
        if (!user) {
            throw new ApiException(ResponseCode.TOKEN_INVALID, 'Token is invalid');
        }

        if (user.status !== 'ACTIVE') {
            throw new ApiException(ResponseCode.ACCOUNT_LOCKED, 'Account is locked');
        }

        const post = await this.prisma.post.findUnique({ where: { id: postId } });
        if (!post) {
            throw new ApiException(ResponseCode.POST_NOT_FOUND, 'Post not found');
        }

        let isCourseTeacherOwner = false;
        if (user.role === 'GV') {
            if (post.courseId === user.id || post.ownerId === user.id) {
                isCourseTeacherOwner = true;
            } else if (post.exerciseId) {
                const refPost = await this.prisma.post.findUnique({
                    where: { id: post.exerciseId },
                    select: { ownerId: true },
                });
                isCourseTeacherOwner = refPost?.ownerId === user.id;
            }
        }

        const canRegrade =
            user.role === 'ADMIN' || post.ownerId === user.id || isCourseTeacherOwner;
        if (!canRegrade) {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                'You do not have permission to regrade this post',
                HttpStatus.FORBIDDEN,
            );
        }

        if (user.role === 'HV' && post.exerciseId) {
            await this.assertStudentEnrolledInReference(
                user.id,
                post.exerciseId,
                'regrade this submission',
            );
        }

        // Delete all existing system bot comments on this post
        await this.prisma.comment.deleteMany({
            where: {
                postId,
                authorId: SYSTEM_BOT_USER_ID,
            },
        });

        // Re-trigger grading in background
        this.triggerPoseGrading(postId, true).catch((err) => {
            console.error('[PoseGrade] Background regrade failed:', err);
        });

        return {};
    }

    private async assertStudentEnrolledInReference(
        studentId: string,
        referencePostId: string,
        actionDescription: string,
    ): Promise<string> {
        const refPost = await this.prisma.post.findUnique({
            where: { id: referencePostId },
            select: { ownerId: true, owner: { select: { role: true } } },
        });
        if (!refPost || (refPost.owner && refPost.owner.role !== 'GV')) {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                `Cannot ${actionDescription} without a valid teacher reference lesson`,
                HttpStatus.FORBIDDEN,
            );
        }

        const enrollment = await this.prisma.enrollment.findUnique({
            where: {
                studentId_teacherId: {
                    studentId,
                    teacherId: refPost.ownerId,
                },
            },
        });
        if (!enrollment) {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                `You must be enrolled in this course to ${actionDescription}`,
                HttpStatus.FORBIDDEN,
            );
        }

        return refPost.ownerId;
    }

    async getListReports(token: string, indexStr: string, countStr: string) {
        const adminUser = await this.prisma.user.findFirst({ where: { token } });
        if (!adminUser || adminUser.role !== 'ADMIN') {
            throw new ApiException(
                ResponseCode.NOT_ACCESS,
                'Permission denied',
                HttpStatus.FORBIDDEN,
            );
        }

        const index = parseInt(indexStr, 10);
        const count = parseInt(countStr, 10);

        if (isNaN(index) || isNaN(count) || index < 0 || count <= 0) {
            throw new ApiException(ResponseCode.INVALID_PARAMETER_VALUE, 'Invalid parameters');
        }

        const reports = await this.prisma.report.findMany({
            skip: index,
            take: count,
            orderBy: { createdAt: 'desc' },
            include: {
                user: { select: { id: true, username: true, avatar: true } },
                post: { select: { id: true, content: true, media: true } },
            },
        });

        if (reports.length === 0) {
            throw new ApiException(ResponseCode.NO_DATA, 'No data');
        }

        return reports.map((r) => ({
            id: r.id,
            subject: r.subject,
            details: r.details,
            created: r.createdAt.toISOString(),
            reporter: {
                id: r.user.id,
                username: r.user.username,
                avatar: r.user.avatar,
            },
            post: {
                id: r.post.id,
                content: r.post.content,
                media: r.post.media.map((url) => this.mediaService.getProxiedUrl(url)),
            },
        }));
    }
}
