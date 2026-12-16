import { INestApplication, PayloadTooLargeException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { PostsController } from '../../src/posts/posts.controller.ts';
import { PostsService } from '../../src/posts/posts.service.ts';
import { SearchHistoryService } from '../../src/posts/search-history.service.ts';
import { MAX_VIDEO_SIZE_BYTES } from '../../src/posts/media.service.ts';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter.ts';
import { ResponseCode } from '../../src/enums/response-code.enum.ts';

describe('PostsController upload boundaries (Module 13B)', () => {
    let app: INestApplication;
    const mockPostsService = {
        addPost: jest.fn().mockResolvedValue({ id: 'post-1' }),
        editPost: jest.fn().mockResolvedValue({ id: 'post-1' }),
    };

    beforeAll(async () => {
        const module: TestingModule = await Test.createTestingModule({
            controllers: [PostsController],
            providers: [
                { provide: PostsService, useValue: mockPostsService },
                { provide: SearchHistoryService, useValue: {} },
            ],
        }).compile();

        app = module.createNestApplication();
        app.useGlobalFilters(new HttpExceptionFilter());
        await app.init();
    });

    afterEach(() => {
        jest.clearAllMocks();
    });

    afterAll(async () => {
        await app.close();
    });

    it('rejects >100 MB video at Multer upload boundary on add_post before calling PostsService', async () => {
        const oversized = Buffer.alloc(MAX_VIDEO_SIZE_BYTES + 1024, 0);

        const res = await request(app.getHttpServer())
            .post('/add_post')
            .field('token', 'tok-1')
            .field('described', 'Oversized clip')
            .attach('left_video', oversized, { filename: 'huge.mp4', contentType: 'video/mp4' });

        expect(res.status).toBe(413);
        expect(res.body).toMatchObject({
            code: ResponseCode.FILE_SIZE_EXCEEDED,
            message: 'File too large',
        });
        expect(mockPostsService.addPost).not.toHaveBeenCalled();
    });

    it('rejects >100 MB video at Multer upload boundary on edit_post before calling PostsService', async () => {
        const oversized = Buffer.alloc(MAX_VIDEO_SIZE_BYTES + 1024, 0);

        const res = await request(app.getHttpServer())
            .post('/edit_post')
            .field('token', 'tok-1')
            .field('id', 'post-1')
            .field('described', 'Oversized replacement')
            .attach('right_video', oversized, { filename: 'huge.mp4', contentType: 'video/mp4' });

        expect(res.status).toBe(413);
        expect(res.body).toMatchObject({
            code: ResponseCode.FILE_SIZE_EXCEEDED,
            message: 'File too large',
        });
        expect(mockPostsService.editPost).not.toHaveBeenCalled();
    });

    it('preserves EXCEPTION_ERROR code for unrelated HTTP 413 errors', async () => {
        mockPostsService.addPost.mockRejectedValueOnce(
            new PayloadTooLargeException('Custom payload limit exceeded'),
        );

        const res = await request(app.getHttpServer())
            .post('/add_post')
            .field('token', 'tok-1')
            .field('described', 'Test');

        expect(res.status).toBe(413);
        expect(res.body).toMatchObject({
            code: ResponseCode.EXCEPTION_ERROR,
            message: 'Custom payload limit exceeded',
        });
    });
});
