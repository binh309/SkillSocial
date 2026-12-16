#!/usr/bin/env node
/**
 * Deterministic H.264 (yuv420p, 640x360, +faststart, bitexact) seed video generator.
 *
 * Generates lightweight, browser-decodable MP4 clips with real visual frames,
 * visible motion across frames, and high-contrast labels:
 *   - backend/prisma/seed-assets/left-view.mp4           ("LEFT VIEW")
 *   - backend/prisma/seed-assets/right-view.mp4          ("RIGHT VIEW")
 *   - backend/prisma/seed-assets/practice-submission.mp4 ("PRACTICE SUBMISSION")
 *
 * `backend/prisma/seed.js` copies these pre-built files directly so `ffmpeg` is
 * NOT required at seed runtime.
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(REPO_ROOT, 'backend', 'prisma', 'seed-assets');

function resolveFfmpegBinary() {
    if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
        return process.env.FFMPEG_PATH;
    }
    try {
        const backendRequire = createRequire(path.join(REPO_ROOT, 'backend', 'package.json'));
        const staticPath = backendRequire('ffmpeg-static');
        if (staticPath && fs.existsSync(staticPath)) {
            return staticPath;
        }
    } catch {
        // fall through to PATH lookup
    }
    return 'ffmpeg';
}

function resolveFontFile() {
    const candidates = [
        'C:/Windows/Fonts/arialbd.ttf',
        'C:/Windows/Fonts/arial.ttf',
        'C:/Windows/Fonts/segoeui.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
        '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            // FFmpeg filtergraph requires escaping colons in Windows drive paths (C\:/)
            return candidate.replace(/\\/g, '/').replace(/:/g, '\\:');
        }
    }
    throw new Error('Could not locate a TrueType font for FFmpeg drawtext filter.');
}

const SPECS = [
    {
        fileName: 'left-view.mp4',
        title: 'LEFT VIEW',
        subtitle: 'TEACHER REFERENCE - CAMERA A (640x360)',
        bgHex: '0x122645',
        panelHex: '0x1B3B6F',
        accentHex: '0x1877F2',
        markerHex: '0x4CC9F0',
        motionExprX: '140+300*(0.5+0.5*sin(2*PI*t/2))',
        motionExprY: '195+24*cos(2*PI*t/2)',
    },
    {
        fileName: 'right-view.mp4',
        title: 'RIGHT VIEW',
        subtitle: 'TEACHER REFERENCE - CAMERA B (640x360)',
        bgHex: '0x0F3338',
        panelHex: '0x174E54',
        accentHex: '0x2EC4B6',
        markerHex: '0xCBF3F0',
        motionExprX: '440-300*(0.5+0.5*sin(2*PI*t/2))',
        motionExprY: '195+24*sin(2*PI*t/2)',
    },
    {
        fileName: 'practice-submission.mp4',
        title: 'PRACTICE SUBMISSION',
        subtitle: 'STUDENT ATTEMPT - AI 3D DTW GRADING',
        bgHex: '0x251B42',
        panelHex: '0x382963',
        accentHex: '0x42B72A',
        markerHex: '0xF7B928',
        motionExprX: '290+150*sin(2*PI*t/2)',
        motionExprY: '195+28*abs(cos(PI*t))',
    },
];

function buildFilterGraph(spec, escapedFont) {
    return [
        // Studio stage frame & header band
        `drawbox=x=24:y=20:w=592:h=320:color=${spec.panelHex}:t=fill`,
        `drawbox=x=24:y=20:w=592:h=72:color=${spec.accentHex}:t=fill`,
        `drawbox=x=24:y=20:w=592:h=320:color=white@0.35:t=2`,
        // Studio floor guide line
        `drawbox=x=56:y=292:w=528:h=3:color=white@0.35:t=fill`,
        // Animated dancer torso + limbs + head markers (visible motion on every frame including frame 0)
        `drawbox=x='${spec.motionExprX}':y='${spec.motionExprY}':w=56:h=84:color=${spec.accentHex}:t=fill`,
        `drawbox=x='(${spec.motionExprX})+14':y='(${spec.motionExprY})-34':w=28:h=28:color=${spec.markerHex}:t=fill`,
        `drawbox=x='(${spec.motionExprX})-34':y='(${spec.motionExprY})+10+14*sin(4*PI*t)':w=92+32:h=12:color=${spec.markerHex}@0.9:t=fill`,
        // Animated progress scrubber bar at bottom of stage
        `drawbox=x=56:y=308:w='40+488*(t/4.0)':h=10:color=${spec.markerHex}:t=fill`,
        // Crisp titles
        `drawtext=fontfile='${escapedFont}':text='${spec.title}':fontcolor=white:fontsize=30:x=(w-text_w)/2:y=42`,
        `drawtext=fontfile='${escapedFont}':text='${spec.subtitle}':fontcolor=white@0.92:fontsize=16:x=(w-text_w)/2:y=108`,
    ].join(',');
}

function sha256File(filePath) {
    const bytes = fs.readFileSync(filePath);
    return crypto.createHash('sha256').update(bytes).digest('hex');
}

function main() {
    const ffmpegBin = resolveFfmpegBinary();
    const escapedFont = resolveFontFile();
    fs.mkdirSync(OUT_DIR, { recursive: true });

    const summary = [];
    for (const spec of SPECS) {
        const outPath = path.join(OUT_DIR, spec.fileName);
        const vf = buildFilterGraph(spec, escapedFont);

        const args = [
            '-y',
            '-hide_banner',
            '-loglevel',
            'error',
            '-f',
            'lavfi',
            '-i',
            `color=c=${spec.bgHex}:s=640x360:r=15:d=4.0`,
            '-vf',
            vf,
            '-an',
            '-c:v',
            'libx264',
            '-profile:v',
            'baseline',
            '-level',
            '3.0',
            '-pix_fmt',
            'yuv420p',
            '-crf',
            '26',
            '-preset',
            'medium',
            '-g',
            '15',
            '-threads',
            '1',
            '-x264-params',
            'threads=1:deterministic=1',
            '-fflags',
            '+bitexact',
            '-flags:v',
            '+bitexact',
            '-map_metadata',
            '-1',
            '-movflags',
            '+faststart',
            outPath,
        ];

        const proc = spawnSync(ffmpegBin, args, { encoding: 'utf8' });
        if (proc.status !== 0) {
            throw new Error(
                `FFmpeg failed for ${spec.fileName} (exit ${proc.status}):\n${proc.stderr || proc.stdout}`,
            );
        }

        // Normalize container creation/modification mtime fields if any remain and stat size/hash
        const stat = fs.statSync(outPath);
        summary.push({
            file: spec.fileName,
            bytes: stat.size,
            sha256: sha256File(outPath),
        });
    }

    console.log('Generated deterministic H.264 seed videos in backend/prisma/seed-assets/:');
    console.table(summary);
}

main();
