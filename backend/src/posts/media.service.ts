import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import 'multer';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { randomUUID } from 'crypto';
import { spawn } from 'child_process';
import { v2 as cloudinary } from 'cloudinary';
import * as ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import { ApiException } from '../common/exceptions/api.exception.ts';
import { ResponseCode } from '../enums/response-code.enum.ts';

export const MIN_VIDEO_DURATION_SEC = 10;
export const MAX_VIDEO_DURATION_SEC = 120;
export const MAX_VIDEO_SIZE_BYTES = 100 * 1024 * 1024;
const VIDEO_INSPECT_TIMEOUT_MS = 15_000;
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);
const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm']);
const ALLOWED_CONTAINER_TOKENS = new Set(['mp4', 'mov', 'webm']);

export interface ValidatedVideoMetadata {
    durationSec: number;
    format: string;
    sizeBytes: number;
}

const ffmpegFn = typeof ffmpeg === 'function' ? ffmpeg : (ffmpeg as any).default;

if (ffmpegPath) {
    if (typeof ffmpeg.setFfmpegPath === 'function') {
        ffmpeg.setFfmpegPath(ffmpegPath);
    } else if (ffmpegFn && typeof ffmpegFn.setFfmpegPath === 'function') {
        ffmpegFn.setFfmpegPath(ffmpegPath);
    }
}

@Injectable()
export class MediaService {
    private readonly baseUrl: string;
    private readonly apiKey: string;
    private readonly subject: string;
    private readonly serverUrl: string;
    private readonly it4788Prefix = 'it4788';
    private readonly useCloudinary: boolean;
    private readonly storageMode: 'local' | 'remote' | 'cloudinary';
    private readonly storageDir: string;

    constructor(private configService: ConfigService) {
        this.baseUrl = this.configService.get<string>('MEDIA_BASE_URL') || 'http://localhost:8000';
        this.apiKey = this.configService.get<string>('MEDIA_API_KEY') || 'default_key';
        this.subject = this.configService.get<string>('MEDIA_API_SUBJECT') || 'default_subject';
        this.serverUrl = this.configService.get<string>('SERVER_URL') || 'http://localhost:3000';
        const configuredStorageMode =
            this.configService.get<string>('MEDIA_STORAGE_MODE')?.toLowerCase() || 'local';
        this.storageMode = ['local', 'remote', 'cloudinary'].includes(configuredStorageMode)
            ? (configuredStorageMode as 'local' | 'remote' | 'cloudinary')
            : 'local';
        const configuredStorageDir =
            this.configService.get<string>('MEDIA_STORAGE_DIR') || './storage/media';
        this.storageDir = path.resolve(process.cwd(), configuredStorageDir);

        const cloudName = this.configService.get<string>('CLOUDINARY_CLOUD_NAME');
        const cApiKey = this.configService.get<string>('CLOUDINARY_API_KEY');
        const cApiSecret = this.configService.get<string>('CLOUDINARY_API_SECRET');
        this.useCloudinary =
            this.storageMode === 'cloudinary' ||
            this.configService.get<string>('USE_CLOUDINARY') === 'true';

        if (this.useCloudinary && (!cloudName || !cApiKey || !cApiSecret)) {
            throw new Error(
                'USE_CLOUDINARY=true requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET',
            );
        }

        if (this.useCloudinary) {
            cloudinary.config({
                cloud_name: cloudName,
                api_key: cApiKey,
                api_secret: cApiSecret,
            });
        }

        if (this.storageMode === 'local') {
            fs.mkdirSync(this.storageDir, { recursive: true });
        }
    }

    private getFileExtension(file: Express.Multer.File): string {
        const extensionByMime: Record<string, string> = {
            'video/mp4': '.mp4',
            'video/quicktime': '.mov',
            'video/webm': '.webm',
            'image/jpeg': '.jpg',
            'image/png': '.png',
            'image/webp': '.webp',
        };
        const originalExtension = path.extname(file.originalname || '').toLowerCase();
        const allowedExtensions = new Set([
            '.mp4',
            '.mov',
            '.webm',
            '.jpg',
            '.jpeg',
            '.png',
            '.webp',
        ]);

        return (
            extensionByMime[file.mimetype] ||
            (allowedExtensions.has(originalExtension) ? originalExtension : '.bin')
        );
    }

    private async uploadToLocalStorage(file: Express.Multer.File): Promise<string> {
        const fileName = `${randomUUID()}${this.getFileExtension(file)}`;
        await fs.promises.writeFile(path.join(this.storageDir, fileName), file.buffer);
        return `${this.serverUrl}/${this.it4788Prefix}/videos/${fileName}/stream`;
    }

    private getLocalFilePath(fileName: string): string {
        if (!/^[0-9a-f-]+\.(mp4|mov|webm|jpg|jpeg|png|webp|bin)$/i.test(fileName)) {
            throw new Error('Invalid local media identifier');
        }

        return path.join(this.storageDir, fileName);
    }

    private getContentType(fileName: string): string {
        const contentTypes: Record<string, string> = {
            '.mp4': 'video/mp4',
            '.mov': 'video/quicktime',
            '.webm': 'video/webm',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.webp': 'image/webp',
        };
        return contentTypes[path.extname(fileName).toLowerCase()] || 'application/octet-stream';
    }

    private async getLocalMediaResponse(fileName: string, range?: string): Promise<Response> {
        const filePath = this.getLocalFilePath(fileName);
        const file = await fs.promises.readFile(filePath);
        const headers = new Headers({
            'Accept-Ranges': 'bytes',
            'Content-Type': this.getContentType(fileName),
        });

        if (!range) {
            headers.set('Content-Length', String(file.length));
            return new Response(file, { status: 200, headers });
        }

        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!match) {
            return new Response('Invalid range', { status: 416 });
        }

        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Math.min(Number(match[2]), file.length - 1) : file.length - 1;
        if (
            !Number.isSafeInteger(start) ||
            !Number.isSafeInteger(end) ||
            start > end ||
            start >= file.length
        ) {
            return new Response('Range not satisfiable', {
                status: 416,
                headers: { 'Content-Range': `bytes */${file.length}` },
            });
        }

        const partial = file.subarray(start, end + 1);
        headers.set('Content-Length', String(partial.length));
        headers.set('Content-Range', `bytes ${start}-${end}/${file.length}`);
        return new Response(partial, { status: 206, headers });
    }

    private async uploadToCloudinary(file: Express.Multer.File): Promise<string> {
        return new Promise<string>((resolve, reject) => {
            let resourceType: 'image' | 'video' | 'raw' | 'auto' = 'auto';
            if (file.mimetype) {
                if (file.mimetype.startsWith('video/')) {
                    resourceType = 'video';
                } else if (file.mimetype.startsWith('image/')) {
                    resourceType = 'image';
                }
            } else if (file.originalname) {
                const ext = path.extname(file.originalname).toLowerCase();
                if (['.mp4', '.mov', '.avi', '.mkv', '.webm', '.3gp'].includes(ext)) {
                    resourceType = 'video';
                } else if (['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'].includes(ext)) {
                    resourceType = 'image';
                }
            }

            const uploadStream = cloudinary.uploader.upload_stream(
                {
                    resource_type: resourceType,
                    folder: 'mercari_media',
                },
                (error, result) => {
                    if (error) {
                        reject(new Error(`Cloudinary upload failed: ${error.message}`));
                    } else if (result && result.secure_url) {
                        resolve(result.secure_url);
                    } else {
                        reject(
                            new Error(
                                'Cloudinary upload failed: secure_url is missing in response',
                            ),
                        );
                    }
                },
            );

            uploadStream.end(file.buffer);
        });
    }

    async uploadFile(file: Express.Multer.File): Promise<string> {
        if (this.useCloudinary) {
            return this.uploadToCloudinary(file);
        }

        if (this.storageMode === 'local') {
            return this.uploadToLocalStorage(file);
        }

        const formData = new FormData();

        // Fix: Use Uint8Array to wrap buffer for standard fetch Blob compatibility
        const blob = new Blob([new Uint8Array(file.buffer)], { type: file.mimetype });
        formData.append('file', blob, file.originalname);

        const response = await fetch(`${this.baseUrl}/v1/videos/upload`, {
            method: 'POST',
            headers: {
                'X-WHAM-Subject': this.subject,
                'X-WHAM-Api-Key': this.apiKey,
            },
            body: formData,
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(
                `Failed to upload to media server: ${response.statusText} - ${errorText}`,
            );
        }

        const data = (await response.json()) as { video_id?: string; id?: string };
        const videoId = data.video_id || data.id;

        // Return the stream URL pointing to our proxy
        return `${this.serverUrl}/${this.it4788Prefix}/videos/${videoId}/stream`;
    }

    /**
     * Upload ảnh (avatar, coverImage...).
     * - Nếu Cloudinary được bật: upload thẳng lên Cloudinary (hỗ trợ image natively).
     * - Nếu không: wrap buffer ảnh vào mock file dạng video/mp4 để media server chấp nhận
     *   (cùng trick với thumbnail), trả về URL kèm ?is_thumb=true để proxy render đúng content-type.
     */
    async uploadImage(file: Express.Multer.File): Promise<string> {
        if (this.useCloudinary) {
            return this.uploadToCloudinary(file);
        }

        if (this.storageMode === 'local') {
            return this.uploadToLocalStorage(file);
        }

        // Wrap ảnh thành mock video file để upload lên media server
        const mockFile: Express.Multer.File = {
            ...file,
            originalname: 'image.mp4',
            mimetype: 'video/mp4',
        };

        const formData = new FormData();
        const blob = new Blob([new Uint8Array(mockFile.buffer)], { type: mockFile.mimetype });
        formData.append('file', blob, mockFile.originalname);

        const response = await fetch(`${this.baseUrl}/v1/videos/upload`, {
            method: 'POST',
            headers: {
                'X-WHAM-Subject': this.subject,
                'X-WHAM-Api-Key': this.apiKey,
            },
            body: formData,
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(
                `Failed to upload image to media server: ${response.statusText} - ${errorText}`,
            );
        }

        const data = (await response.json()) as { video_id?: string; id?: string };
        const videoId = data.video_id || data.id;

        // Trả về URL kèm ?is_thumb=true để proxy set Content-Type: image/jpeg
        return `${this.serverUrl}/${this.it4788Prefix}/videos/${videoId}/stream?is_thumb=true`;
    }

    async getVideoResponse(videoId: string, range?: string): Promise<Response> {
        if (this.storageMode === 'local') {
            return this.getLocalMediaResponse(videoId, range);
        }

        const headers: Record<string, string> = {
            'X-WHAM-Subject': this.subject,
            'X-WHAM-Api-Key': this.apiKey,
        };
        if (range) {
            headers['Range'] = range;
        }

        const response = await fetch(`${this.baseUrl}/v1/videos/${videoId}/download`, {
            method: 'GET',
            headers,
        });

        if (!response.ok && response.status !== 206) {
            throw new Error(`Failed to fetch video from storage: ${response.statusText}`);
        }

        return response;
    }

    /**
     * Helper to convert direct storage URLs to proxied URLs for backward compatibility
     */
    getProxiedUrl(originalUrl: string): string {
        if (!originalUrl) {
            return originalUrl;
        }

        // If it's a Cloudinary URL, return as is immediately
        if (originalUrl.includes('cloudinary.com')) {
            return originalUrl;
        }

        // If it's already a proxied URL, return as is
        if (originalUrl.includes(`/${this.it4788Prefix}/videos/`)) {
            // But make sure it uses /stream instead of /download
            return originalUrl.replace('/download', '/stream');
        }

        // If it's a direct storage URL, extract videoId and convert
        // Example: http://localhost:8000/v1/videos/vid_123/download
        const match = originalUrl.match(/\/v1\/videos\/([^/]+)/);
        if (match && match[1]) {
            const videoId = match[1];
            return `${this.serverUrl}/${this.it4788Prefix}/videos/${videoId}/stream`;
        }

        return originalUrl;
    }

    async validateVideoFile(file: Express.Multer.File): Promise<ValidatedVideoMetadata> {
        if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
            throw new ApiException(
                ResponseCode.INVALID_PARAMETER_VALUE,
                'Uploaded video file is empty',
            );
        }

        const sizeBytes = Math.max(file.size || 0, file.buffer.length);
        if (sizeBytes > MAX_VIDEO_SIZE_BYTES) {
            throw new ApiException(
                ResponseCode.FILE_SIZE_EXCEEDED,
                'Video file exceeds the 100 MB maximum limit',
            );
        }

        const mime = (file.mimetype || '').toLowerCase().trim();
        if (mime && !ALLOWED_VIDEO_MIMES.has(mime)) {
            throw new ApiException(
                ResponseCode.INVALID_PARAMETER_VALUE,
                `Unsupported video MIME type: ${file.mimetype}`,
            );
        }

        const ext = path.extname(file.originalname || '').toLowerCase();
        if (ext && !ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
            throw new ApiException(
                ResponseCode.INVALID_PARAMETER_VALUE,
                `Unsupported video file extension: ${ext}`,
            );
        }

        const tempExt = ALLOWED_VIDEO_EXTENSIONS.has(ext) ? ext : '.mp4';
        const tempPath = path.join(os.tmpdir(), `dance-validate-${randomUUID()}${tempExt}`);

        try {
            await fs.promises.writeFile(tempPath, file.buffer);
            const { durationSec, format } = await this.inspectVideoWithFfmpeg(tempPath);

            if (durationSec < MIN_VIDEO_DURATION_SEC) {
                throw new ApiException(
                    ResponseCode.INVALID_PARAMETER_VALUE,
                    `Each video must be at least ${MIN_VIDEO_DURATION_SEC} seconds long (got ${durationSec.toFixed(1)}s)`,
                );
            }

            if (durationSec > MAX_VIDEO_DURATION_SEC) {
                throw new ApiException(
                    ResponseCode.INVALID_PARAMETER_VALUE,
                    `Each video must be ${MAX_VIDEO_DURATION_SEC} seconds or shorter (got ${durationSec.toFixed(1)}s)`,
                );
            }

            return { durationSec, format, sizeBytes };
        } finally {
            await fs.promises.unlink(tempPath).catch(() => undefined);
        }
    }

    private inspectVideoWithFfmpeg(
        videoPath: string,
    ): Promise<{ durationSec: number; format: string }> {
        const binaryPath = ffmpegPath;
        if (!binaryPath) {
            return Promise.reject(
                new ApiException(
                    ResponseCode.UNKNOWN_ERROR,
                    'Video inspection binary is unavailable',
                ),
            );
        }

        return new Promise((resolve, reject) => {
            const args = [
                '-v',
                'info',
                '-i',
                videoPath,
                '-map',
                '0:v:0',
                '-frames:v',
                '1',
                '-f',
                'null',
                '-',
            ];
            const child = spawn(binaryPath, args, { windowsHide: true });
            let stderr = '';
            let settled = false;

            const timer = setTimeout(() => {
                if (settled) {
                    return;
                }
                settled = true;
                child.kill('SIGKILL');
                reject(
                    new ApiException(
                        ResponseCode.INVALID_PARAMETER_VALUE,
                        'Video inspection timed out',
                    ),
                );
            }, VIDEO_INSPECT_TIMEOUT_MS);

            child.stderr.on('data', (chunk: Buffer | string) => {
                stderr += chunk.toString();
            });

            child.on('error', () => {
                if (settled) {
                    return;
                }
                settled = true;
                clearTimeout(timer);
                reject(
                    new ApiException(
                        ResponseCode.INVALID_PARAMETER_VALUE,
                        'Failed to inspect uploaded video',
                    ),
                );
            });

            child.on('close', (code) => {
                if (settled) {
                    return;
                }
                settled = true;
                clearTimeout(timer);

                if (code !== 0) {
                    reject(
                        new ApiException(
                            ResponseCode.INVALID_PARAMETER_VALUE,
                            'Uploaded file is corrupted or not a decodable video',
                        ),
                    );
                    return;
                }

                const inputMatch = /Input #0,\s*([^,\s]+(?:,[^,\s]+)*),\s*from/i.exec(stderr);
                const format = inputMatch ? inputMatch[1].toLowerCase() : '';
                const formatTokens = format.split(',').map((t) => t.trim());
                if (!formatTokens.some((token) => ALLOWED_CONTAINER_TOKENS.has(token))) {
                    reject(
                        new ApiException(
                            ResponseCode.INVALID_PARAMETER_VALUE,
                            `Unsupported video container format: ${format || 'unknown'}`,
                        ),
                    );
                    return;
                }

                if (!/Stream #\d+:\d+.*Video:/i.test(stderr)) {
                    reject(
                        new ApiException(
                            ResponseCode.INVALID_PARAMETER_VALUE,
                            'Uploaded file does not contain a valid video stream',
                        ),
                    );
                    return;
                }

                const durationMatch = /Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr);
                if (!durationMatch) {
                    reject(
                        new ApiException(
                            ResponseCode.INVALID_PARAMETER_VALUE,
                            'Could not determine video duration from metadata',
                        ),
                    );
                    return;
                }

                const hours = Number(durationMatch[1]);
                const minutes = Number(durationMatch[2]);
                const seconds = Number(durationMatch[3]);
                const durationSec = hours * 3600 + minutes * 60 + seconds;
                if (!Number.isFinite(durationSec) || durationSec <= 0) {
                    reject(
                        new ApiException(
                            ResponseCode.INVALID_PARAMETER_VALUE,
                            'Video duration metadata is invalid',
                        ),
                    );
                    return;
                }

                resolve({ durationSec, format });
            });
        });
    }

    private async extractThumbnailFromVideo(
        videoFilePath: string,
        thumbnailFilePath: string,
    ): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            ffmpegFn(videoFilePath)
                .screenshots({
                    timestamps: [1], // Giây thứ 1
                    filename: path.basename(thumbnailFilePath),
                    folder: path.dirname(thumbnailFilePath),
                    size: '640x?', // Scale giữ tỷ lệ
                })
                .on('end', () => resolve())
                .on('error', (err: any) =>
                    reject(err instanceof Error ? err : new Error(String(err))),
                );
        });
    }

    async generateAndUploadThumbnail(
        videoFile: Express.Multer.File,
        videoUrl?: string,
    ): Promise<string> {
        if (videoUrl && videoUrl.includes('cloudinary.com')) {
            // Instantly generate the thumbnail URL using Cloudinary dynamic CDN transformations
            return videoUrl
                .replace('/video/upload/', '/video/upload/so_1/')
                .replace(/\.[^/.]+$/, '.jpg');
        }

        const tempDir = path.join(process.cwd(), 'temp_media');
        const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        const tempVideoPath = path.join(tempDir, `temp-video-${uniqueSuffix}.mp4`);
        const tempThumbPath = path.join(tempDir, `temp-thumb-${uniqueSuffix}.jpg`);

        try {
            // 1. Tạo thư mục tạm nếu chưa có
            if (!fs.existsSync(tempDir)) {
                fs.mkdirSync(tempDir, { recursive: true });
            }

            // 2. Ghi video buffer ra file tạm
            await fs.promises.writeFile(tempVideoPath, videoFile.buffer);

            // 3. Trích xuất frame hình bằng FFmpeg
            await this.extractThumbnailFromVideo(tempVideoPath, tempThumbPath);

            // 4. Đọc file thumbnail vừa tạo vào Buffer
            const thumbBuffer = await fs.promises.readFile(tempThumbPath);

            // 5. Dựng đối tượng file giả lập để upload lên storage
            const mockThumbFile: Express.Multer.File = {
                fieldname: 'file',
                originalname: 'thumbnail.mp4',
                encoding: '7bit',
                mimetype: 'video/mp4',
                buffer: thumbBuffer,
                size: thumbBuffer.length,
                destination: '',
                filename: '',
                path: '',
                stream: null as any,
            };

            // 6. Upload ảnh thumbnail thông qua hàm upload của service
            const uploadedThumbUrl = await this.uploadFile(mockThumbFile);
            return `${uploadedThumbUrl}?is_thumb=true`;
        } catch (err) {
            console.error('Lỗi tự động tạo thumbnail:', err);
            return videoUrl || ''; // Trả về link video làm fallback nếu lỗi
        } finally {
            // 7. Đảm bảo dọn dẹp sạch sẽ các file tạm trên ổ đĩa
            try {
                if (fs.existsSync(tempVideoPath)) {
                    await fs.promises.unlink(tempVideoPath);
                }
                if (fs.existsSync(tempThumbPath)) {
                    await fs.promises.unlink(tempThumbPath);
                }
            } catch (cleanupErr) {
                console.error('Không thể dọn dẹp file tạm:', cleanupErr);
            }
        }
    }
}
