import { Test, TestingModule } from '@nestjs/testing';
import { MediaService, MAX_VIDEO_SIZE_BYTES } from '../../src/posts/media.service';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import { execFileSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { ApiException } from '../../src/common/exceptions/api.exception';
import { ResponseCode } from '../../src/enums/response-code.enum';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('cloudinary', () => ({
    v2: {
        config: jest.fn(),
        uploader: {
            upload_stream: jest.fn(),
        },
    },
}));

describe('MediaService', () => {
    let service: MediaService;

    const mockConfig = {
        MEDIA_BASE_URL: 'http://localhost:8000',
        MEDIA_API_KEY: 'mock_key',
        MEDIA_API_SUBJECT: 'mock_subject',
        SERVER_URL: 'http://localhost:3000',
        CLOUDINARY_CLOUD_NAME: 'mock_cloud',
        CLOUDINARY_API_KEY: 'mock_c_key',
        CLOUDINARY_API_SECRET: 'mock_c_secret',
        USE_CLOUDINARY: 'true',
        MEDIA_STORAGE_MODE: 'cloudinary',
    };

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                MediaService,
                {
                    provide: ConfigService,
                    useValue: {
                        get: jest.fn((key: string) => mockConfig[key as keyof typeof mockConfig]),
                    },
                },
            ],
        }).compile();

        service = module.get<MediaService>(MediaService);
        (service as any).useCloudinary = true;
    });

    afterEach(() => {
        jest.clearAllMocks();
    });

    it('should be defined', () => {
        expect(service).toBeDefined();
    });

    describe('getProxiedUrl', () => {
        it('should bypass Cloudinary URLs', () => {
            const cloudinaryUrl =
                'https://res.cloudinary.com/dxqd8pxuj/video/upload/v12345/sample.mp4';
            expect(service.getProxiedUrl(cloudinaryUrl)).toBe(cloudinaryUrl);
        });

        it('should proxy RunPod server URLs', () => {
            const directUrl = 'http://localhost:8000/v1/videos/vid_123/download';
            expect(service.getProxiedUrl(directUrl)).toBe(
                'http://localhost:3000/it4788/videos/vid_123/stream',
            );
        });

        it('should return already proxied URLs as-is (with stream)', () => {
            const proxiedUrl = 'http://localhost:3000/it4788/videos/vid_123/stream';
            expect(service.getProxiedUrl(proxiedUrl)).toBe(proxiedUrl);
        });

        it('should convert download proxy URL to stream proxy URL', () => {
            const downloadProxiedUrl = 'http://localhost:3000/it4788/videos/vid_123/download';
            expect(service.getProxiedUrl(downloadProxiedUrl)).toBe(
                'http://localhost:3000/it4788/videos/vid_123/stream',
            );
        });
    });

    describe.skip('uploadFile - Cloudinary', () => {
        it('should upload video to Cloudinary when configured', async () => {
            const mockSecureUrl = 'https://res.cloudinary.com/dxqd8pxuj/video/upload/sample.mp4';
            const mockUploadStream = jest.fn(
                (options: any, callback: (error: any, result: any) => void) => {
                    setTimeout(() => {
                        callback(null, { secure_url: mockSecureUrl });
                    }, 0);
                    return {
                        end: jest.fn(),
                    };
                },
            );

            (cloudinary.uploader.upload_stream as jest.Mock).mockImplementation(mockUploadStream);

            const mockFile = {
                buffer: Buffer.from('fake-video-content'),
                mimetype: 'video/mp4',
                originalname: 'video.mp4',
            } as Express.Multer.File;

            const url = await service.uploadFile(mockFile);
            expect(url).toBe(mockSecureUrl);
            expect(cloudinary.uploader.upload_stream).toHaveBeenCalledWith(
                expect.objectContaining({
                    resource_type: 'video',
                    folder: 'mercari_media',
                }),
                expect.any(Function),
            );
        });

        it('should upload image to Cloudinary when configured', async () => {
            const mockSecureUrl = 'https://res.cloudinary.com/dxqd8pxuj/image/upload/sample.jpg';
            const mockUploadStream = jest.fn(
                (options: any, callback: (error: any, result: any) => void) => {
                    setTimeout(() => {
                        callback(null, { secure_url: mockSecureUrl });
                    }, 0);
                    return {
                        end: jest.fn(),
                    };
                },
            );

            (cloudinary.uploader.upload_stream as jest.Mock).mockImplementation(mockUploadStream);

            const mockFile = {
                buffer: Buffer.from('fake-image-content'),
                mimetype: 'image/jpeg',
                originalname: 'image.jpg',
            } as Express.Multer.File;

            const url = await service.uploadFile(mockFile);
            expect(url).toBe(mockSecureUrl);
            expect(cloudinary.uploader.upload_stream).toHaveBeenCalledWith(
                expect.objectContaining({
                    resource_type: 'image',
                    folder: 'mercari_media',
                }),
                expect.any(Function),
            );
        });
    });

    describe('local storage', () => {
        let tempDir: string;
        let localService: MediaService;

        beforeEach(async () => {
            tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dance-skill-media-'));
            const localConfig = new ConfigService({
                MEDIA_STORAGE_MODE: 'local',
                MEDIA_STORAGE_DIR: tempDir,
                SERVER_URL: 'http://127.0.0.1:3000',
                USE_CLOUDINARY: 'false',
            });
            localService = new MediaService(localConfig);
        });

        afterEach(async () => {
            await fs.promises.rm(tempDir, { recursive: true, force: true });
        });

        it('stores and streams a complete video', async () => {
            const content = Buffer.from('local-video-content');
            const url = await localService.uploadFile({
                buffer: content,
                mimetype: 'video/mp4',
                originalname: 'teacher.mp4',
            } as Express.Multer.File);
            const fileName = new URL(url).pathname.split('/').at(-2);

            expect(fileName).toMatch(/^[0-9a-f-]+\.mp4$/);
            const response = await localService.getVideoResponse(fileName!);
            expect(response.status).toBe(200);
            expect(response.headers.get('content-type')).toBe('video/mp4');
            expect(Buffer.from(await response.arrayBuffer())).toEqual(content);
        });

        it('supports HTTP byte ranges', async () => {
            const url = await localService.uploadFile({
                buffer: Buffer.from('0123456789'),
                mimetype: 'video/webm',
                originalname: 'student.webm',
            } as Express.Multer.File);
            const fileName = new URL(url).pathname.split('/').at(-2);

            const response = await localService.getVideoResponse(fileName!, 'bytes=2-5');
            expect(response.status).toBe(206);
            expect(response.headers.get('content-range')).toBe('bytes 2-5/10');
            expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('2345');
        });

        it('rejects path traversal identifiers', async () => {
            await expect(localService.getVideoResponse('../secret.mp4')).rejects.toThrow(
                'Invalid local media identifier',
            );
        });
    });

    describe('validateVideoFile (FFmpeg metadata & decodability)', () => {
        let tempDir: string;
        let localService: MediaService;

        function generateSyntheticMp4(durationSec: number, name: string): Buffer {
            const outPath = path.join(tempDir, name);
            execFileSync(
                ffmpegPath!,
                [
                    '-y',
                    '-f',
                    'lavfi',
                    '-i',
                    `color=c=blue:s=160x120:r=2:d=${durationSec}`,
                    '-c:v',
                    'mpeg4',
                    '-pix_fmt',
                    'yuv420p',
                    outPath,
                ],
                { stdio: 'ignore' },
            );
            return fs.readFileSync(outPath);
        }

        beforeEach(async () => {
            tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dance-skill-validate-'));
            localService = new MediaService(
                new ConfigService({
                    MEDIA_STORAGE_MODE: 'local',
                    MEDIA_STORAGE_DIR: tempDir,
                    SERVER_URL: 'http://127.0.0.1:3000',
                    USE_CLOUDINARY: 'false',
                }),
            );
        });

        afterEach(async () => {
            await fs.promises.rm(tempDir, { recursive: true, force: true });
        });

        it('accepts a valid decodable 10-second MP4 video', async () => {
            const buffer = generateSyntheticMp4(10.2, 'valid-10s.mp4');
            const result = await localService.validateVideoFile({
                buffer,
                size: buffer.length,
                mimetype: 'video/mp4',
                originalname: 'valid-10s.mp4',
            } as Express.Multer.File);

            expect(result.durationSec).toBeGreaterThanOrEqual(10);
            expect(result.format).toContain('mp4');
            expect(result.sizeBytes).toBe(buffer.length);
        }, 15000);

        it('rejects a valid video shorter than 10 seconds', async () => {
            const buffer = generateSyntheticMp4(5.0, 'short-5s.mp4');

            await expect(
                localService.validateVideoFile({
                    buffer,
                    size: buffer.length,
                    mimetype: 'video/mp4',
                    originalname: 'short-5s.mp4',
                } as Express.Multer.File),
            ).rejects.toMatchObject({
                code: ResponseCode.INVALID_PARAMETER_VALUE,
            });
        }, 15000);

        it('rejects corrupted or undecodable bytes disguised with .mp4 extension', async () => {
            const buffer = Buffer.from('not-a-real-mp4-video-stream');

            await expect(
                localService.validateVideoFile({
                    buffer,
                    size: buffer.length,
                    mimetype: 'video/mp4',
                    originalname: 'corrupted.mp4',
                } as Express.Multer.File),
            ).rejects.toBeInstanceOf(ApiException);
        });

        it('rejects unsupported MIME / file content and oversized files', async () => {
            await expect(
                localService.validateVideoFile({
                    buffer: Buffer.from('plain text'),
                    size: 10,
                    mimetype: 'text/plain',
                    originalname: 'notes.txt',
                } as Express.Multer.File),
            ).rejects.toMatchObject({ code: ResponseCode.INVALID_PARAMETER_VALUE });

            await expect(
                localService.validateVideoFile({
                    buffer: Buffer.from('small-buf'),
                    size: MAX_VIDEO_SIZE_BYTES + 1,
                    mimetype: 'video/mp4',
                    originalname: 'huge.mp4',
                } as Express.Multer.File),
            ).rejects.toMatchObject({ code: ResponseCode.FILE_SIZE_EXCEEDED });
        });

        it('enforces 10-120s inclusive duration boundaries (9.99s, 10s, 120s, 120.01s)', async () => {
            const inspectSpy = jest.spyOn(localService as any, 'inspectVideoWithFfmpeg');
            const makeFile = (name: string) =>
                ({
                    buffer: Buffer.from('mp4-bytes'),
                    size: 9,
                    mimetype: 'video/mp4',
                    originalname: name,
                }) as Express.Multer.File;

            inspectSpy.mockResolvedValueOnce({ durationSec: 9.99, format: 'mp4' });
            await expect(localService.validateVideoFile(makeFile('9_99.mp4'))).rejects.toMatchObject({
                code: ResponseCode.INVALID_PARAMETER_VALUE,
            });

            inspectSpy.mockResolvedValueOnce({ durationSec: 10.0, format: 'mp4' });
            await expect(localService.validateVideoFile(makeFile('10_0.mp4'))).resolves.toMatchObject(
                { durationSec: 10.0 },
            );

            inspectSpy.mockResolvedValueOnce({ durationSec: 120.0, format: 'mp4' });
            await expect(
                localService.validateVideoFile(makeFile('120_0.mp4')),
            ).resolves.toMatchObject({ durationSec: 120.0 });

            inspectSpy.mockResolvedValueOnce({ durationSec: 120.01, format: 'mp4' });
            await expect(
                localService.validateVideoFile(makeFile('120_01.mp4')),
            ).rejects.toMatchObject({
                code: ResponseCode.INVALID_PARAMETER_VALUE,
            });
        });
    });
});
