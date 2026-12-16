import { enforceIsolatedTestDatabase } from '../helpers/test-db-guard.ts';

// Must run before NestJS / Prisma initialize so all DB traffic targets DATABASE_URL_TEST
enforceIsolatedTestDatabase();

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { UserRole, UserStatus } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import supertest from 'supertest';
import { AppModule } from '../../src/app.module.ts';
import { AiJobsService } from '../../src/ai-jobs/ai-jobs.service.ts';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter.ts';
import { hashPassword } from '../../src/common/utils/password.util.ts';
import { ResponseCode } from '../../src/enums/response-code.enum.ts';
import { PrismaService } from '../../src/prisma/prisma.service.ts';
import { SearchService } from '../../src/search/search.service.ts';

describe('Module 15B.3 — Critical Business Rules E2E (Isolated Test DB)', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let tempDir: string;
    let tempMediaDir: string;
    let prevMediaStorageDir: string | undefined;
    let prevMediaStorageMode: string | undefined;
    let shortVideoPath: string;
    let validVideoPath: string;

    const pw = hashPassword('Dance123');

    beforeAll(async () => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'br-e2e-fixtures-'));
        tempMediaDir = path.join(tempDir, 'media-storage');
        fs.mkdirSync(tempMediaDir, { recursive: true });

        prevMediaStorageDir = process.env.MEDIA_STORAGE_DIR;
        prevMediaStorageMode = process.env.MEDIA_STORAGE_MODE;
        process.env.MEDIA_STORAGE_DIR = tempMediaDir;
        process.env.MEDIA_STORAGE_MODE = 'local';

        // Generate synthetic H.264 MP4 fixtures using the bundled ffmpeg-static binary
        if (!ffmpegPath) {
            throw new Error('ffmpeg-static binary path is not available');
        }
        shortVideoPath = path.join(tempDir, 'short_2s.mp4');
        validVideoPath = path.join(tempDir, 'valid_11s.mp4');

        execFileSync(
            ffmpegPath,
            [
                '-y',
                '-f',
                'lavfi',
                '-i',
                'color=c=blue:s=320x240:r=15:d=2',
                '-c:v',
                'libx264',
                '-pix_fmt',
                'yuv420p',
                shortVideoPath,
            ],
            { stdio: 'ignore' },
        );
        execFileSync(
            ffmpegPath,
            [
                '-y',
                '-f',
                'lavfi',
                '-i',
                'color=c=green:s=320x240:r=15:d=11',
                '-c:v',
                'libx264',
                '-pix_fmt',
                'yuv420p',
                validVideoPath,
            ],
            { stdio: 'ignore' },
        );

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
            .overrideProvider(AiJobsService)
            .useValue({
                processReference: jest.fn().mockResolvedValue(undefined),
                processGrading: jest.fn().mockResolvedValue(undefined),
                getHealth: jest.fn().mockResolvedValue({ status: 'ok', mode: 'mock' }),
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

        // Hard runtime schema verification before any cleanup
        const dbCheck = await prisma.$queryRaw<Array<{ db: string; schema: string }>>`
            SELECT current_database() AS db, current_schema() AS schema
        `;
        expect(dbCheck[0]?.db).toBe('dance_skill');
        expect(dbCheck[0]?.schema).toBe('dance_skill_test');

        await cleanIsolatedTables();
    }, 30000);

    afterAll(async () => {
        if (prisma) {
            await cleanIsolatedTables();
        }
        if (app) {
            await app.close();
        }
        if (prevMediaStorageDir === undefined) {
            delete process.env.MEDIA_STORAGE_DIR;
        } else {
            process.env.MEDIA_STORAGE_DIR = prevMediaStorageDir;
        }
        if (prevMediaStorageMode === undefined) {
            delete process.env.MEDIA_STORAGE_MODE;
        } else {
            process.env.MEDIA_STORAGE_MODE = prevMediaStorageMode;
        }
        if (tempDir && fs.existsSync(tempDir)) {
            fs.rmSync(tempDir, { recursive: true, force: true });
        }
    });

    async function cleanIsolatedTables() {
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
    }

    async function createUser(
        phone: string,
        role: UserRole,
        username: string,
        token: string,
    ) {
        return prisma.user.create({
            data: {
                phonenumber: phone,
                password: pw,
                username,
                role,
                status: UserStatus.ACTIVE,
                token,
            },
        });
    }

    it('1. Conversation authorization: third user cannot read or modify another conversation', async () => {
        const alice = await createUser('0920000001', UserRole.HV, 'Alice', 'tok-alice');
        const bob = await createUser('0920000002', UserRole.GV, 'Bob', 'tok-bob');
        const eve = await createUser('0920000003', UserRole.HV, 'Eve', 'tok-eve');

        // Alice sends message to Bob
        const sendRes = await supertest(app.getHttpServer())
            .post('/it4788/set_send_message')
            .send({
                token: alice.token,
                partnerId: bob.id,
                message: 'Private dance feedback',
            });
        expect(sendRes.status).toBe(200);
        expect(sendRes.body.code).toBe(ResponseCode.OK);

        const conv = await prisma.conversation.findFirst({
            where: {
                OR: [
                    { partnerAId: alice.id, partnerBId: bob.id },
                    { partnerAId: bob.id, partnerBId: alice.id },
                ],
            },
        });
        expect(conv).toBeTruthy();

        const msg = await prisma.message.findFirst({
            where: { conversationId: conv!.id },
        });
        expect(msg).toBeTruthy();

        // Eve tries to read Alice<->Bob conversation by conversationId
        const readRes = await supertest(app.getHttpServer())
            .post('/it4788/get_conversation')
            .send({
                token: eve.token,
                conversationId: conv!.id,
                index: '0',
                count: '20',
            });
        expect(readRes.body.code).toBe(ResponseCode.NO_DATA);

        // Eve tries to send a message into Alice<->Bob conversationId
        const injectRes = await supertest(app.getHttpServer())
            .post('/it4788/set_send_message')
            .send({
                token: eve.token,
                conversationId: conv!.id,
                message: 'Intruder message',
            });
        expect(injectRes.body.code).toBe(ResponseCode.NO_DATA);

        // Eve tries to delete Alice's message
        const delMsgRes = await supertest(app.getHttpServer())
            .post('/it4788/delete_message')
            .send({
                token: eve.token,
                messageId: msg!.id,
            });
        expect(delMsgRes.body.code).toBe(ResponseCode.NOT_ACCESS);

        // Eve tries to delete Alice<->Bob conversation
        const delConvRes = await supertest(app.getHttpServer())
            .post('/it4788/delete_conversation')
            .send({
                token: eve.token,
                conversationId: conv!.id,
            });
        expect(delConvRes.body.code).toBe(ResponseCode.NO_DATA);

        // Verify original message and conversation remain intact
        const stillExists = await prisma.message.findUnique({ where: { id: msg!.id } });
        expect(stillExists).toBeTruthy();
        expect(stillExists?.content).toBe('Private dance feedback');
    });

    it('2. Bilateral blocking: blocks messaging/profile/like/comment, removes enrollment & pending request, preserves history', async () => {
        const teacher = await createUser('0920000011', UserRole.GV, 'Teacher Block', 'tok-t-blk');
        const student = await createUser('0920000012', UserRole.HV, 'Student Block', 'tok-s-blk');
        const otherTeacher = await createUser('0920000013', UserRole.GV, 'Teacher Other', 'tok-t-oth');

        // Seed teacher post, enrollment, pending request, and a historical message
        const teacherPost = await prisma.post.create({
            data: {
                ownerId: teacher.id,
                content: 'Lesson 1 #course_blk',
                media: ['http://localhost:3000/it4788/videos/sample.mp4/stream'],
                leftVideo: 'http://localhost:3000/it4788/videos/sample.mp4/stream',
                courseId: teacher.id,
            },
        });
        await prisma.enrollment.create({
            data: { studentId: student.id, teacherId: teacher.id },
        });
        await prisma.enrollmentRequest.create({
            data: { studentId: student.id, teacherId: teacher.id },
        });
        // Unrelated enrollment must remain untouched
        await prisma.enrollment.create({
            data: { studentId: student.id, teacherId: otherTeacher.id },
        });

        const preMsg = await supertest(app.getHttpServer())
            .post('/it4788/set_send_message')
            .send({
                token: student.token,
                partnerId: teacher.id,
                message: 'Historical message before block',
            });
        expect(preMsg.body.code).toBe(ResponseCode.OK);

        // Student blocks Teacher (type: '0')
        const blockRes = await supertest(app.getHttpServer())
            .post('/it4788/set_block')
            .send({
                token: student.token,
                userId: teacher.id,
                type: '0',
            });
        expect(blockRes.status).toBe(200);
        expect(blockRes.body.code).toBe(ResponseCode.OK);

        // Active enrollment and pending request between student and teacher are removed
        const remainingEnroll = await prisma.enrollment.findFirst({
            where: { studentId: student.id, teacherId: teacher.id },
        });
        const remainingReq = await prisma.enrollmentRequest.findFirst({
            where: { studentId: student.id, teacherId: teacher.id },
        });
        const unrelatedEnroll = await prisma.enrollment.findFirst({
            where: { studentId: student.id, teacherId: otherTeacher.id },
        });
        expect(remainingEnroll).toBeNull();
        expect(remainingReq).toBeNull();
        expect(unrelatedEnroll).toBeTruthy();

        // Both directions blocked for messaging
        const msgFromTeacher = await supertest(app.getHttpServer())
            .post('/it4788/set_send_message')
            .send({ token: teacher.token, partnerId: student.id, message: 'Blocked ping' });
        const msgFromStudent = await supertest(app.getHttpServer())
            .post('/it4788/set_send_message')
            .send({ token: student.token, partnerId: teacher.id, message: 'Blocked ping 2' });
        expect(msgFromTeacher.body.code).toBe(ResponseCode.NOT_ACCESS);
        expect(msgFromStudent.body.code).toBe(ResponseCode.NOT_ACCESS);

        // Both directions blocked for profile access
        const profTeacher = await supertest(app.getHttpServer())
            .post('/it4788/get_user_info')
            .send({ token: teacher.token, userId: student.id });
        const profStudent = await supertest(app.getHttpServer())
            .post('/it4788/get_user_info')
            .send({ token: student.token, userId: teacher.id });
        expect(profTeacher.body.code).not.toBe(ResponseCode.OK);
        expect(profStudent.body.code).not.toBe(ResponseCode.OK);

        // Blocked student cannot like or comment on teacher's post
        const likeRes = await supertest(app.getHttpServer())
            .post('/it4788/like_post')
            .send({ token: student.token, id: teacherPost.id });
        const commentRes = await supertest(app.getHttpServer())
            .post('/it4788/set_comment')
            .send({
                token: student.token,
                id: teacherPost.id,
                index: '0',
                count: '10',
                comment: 'Should fail',
            });
        expect(likeRes.body.code).not.toBe(ResponseCode.OK);
        expect(commentRes.body.code).not.toBe(ResponseCode.OK);

        // Historical post and historical message remain stored
        const persistedPost = await prisma.post.findUnique({ where: { id: teacherPost.id } });
        const persistedMsg = await prisma.message.findFirst({
            where: { content: 'Historical message before block' },
        });
        expect(persistedPost).toBeTruthy();
        expect(persistedMsg).toBeTruthy();
    });

    it('3. Enrollment authorization: unenrolled or pending-only students cannot submit practice and create no post', async () => {
        const teacher = await createUser('0920000021', UserRole.GV, 'Teacher Enr', 'tok-t-enr');
        const unenrolled = await createUser('0920000022', UserRole.HV, 'Unenrolled', 'tok-hv-un');
        const pendingOnly = await createUser('0920000023', UserRole.HV, 'PendingOnly', 'tok-hv-pend');

        const refPost = await prisma.post.create({
            data: {
                ownerId: teacher.id,
                content: 'Reference Swan Lake',
                media: ['http://localhost:3000/it4788/videos/ref.mp4/stream'],
                leftVideo: 'http://localhost:3000/it4788/videos/ref.mp4/stream',
                courseId: teacher.id,
            },
        });
        await prisma.enrollmentRequest.create({
            data: { studentId: pendingOnly.id, teacherId: teacher.id },
        });

        const beforeCount = await prisma.post.count({
            where: { ownerId: { in: [unenrolled.id, pendingOnly.id] } },
        });
        expect(beforeCount).toBe(0);

        const resUnenrolled = await supertest(app.getHttpServer())
            .post('/it4788/add_post')
            .set('x-user-token', unenrolled.token)
            .field('token', unenrolled.token)
            .field('course_id', teacher.id)
            .field('exercise_id', refPost.id)
            .field('device_master', '1')
            .field('described', 'Attempt without enrollment')
            .attach('left_video', validVideoPath);

        const resPending = await supertest(app.getHttpServer())
            .post('/it4788/add_post')
            .set('x-user-token', pendingOnly.token)
            .field('token', pendingOnly.token)
            .field('course_id', teacher.id)
            .field('exercise_id', refPost.id)
            .field('device_master', '1')
            .field('described', 'Attempt with pending request only')
            .attach('left_video', validVideoPath);

        expect(resUnenrolled.body.code).toBe(ResponseCode.NOT_ACCESS);
        expect(resPending.body.code).toBe(ResponseCode.NOT_ACCESS);

        const afterCount = await prisma.post.count({
            where: { ownerId: { in: [unenrolled.id, pendingOnly.id] } },
        });
        expect(afterCount).toBe(0);
    });

    it('4. Teacher post permissions: teachers cannot edit or delete published reference lessons', async () => {
        const teacher = await createUser('0920000031', UserRole.GV, 'Teacher Imm', 'tok-t-imm');
        const refPost = await prisma.post.create({
            data: {
                ownerId: teacher.id,
                content: 'Immutable Reference Lesson',
                media: ['http://localhost:3000/it4788/videos/immutable.mp4/stream'],
                leftVideo: 'http://localhost:3000/it4788/videos/immutable.mp4/stream',
                courseId: teacher.id,
            },
        });

        const editRes = await supertest(app.getHttpServer())
            .post('/it4788/edit_post')
            .send({
                token: teacher.token,
                id: refPost.id,
                described: 'Attempted teacher edit',
            });
        expect(editRes.status).toBe(403);
        expect(editRes.body.code).toBe(ResponseCode.NOT_ACCESS);

        const delRes = await supertest(app.getHttpServer())
            .delete(`/it4788/delete_post/${refPost.id}`)
            .set('x-user-token', teacher.token);
        expect(delRes.status).toBe(403);
        expect(delRes.body.code).toBe(ResponseCode.NOT_ACCESS);

        const intact = await prisma.post.findUnique({ where: { id: refPost.id } });
        expect(intact).toBeTruthy();
        expect(intact?.content).toBe('Immutable Reference Lesson');
        expect(intact?.isLocked).toBe(false);
    });

    it('5. Course capacity concurrency: 499 enrolled + 2 concurrent approvals yields exactly 1 success and 500 total', async () => {
        const teacher = await createUser('0920000041', UserRole.GV, 'Teacher Cap', 'tok-t-cap');

        // Create 499 enrolled students + 2 pending students in bulk
        const studentIds: string[] = [];
        const bulkUsers = Array.from({ length: 501 }, (_, idx) => {
            const num = String(idx + 1).padStart(4, '0');
            return {
                phonenumber: `0989${num}00`,
                password: pw,
                username: `Cap Student ${num}`,
                role: UserRole.HV,
                status: UserStatus.ACTIVE,
                token: `tok-cap-${num}`,
            };
        });
        await prisma.user.createMany({ data: bulkUsers });

        const createdStudents = await prisma.user.findMany({
            where: { phonenumber: { startsWith: '0989' } },
            orderBy: { phonenumber: 'asc' },
            select: { id: true, phonenumber: true },
        });
        expect(createdStudents).toHaveLength(501);
        for (const s of createdStudents) {
            studentIds.push(s.id);
        }

        const enrolled499 = studentIds.slice(0, 499).map((studentId) => ({
            studentId,
            teacherId: teacher.id,
        }));
        await prisma.enrollment.createMany({ data: enrolled499 });

        const candA = studentIds[499];
        const candB = studentIds[500];
        await prisma.enrollmentRequest.createMany({
            data: [
                { studentId: candA, teacherId: teacher.id },
                { studentId: candB, teacherId: teacher.id },
            ],
        });

        // Fire two concurrent approval requests via separate HTTP requests
        const [resA, resB] = await Promise.all([
            supertest(app.getHttpServer())
                .post('/it4788/set_approve_enrollment')
                .send({ token: teacher.token, user_id: candA, is_accept: '1' }),
            supertest(app.getHttpServer())
                .post('/it4788/set_approve_enrollment')
                .send({ token: teacher.token, user_id: candB, is_accept: '1' }),
        ]);

        const okCount = [resA, resB].filter((r) => r.status === 200 && r.body.code === ResponseCode.OK).length;
        const failCount = [resA, resB].filter((r) => r.body.code !== ResponseCode.OK).length;
        expect(okCount).toBe(1);
        expect(failCount).toBe(1);

        const finalEnrollmentCount = await prisma.enrollment.count({
            where: { teacherId: teacher.id },
        });
        expect(finalEnrollmentCount).toBe(500);

        const remainingPending = await prisma.enrollmentRequest.findMany({
            where: { teacherId: teacher.id },
        });
        expect(remainingPending).toHaveLength(1);

        const approvedCandidate =
            resA.body.code === ResponseCode.OK ? candA : candB;
        const rejectedCandidate =
            resA.body.code === ResponseCode.OK ? candB : candA;

        expect(remainingPending[0].studentId).toBe(rejectedCandidate);
        const approvedRow = await prisma.enrollment.findFirst({
            where: { teacherId: teacher.id, studentId: approvedCandidate },
        });
        const rejectedRow = await prisma.enrollment.findFirst({
            where: { teacherId: teacher.id, studentId: rejectedCandidate },
        });
        expect(approvedRow).toBeTruthy();
        expect(rejectedRow).toBeNull();
    }, 30000);

    it('6. Video validation: rejects short synthetic video (2s) and accepts valid synthetic video (11s) with AI mocked', async () => {
        const teacher = await createUser('0920000051', UserRole.GV, 'Teacher Vid', 'tok-t-vid');
        const student = await createUser('0920000052', UserRole.HV, 'Student Vid', 'tok-s-vid');

        const refPost = await prisma.post.create({
            data: {
                ownerId: teacher.id,
                content: 'Reference Video Check',
                media: ['http://localhost:3000/it4788/videos/ref-vid.mp4/stream'],
                leftVideo: 'http://localhost:3000/it4788/videos/ref-vid.mp4/stream',
                courseId: teacher.id,
            },
        });
        await prisma.enrollment.create({
            data: { studentId: student.id, teacherId: teacher.id },
        });

        // Short 2s video must be rejected before post creation
        const shortRes = await supertest(app.getHttpServer())
            .post('/it4788/add_post')
            .set('x-user-token', student.token)
            .field('token', student.token)
            .field('course_id', teacher.id)
            .field('exercise_id', refPost.id)
            .field('device_master', '1')
            .field('described', 'Too short submission')
            .attach('left_video', shortVideoPath);

        expect(shortRes.body.code).toBe(ResponseCode.INVALID_PARAMETER_VALUE);
        expect(String(shortRes.body.message)).toContain('at least 10 seconds');

        const postsAfterShort = await prisma.post.count({ where: { ownerId: student.id } });
        expect(postsAfterShort).toBe(0);

        // Valid 11s video must pass validation and create the submission post
        const validRes = await supertest(app.getHttpServer())
            .post('/it4788/add_post')
            .set('x-user-token', student.token)
            .field('token', student.token)
            .field('course_id', teacher.id)
            .field('exercise_id', refPost.id)
            .field('device_master', '1')
            .field('described', 'Valid 11s submission')
            .attach('left_video', validVideoPath);

        expect(validRes.status).toBe(200);
        expect(validRes.body.code).toBe(ResponseCode.OK);
        expect(validRes.body.data?.id).toBeTruthy();

        const createdPost = await prisma.post.findUnique({
            where: { id: validRes.body.data.id },
        });
        expect(createdPost).toBeTruthy();
        expect(createdPost?.exerciseId).toBe(refPost.id);
    }, 30000);
});
