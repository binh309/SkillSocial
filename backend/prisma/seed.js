/* eslint-disable @typescript-eslint/no-require-imports */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PrismaClient, UserRole, UserStatus } = require('@prisma/client');
const { writeCanonicalSeedArtifacts } = require('./seed-artifacts');

const prisma = new PrismaClient();

// ---------------------------------------------------------------------------
// 1. Deterministic Primitives (Zero Math.random(), Zero raw new Date())
// ---------------------------------------------------------------------------

const ANCHOR_ISO = '2026-12-14T12:00:00.000Z';
const ANCHOR_MS = Date.parse(ANCHOR_ISO);
const SYSTEM_BOT_USER_ID = '00000000-0000-0000-0000-000000000001';
const SEED_PASSWORD_PLAIN = 'Dance123';
const SERVER_URL = (process.env.SERVER_URL || 'http://localhost:3000').replace(/\/$/, '');
const MEDIA_STORAGE_DIR = path.resolve(
    process.cwd(),
    process.env.MEDIA_STORAGE_DIR || './storage/media',
);
const ARTIFACT_STORAGE_DIR = path.resolve(
    process.cwd(),
    process.env.AI_ARTIFACT_STORAGE_DIR || './storage/ai-artifacts',
);

function deterministicUuid(naturalKey) {
    const hash = crypto.createHash('sha256').update(`skillsocial-seed-v2:${naturalKey}`).digest();
    const bytes = Buffer.from(hash.subarray(0, 16));
    bytes[6] = (bytes[6] & 0x0f) | 0x50; // UUID version 5 bit pattern
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function atOffset({ days = 0, hours = 0, minutes = 0, seconds = 0 } = {}) {
    const deltaMs = (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
    return new Date(ANCHOR_MS - deltaMs);
}

function deterministicScryptHash(plain, phonenumber) {
    const salt = crypto
        .createHash('sha256')
        .update(`skillsocial-seed-salt-v2:${phonenumber}`)
        .digest()
        .subarray(0, 16)
        .toString('hex');
    const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
    return `scrypt$${salt}$${derived}`;
}

function countWords(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).filter(Boolean).length;
}

function buildExactCharText(prefix, targetLen) {
    const filler =
        ' Keep your shoulders relaxed, align hips over ankles, maintain smooth breath timing, and hold every extension cleanly across the phrase.';
    let text = prefix;
    while (text.length < targetLen) {
        text += filler;
    }
    text = text.slice(0, targetLen);
    if (text.endsWith(' ')) {
        text = `${text.slice(0, targetLen - 1)}.`;
    }
    if (text.length !== targetLen) {
        throw new Error(`Expected exact length ${targetLen}, got ${text.length}`);
    }
    return text;
}

function buildExactWordText(prefixWords, targetWords) {
    const vocab = [
        'rhythm',
        'posture',
        'alignment',
        'shoulder',
        'elbow',
        'wrist',
        'tempo',
        'balance',
        'groove',
        'transition',
        'extension',
        'control',
        'cadence',
        'spotting',
        'footwork',
        'energy',
        'breath',
        'precision',
        'phrase',
        'flow',
    ];
    const words = prefixWords.trim().split(/\s+/).filter(Boolean);
    let idx = 0;
    while (words.length < targetWords) {
        words.push(vocab[idx % vocab.length]);
        idx += 1;
    }
    const result = words.slice(0, targetWords).join(' ');
    if (countWords(result) !== targetWords) {
        throw new Error(`Expected exact word count ${targetWords}, got ${countWords(result)}`);
    }
    return result;
}

// ---------------------------------------------------------------------------
// 2. Deterministic Minimal ZIP & Artifact Writers (Zero External Deps)
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
        let c = i;
        for (let k = 0; k < 8; k += 1) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[i] = c >>> 0;
    }
    return table;
})();

function crc32(buffer) {
    let crc = 0xffffffff;
    for (let i = 0; i < buffer.length; i += 1) {
        crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function createStoredZipBuffer(entries) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    // Fixed DOS timestamp: 2026-12-14 12:00:00
    const dosTime = (12 << 11) | (0 << 5) | 0;
    const dosDate = ((2026 - 1980) << 9) | (12 << 5) | 14;

    for (const { name, content } of entries) {
        const nameBuf = Buffer.from(name, 'utf8');
        const dataBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
        const crc = crc32(dataBuf);

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0, 6);
        localHeader.writeUInt16LE(0, 8); // store (no compression)
        localHeader.writeUInt16LE(dosTime, 10);
        localHeader.writeUInt16LE(dosDate, 12);
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(dataBuf.length, 18);
        localHeader.writeUInt32LE(dataBuf.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28);

        localParts.push(localHeader, nameBuf, dataBuf);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0, 8);
        centralHeader.writeUInt16LE(0, 10);
        centralHeader.writeUInt16LE(dosTime, 12);
        centralHeader.writeUInt16LE(dosDate, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(dataBuf.length, 20);
        centralHeader.writeUInt32LE(dataBuf.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE(0, 38);
        centralHeader.writeUInt32LE(offset, 42);

        centralParts.push(centralHeader, nameBuf);
        offset += localHeader.length + nameBuf.length + dataBuf.length;
    }

    const centralBuf = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, centralBuf, eocd]);
}

const SEED_ASSETS_DIR = path.join(__dirname, 'seed-assets');

function ensureSeedMediaFiles() {
    fs.mkdirSync(MEDIA_STORAGE_DIR, { recursive: true });

    const slotToAsset = {
        'left-a': 'left-view.mp4',
        'left-b': 'left-view.mp4',
        'right-a': 'right-view.mp4',
        'right-b': 'right-view.mp4',
        practice: 'practice-submission.mp4',
    };

    const urls = {};
    for (const [slot, assetFile] of Object.entries(slotToAsset)) {
        const assetPath = path.join(SEED_ASSETS_DIR, assetFile);
        if (!fs.existsSync(assetPath)) {
            throw new Error(
                `Missing pre-built H.264 seed video asset: ${assetPath}. Run "node scripts/gen-seed-videos.mjs" to regenerate.`,
            );
        }
        const assetBytes = fs.readFileSync(assetPath);
        const fileName = `${deterministicUuid(`seed:media:${slot}`)}.mp4`;
        const fullPath = path.join(MEDIA_STORAGE_DIR, fileName);

        if (!fs.existsSync(fullPath) || !fs.readFileSync(fullPath).equals(assetBytes)) {
            fs.writeFileSync(fullPath, assetBytes);
        }
        urls[slot] = `${SERVER_URL}/it4788/videos/${fileName}/stream`;
    }
    return urls;
}

function writeSeedAiArtifacts(jobId, options) {
    return writeCanonicalSeedArtifacts(
        ARTIFACT_STORAGE_DIR,
        jobId,
        {
            ...options,
            createdAt: options.createdAt || ANCHOR_ISO,
            startedAt: options.startedAt || options.createdAt || ANCHOR_ISO,
            completedAt: options.completedAt || options.createdAt || ANCHOR_ISO,
        },
        createStoredZipBuffer,
    );
}

// ---------------------------------------------------------------------------
// 3. Roster Definition (SystemBot + 1 Admin + 4 Teachers + 12 Students)
// ---------------------------------------------------------------------------

const USER_SPECS = [
    // SystemBot (fixed UUID required by PostsService & AiJobsService)
    {
        key: 'system-bot',
        fixedId: SYSTEM_BOT_USER_ID,
        phonenumber: 'SYSTEM_BOT',
        rawPassword: 'SYSTEM_BOT_NO_LOGIN',
        username: 'System Bot',
        role: UserRole.GV,
        status: UserStatus.LOCKED,
        avatar: null,
        description: 'Official SkillSocial AI 3D Pose & DTW Grading Bot',
        createdAt: atOffset({ days: 60 }),
    },
    // Admin (dedicated ADMIN role for moderation & system management)
    {
        key: 'admin',
        phonenumber: '0900000099',
        username: 'System Admin',
        role: UserRole.ADMIN,
        avatar: null,
        description: '[SYSTEM ADMIN] Platform administrator & moderation queue manager.',
        createdAt: atOffset({ days: 59 }),
    },
    // 4 Teachers (1 Course per Teacher per IT4409 Slide 27)
    {
        key: 'teacher-1',
        phonenumber: '0900000001',
        username: 'Ms. Minh Anh',
        role: UserRole.GV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=MinhAnh',
        description:
            'Contemporary & Ballet Fundamentals #contemporary_dance — Master fluid posture, Swan Lake arm waves, and balanced turns with 3D pose guidance.',
        createdAt: atOffset({ days: 50 }),
    },
    {
        key: 'teacher-2',
        phonenumber: '0900000003',
        username: 'Mr. Hoang Nam',
        role: UserRole.GV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=HoangNam',
        description:
            'Hip-Hop & Groove Foundations #hiphop_basics — Build bounce, isolations, footwork timing, and dynamic body control.',
        createdAt: atOffset({ days: 49 }),
    },
    {
        key: 'teacher-3',
        phonenumber: '0900000007',
        username: 'Ms. Thu Ha',
        role: UserRole.GV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=ThuHa',
        description:
            'Traditional & Folk Choreography #traditional_dance — Expressive Vietnamese traditional hand gestures, lotus poise, and rhythmic turns.',
        createdAt: atOffset({ days: 48 }),
    },
    {
        key: 'teacher-4',
        phonenumber: '0900000008',
        username: 'Mr. Quoc Bao',
        role: UserRole.GV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=QuocBao',
        description:
            'K-Pop & Urban Sharpness #kpop_urban — Precision angles, crisp synchronization, and stage presence. (New open course — 0 enrolled students)',
        createdAt: atOffset({ days: 47 }),
    },
    // 12 Students (HV) with diacritics, long name, and null-avatar fallbacks
    {
        key: 'student-02',
        phonenumber: '0900000002',
        username: 'Alex Nguyen',
        role: UserRole.HV,
        avatar: null, // Default initial fallback #1
        description: 'Contemporary & Hip-Hop learner practicing dual-angle 3D routines.',
        createdAt: atOffset({ days: 40 }),
    },
    {
        key: 'student-04',
        phonenumber: '0900000004',
        username: 'Nguyễn Minh Khôi',
        role: UserRole.HV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=MinhKhoi',
        description: 'Groove & traditional rhythm enthusiast.',
        createdAt: atOffset({ days: 39 }),
    },
    {
        key: 'student-05',
        phonenumber: '0900000005',
        username: 'Khoa Le',
        role: UserRole.HV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=KhoaLe',
        description: 'Applying for contemporary fundamentals after hip-hop tryout.',
        createdAt: atOffset({ days: 38 }),
    },
    {
        key: 'student-06',
        phonenumber: '0900000006',
        username: 'Trần Thảo Vy',
        role: UserRole.HV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=ThaoVy',
        description: 'Ballet turns and Vietnamese folk choreography student.',
        createdAt: atOffset({ days: 37 }),
    },
    {
        key: 'student-09',
        phonenumber: '0900000009',
        username: 'Nguyễn Thị Phương Thảo Nguyên Anh', // Very long display name boundary
        role: UserRole.HV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=NguyenAnh',
        description: 'Testing long Vietnamese full display name wrapping across feed cards.',
        createdAt: atOffset({ days: 36 }),
    },
    {
        key: 'student-10',
        phonenumber: '0900000010',
        username: 'Linh Pham',
        role: UserRole.HV,
        avatar: null, // Default initial fallback #2
        description: 'Focused on smooth arm extensions and breath pacing.',
        createdAt: atOffset({ days: 35 }),
    },
    {
        key: 'student-11',
        phonenumber: '0900000011',
        username: 'Tuan Vu',
        role: UserRole.HV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=TuanVu',
        description: 'Working on hip-hop footwork speed and knee alignment.',
        createdAt: atOffset({ days: 34 }),
    },
    {
        key: 'student-12',
        phonenumber: '0900000012',
        username: 'Hana Tran',
        role: UserRole.HV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=HanaTran',
        description: 'Folk fan choreography and lyrical contemporary fusion.',
        createdAt: atOffset({ days: 33 }),
    },
    {
        key: 'student-13',
        phonenumber: '0900000013',
        username: 'David Bui',
        role: UserRole.HV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=DavidBui',
        description: 'Evening groove sessions and wave isolations.',
        createdAt: atOffset({ days: 32 }),
    },
    {
        key: 'student-14',
        phonenumber: '0900000014',
        username: 'Mai Phuong',
        role: UserRole.HV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=MaiPhuong',
        description: 'Lotus dance and silk ribbon practice.',
        createdAt: atOffset({ days: 31 }),
    },
    {
        key: 'student-15',
        phonenumber: '0900000015',
        username: 'Minh Duc',
        role: UserRole.HV,
        avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=MinhDuc',
        description: 'New student requesting traditional choreography enrollment.',
        createdAt: atOffset({ days: 30 }),
    },
    {
        key: 'student-16',
        phonenumber: '0900000016',
        username: 'Blocked Test User',
        role: UserRole.HV,
        avatar: null, // Default initial fallback #3
        description: 'Boundary account blocked by 0900000002 and 0900000004 for block/chat tests.',
        createdAt: atOffset({ days: 29 }),
    },
];

// ---------------------------------------------------------------------------
// 4. Main Deterministic Seed Routine
// ---------------------------------------------------------------------------

async function main() {
    const mediaUrls = ensureSeedMediaFiles();

    // Remove legacy race-condition fixtures that were created outside the deterministic catalog.
    // Related AI jobs, reference artifacts, comments, and reports are removed by FK cascades.
    await prisma.post.deleteMany({
        where: {
            content: {
                in: ['Race fix teacher reference', 'Race fix student performance'],
            },
        },
    });

    // 4.1 Upsert Users (preserve existing IDs if 0900000001/0900000002 already exist; deterministic UUID on fresh DB)
    const userByPhone = {};
    for (const spec of USER_SPECS) {
        const hashedPassword = spec.rawPassword
            ? spec.rawPassword
            : deterministicScryptHash(SEED_PASSWORD_PLAIN, spec.phonenumber);

        const user = await prisma.user.upsert({
            where: { phonenumber: spec.phonenumber },
            update: {
                username: spec.username,
                password: hashedPassword,
                role: spec.role,
                avatar: spec.avatar,
                description: spec.description,
                status: spec.status ?? UserStatus.ACTIVE,
            },
            create: {
                id: spec.fixedId || deterministicUuid(`seed:user:${spec.phonenumber}`),
                phonenumber: spec.phonenumber,
                password: hashedPassword,
                username: spec.username,
                role: spec.role,
                avatar: spec.avatar,
                description: spec.description,
                status: spec.status ?? UserStatus.ACTIVE,
                createdAt: spec.createdAt,
            },
        });
        userByPhone[spec.phonenumber] = user;

        await prisma.pushSetting.upsert({
            where: { userId: user.id },
            update: { soundOn: 1, notificationOn: 1 },
            create: {
                userId: user.id,
                soundOn: 1,
                notificationOn: 1,
                createdAt: spec.createdAt,
            },
        });
    }

    const u = (phone) => userByPhone[phone];

    // 4.2 Enrollments & EnrollmentRequests
    // Notice: 0900000008 (#kpop_urban) intentionally has ZERO enrollments & ZERO pending requests.
    const enrollmentPairs = [
        // 0900000002 (Alex Nguyen) enrolled in 2 courses (#contemporary_dance & #hiphop_basics)
        ['0900000002', '0900000001', 20],
        ['0900000002', '0900000003', 19],
        // #contemporary_dance roster
        ['0900000006', '0900000001', 18],
        ['0900000009', '0900000001', 17],
        ['0900000010', '0900000001', 16],
        // #hiphop_basics roster
        ['0900000004', '0900000003', 15],
        ['0900000011', '0900000003', 14],
        ['0900000013', '0900000003', 13],
        // #traditional_dance roster
        ['0900000004', '0900000007', 12],
        ['0900000012', '0900000007', 11],
        ['0900000014', '0900000007', 10],
    ];

    for (const [studentPhone, teacherPhone, daysAgo] of enrollmentPairs) {
        const studentId = u(studentPhone).id;
        const teacherId = u(teacherPhone).id;
        await prisma.enrollment.upsert({
            where: { studentId_teacherId: { studentId, teacherId } },
            update: {},
            create: {
                id: deterministicUuid(`seed:enrollment:${studentPhone}:${teacherPhone}`),
                studentId,
                teacherId,
                createdAt: atOffset({ days: daysAgo }),
            },
        });
    }

    // Pending enrollment requests:
    // - 0900000005 (Khoa Le) has pending request in #contemporary_dance (0900000001)
    //   and rejected request in #hiphop_basics (0900000003 — deleted from enrollment_requests + recorded in notifications)
    const pendingRequestPairs = [
        ['0900000005', '0900000001', 5],
        ['0900000011', '0900000001', 4],
        ['0900000012', '0900000003', 3],
        ['0900000006', '0900000007', 2],
        ['0900000015', '0900000007', 1],
    ];

    for (const [studentPhone, teacherPhone, daysAgo] of pendingRequestPairs) {
        const studentId = u(studentPhone).id;
        const teacherId = u(teacherPhone).id;
        await prisma.enrollmentRequest.upsert({
            where: { studentId_teacherId: { studentId, teacherId } },
            update: {},
            create: {
                id: deterministicUuid(`seed:enroll-req:${studentPhone}:${teacherPhone}`),
                studentId,
                teacherId,
                createdAt: atOffset({ days: daysAgo }),
            },
        });
    }

    // Ensure 0900000005 has NO active enrollment or pending request in #hiphop_basics (rejected state)
    await prisma.enrollmentRequest.deleteMany({
        where: { studentId: u('0900000005').id, teacherId: u('0900000003').id },
    });
    await prisma.enrollment.deleteMany({
        where: { studentId: u('0900000005').id, teacherId: u('0900000003').id },
    });

    // Ensure 0900000008 (#kpop_urban) strictly has 0 enrolled students & 0 pending requests
    await prisma.enrollment.deleteMany({ where: { teacherId: u('0900000008').id } });
    await prisma.enrollmentRequest.deleteMany({ where: { teacherId: u('0900000008').id } });

    // 4.3 Teacher Reference Lessons (14 Posts)
    const exact200Content = buildExactCharText(
        '#contemporary_dance #boundary_200 Exact 200-char lesson description (no See more button):',
        200,
    );
    const exact201Content = buildExactCharText(
        '#contemporary_dance #boundary_201 Exact 201-char lesson description (triggers See more):',
        201,
    );
    const exact500WordLesson = buildExactWordText(
        '#hiphop_basics #boundary_500w Exact 500-word teacher reference lesson covering groove bounce timing',
        500,
    );

    const teacherLessons = [
        {
            slug: 'lesson-swan-lake-vi',
            teacherPhone: '0900000001',
            hashtags: ['#contemporary_dance', '#swan_lake'],
            content:
                '#contemporary_dance #swan_lake Bài múa Hồ Thiên Nga cơ bản — Swan Lake Arm Wave & Upper-Body Grace. Focus on fluid shoulder lines, gentle wrist extensions, and balanced head spotting from both angles.',
            leftVideo: mediaUrls['left-a'],
            rightVideo: mediaUrls['right-a'],
            offsetHours: 1,
            likePhones: [
                '0900000002',
                '0900000004',
                '0900000006',
                '0900000009',
                '0900000010',
                '0900000012',
                '0900000003',
                '0900000007',
            ],
        },
        {
            slug: 'lesson-exact-200',
            teacherPhone: '0900000001',
            hashtags: ['#contemporary_dance', '#boundary_200'],
            content: exact200Content,
            leftVideo: mediaUrls['left-a'],
            rightVideo: mediaUrls['right-a'],
            offsetHours: 3,
            likePhones: ['0900000002', '0900000006', '0900000010'],
        },
        {
            slug: 'lesson-exact-201',
            teacherPhone: '0900000001',
            hashtags: ['#contemporary_dance', '#boundary_201'],
            content: exact201Content,
            leftVideo: mediaUrls['left-b'],
            rightVideo: mediaUrls['right-b'],
            offsetHours: 5,
            likePhones: ['0900000002', '0900000009'],
        },
        {
            slug: 'lesson-exact-500w',
            teacherPhone: '0900000003',
            hashtags: ['#hiphop_basics', '#boundary_500w'],
            content: exact500WordLesson,
            leftVideo: mediaUrls['left-a'],
            rightVideo: mediaUrls['right-b'],
            offsetHours: 7,
            likePhones: ['0900000002', '0900000004', '0900000011', '0900000013'],
        },
        {
            slug: 'lesson-contemporary-turns',
            teacherPhone: '0900000001',
            hashtags: ['#contemporary_dance', '#pirouette'],
            content:
                '#contemporary_dance #pirouette Spiral Turns & Core Spotting — keep hips level, ankles tall, and crisp head spotting on every rotation.',
            leftVideo: mediaUrls['left-a'],
            rightVideo: null,
            offsetHours: 12,
            likePhones: ['0900000002', '0900000006'],
        },
        {
            slug: 'lesson-contemporary-floor',
            teacherPhone: '0900000001',
            hashtags: ['#contemporary_dance', '#floorwork'],
            content:
                '#contemporary_dance #floorwork Controlled Floor Roll & Recovery — soft knee entry, grounded pelvis, and effortless spiral rise.',
            leftVideo: null,
            rightVideo: mediaUrls['right-a'],
            offsetHours: 18,
            likePhones: ['0900000010'],
        },
        {
            slug: 'lesson-hiphop-bounce',
            teacherPhone: '0900000003',
            hashtags: ['#hiphop_basics', '#groove'],
            content:
                '#hiphop_basics #groove Foundation Bounce & Chest Isolation — lock your knees into the downbeat and isolate ribcage hits cleanly.',
            leftVideo: mediaUrls['left-b'],
            rightVideo: mediaUrls['right-b'],
            offsetHours: 24,
            likePhones: ['0900000002', '0900000004', '0900000011'],
        },
        {
            slug: 'lesson-hiphop-footwork',
            teacherPhone: '0900000003',
            hashtags: ['#hiphop_basics', '#footwork'],
            content:
                '#hiphop_basics #footwork Monastery & Heel-Toe Footwork Combo — crisp weight transfers with relaxed upper-body groove.',
            leftVideo: mediaUrls['left-a'],
            rightVideo: null,
            offsetHours: 30,
            likePhones: ['0900000004', '0900000013'],
        },
        {
            slug: 'lesson-hiphop-wave',
            teacherPhone: '0900000003',
            hashtags: ['#hiphop_basics', '#arm_wave'],
            content:
                '#hiphop_basics #arm_wave Arm Wave & Tutting Geometry — keep elbows crisp at 90 degrees and articulate finger-to-shoulder flow.',
            leftVideo: mediaUrls['left-a'],
            rightVideo: mediaUrls['right-a'],
            offsetHours: 36,
            likePhones: ['0900000002', '0900000011'],
        },
        {
            slug: 'lesson-folk-lotus',
            teacherPhone: '0900000007',
            hashtags: ['#traditional_dance', '#mua_sen'],
            content:
                '#traditional_dance #mua_sen Bài múa Hoa Sen truyền thống — Vietnamese Lotus Folk Dance Posture & Graceful Sleeve Flow.',
            leftVideo: mediaUrls['left-b'],
            rightVideo: mediaUrls['right-a'],
            offsetHours: 42,
            likePhones: ['0900000004', '0900000012', '0900000014'],
        },
        {
            slug: 'lesson-folk-fan',
            teacherPhone: '0900000007',
            hashtags: ['#traditional_dance', '#mua_quat'],
            content:
                '#traditional_dance #mua_quat Múa Quạt cổ truyền — Traditional Fan Flick, Wrist Elevation & Gentle Side-Step Timing.',
            leftVideo: mediaUrls['left-a'],
            rightVideo: null,
            offsetHours: 48,
            likePhones: ['0900000012', '0900000014'],
        },
        {
            slug: 'lesson-folk-ribbon',
            teacherPhone: '0900000007',
            hashtags: ['#traditional_dance', '#mua_lua'],
            content:
                '#traditional_dance #mua_lua Múa Lụa mềm mại — Silk Ribbon Figure-Eight Arcs and Shoulder Balance.',
            leftVideo: null,
            rightVideo: mediaUrls['right-b'],
            offsetHours: 54,
            likePhones: ['0900000014'],
        },
        {
            slug: 'lesson-kpop-sharp',
            teacherPhone: '0900000008',
            hashtags: ['#kpop_urban', '#sharpness'],
            content:
                '#kpop_urban #sharpness K-Pop Chorus Synchronization & Crisp Arm Stops — hit every dynamic accent with clean silhouette angles.',
            leftVideo: mediaUrls['left-b'],
            rightVideo: mediaUrls['right-b'],
            offsetHours: 60,
            likePhones: ['0900000002', '0900000009'],
        },
        {
            slug: 'lesson-kpop-stage',
            teacherPhone: '0900000008',
            hashtags: ['#kpop_urban', '#urban_combo'],
            content:
                '#kpop_urban #urban_combo Urban Pre-Chorus Texture & Isolation Drill — sharp head snaps and level-change control.',
            leftVideo: mediaUrls['left-a'],
            rightVideo: null,
            offsetHours: 66,
            likePhones: ['0900000013'],
        },
    ];

    const postBySlug = {};
    for (const lesson of teacherLessons) {
        const postId = deterministicUuid(`seed:post:${lesson.slug}`);
        const teacher = u(lesson.teacherPhone);
        const media = [lesson.leftVideo, lesson.rightVideo].filter(Boolean);
        const likeIds = lesson.likePhones.map((p) => u(p).id);
        const createdAt = atOffset({ hours: lesson.offsetHours });

        const post = await prisma.post.upsert({
            where: { id: postId },
            update: {
                ownerId: teacher.id,
                content: lesson.content,
                media,
                hashtags: lesson.hashtags,
                likeIds,
                courseId: teacher.id,
                exerciseId: null,
                leftVideo: lesson.leftVideo,
                rightVideo: lesson.rightVideo,
                createdAt,
            },
            create: {
                id: postId,
                ownerId: teacher.id,
                content: lesson.content,
                media,
                hashtags: lesson.hashtags,
                likeIds,
                courseId: teacher.id,
                exerciseId: null,
                leftVideo: lesson.leftVideo,
                rightVideo: lesson.rightVideo,
                createdAt,
            },
        });
        postBySlug[lesson.slug] = post;

        // Deterministic completed Reference AiJob + ReferenceArtifact
        const jobId = deterministicUuid(`seed:aijob:${lesson.slug}`);
        const summaryComment = 'Reference 3D pose extracted and normalized successfully.';
        const refCompletedAt = new Date(createdAt.getTime() + 12_000);
        const refSourceView =
            lesson.leftVideo && lesson.rightVideo ? 'fused' : lesson.rightVideo ? 'right' : 'left';
        const paths = writeSeedAiArtifacts(jobId, {
            jobType: 'reference',
            title: lesson.slug,
            score: null,
            summaryComment,
            mistakes: [],
            timeline: [],
            sourceView: refSourceView,
            createdAt: createdAt.toISOString(),
            startedAt: createdAt.toISOString(),
            completedAt: refCompletedAt.toISOString(),
            metadata: {
                postId: post.id,
                courseId: teacher.id,
                exerciseTitle: lesson.slug,
                authorName: teacher.name,
            },
        });

        await prisma.aiJob.upsert({
            where: { id: jobId },
            update: {
                postId: post.id,
                status: 'completed',
                stage: 'completed',
                progress: 100,
                ...paths,
            },
            create: {
                id: jobId,
                postId: post.id,
                referencePostId: null,
                externalJobId: `seed_ref_${lesson.slug}`,
                idempotencyKey: `seed:idemp:${lesson.slug}`,
                jobType: 'reference',
                status: 'completed',
                stage: 'completed',
                progress: 100,
                requestPayload: { jobType: 'reference', subjectId: post.id },
                resultPayload: { score: null, summaryComment, mistakes: [], timeline: [] },
                ...paths,
                createdAt,
                startedAt: createdAt,
                completedAt: new Date(createdAt.getTime() + 12_000),
            },
        });

        await prisma.referenceArtifact.upsert({
            where: { postId: post.id },
            update: {
                aiJobId: jobId,
                sourceJobId: `seed_ref_${lesson.slug}`,
                ...paths,
            },
            create: {
                id: deterministicUuid(`seed:refartifact:${lesson.slug}`),
                postId: post.id,
                aiJobId: jobId,
                sourceJobId: `seed_ref_${lesson.slug}`,
                ...paths,
                createdAt,
            },
        });
    }

    // 4.4 Student Practice Submissions (16 Posts -> Total = 30 Posts >= 2.5 * page_size(10))
    const studentSubmissions = [
        {
            slug: 'sub-alex-95',
            studentPhone: '0900000002',
            refSlug: 'lesson-swan-lake-vi',
            content:
                '#contemporary_dance #swan_lake Practice attempt for Bài múa Hồ Thiên Nga — focused on soft shoulders and smooth arm wave transitions :)',
            leftVideo: mediaUrls['left-a'],
            rightVideo: mediaUrls['right-a'],
            offsetHours: 2,
            score: 95.4,
            summaryComment:
                'Score: 95.4/100. Excellent alignment and graceful arm-wave timing across both angles.',
            mistakes: [
                {
                    code: 'MINOR_WRIST_LAG',
                    joint: 'left_wrist',
                    startMs: 4200,
                    endMs: 5100,
                    severity: 'low',
                    deviation: 7.4,
                    unit: 'deg',
                    message: 'Slight wrist extension delay at 4.2s–5.1s (7.4° off reference).',
                },
            ],
            likePhones: ['0900000001', '0900000004', '0900000006', '0900000009', '0900000010'],
        },
        {
            slug: 'sub-khoi-84',
            studentPhone: '0900000004',
            refSlug: 'lesson-hiphop-bounce',
            content:
                '#hiphop_basics #groove Dual-angle practice for Foundation Bounce & Chest Isolation :D',
            leftVideo: mediaUrls['left-b'],
            rightVideo: mediaUrls['right-b'],
            offsetHours: 4,
            score: 84.0,
            summaryComment:
                'Score: 84.0/100. Solid groove bounce; tighten right elbow elevation during ribcage isolations.',
            mistakes: [
                {
                    code: 'ELBOW_ANGLE_DRIFT',
                    joint: 'right_elbow',
                    startMs: 3100,
                    endMs: 4600,
                    severity: 'medium',
                    deviation: 18.5,
                    unit: 'deg',
                    message: 'Right elbow dropped slightly below chest line at 3.1s–4.6s (18.5°).',
                },
            ],
            likePhones: ['0900000003', '0900000002', '0900000011'],
        },
        {
            slug: 'sub-vy-68',
            studentPhone: '0900000006',
            refSlug: 'lesson-contemporary-turns',
            content:
                '#contemporary_dance #pirouette Working on spiral turn spotting and hip stability!',
            leftVideo: mediaUrls['left-a'],
            rightVideo: null,
            offsetHours: 6,
            score: 68.5,
            summaryComment:
                'Score: 68.5/100. Good turn entry, but hips tilted mid-rotation and landing knee softened early.',
            mistakes: [
                {
                    code: 'HIP_TILT',
                    joint: 'right_hip',
                    startMs: 2200,
                    endMs: 3800,
                    severity: 'medium',
                    deviation: 24.3,
                    unit: 'deg',
                    message: 'Right hip tilted during pivot at 2.2s–3.8s (24.3° deviation).',
                },
                {
                    code: 'KNEE_EXTENSION',
                    joint: 'left_knee',
                    startMs: 3900,
                    endMs: 5000,
                    severity: 'high',
                    deviation: 29.1,
                    unit: 'deg',
                    message: 'Supporting left knee bent too early on exit at 3.9s–5.0s.',
                },
            ],
            likePhones: ['0900000001', '0900000002'],
        },
        {
            slug: 'sub-tuan-41',
            studentPhone: '0900000011',
            refSlug: 'lesson-hiphop-footwork',
            content:
                '#hiphop_basics #footwork First raw try at the fast Monastery footwork combo — need feedback!',
            leftVideo: null,
            rightVideo: mediaUrls['right-a'],
            offsetHours: 8,
            score: 41.5,
            summaryComment:
                'Score: 41.5/100. Major timing lag and knee alignment deviations across the fast footwork section.',
            mistakes: [
                {
                    code: 'MAJOR_KNEE_COLLAPSE',
                    joint: 'right_knee',
                    startMs: 1400,
                    endMs: 4100,
                    severity: 'high',
                    deviation: 42.6,
                    unit: 'deg',
                    message: 'Right knee tracked inward significantly at 1.4s–4.1s (42.6°).',
                },
                {
                    code: 'TORSO_LEAN',
                    joint: 'spine',
                    startMs: 4200,
                    endMs: 6800,
                    severity: 'high',
                    deviation: 36.8,
                    unit: 'deg',
                    message: 'Forward spine lean reduced footwork clarity at 4.2s–6.8s.',
                },
            ],
            likePhones: ['0900000003'],
        },
        {
            slug: 'sub-alex-hiphop-92',
            studentPhone: '0900000002',
            refSlug: 'lesson-hiphop-wave',
            content: '#hiphop_basics #arm_wave Arm Wave & Tutting Geometry second attempt <3',
            leftVideo: mediaUrls['left-a'],
            rightVideo: mediaUrls['right-b'],
            offsetHours: 10,
            score: 92.0,
            summaryComment: 'Score: 92.0/100. Sharp 90-degree tutting angles and smooth shoulder pass.',
            mistakes: [],
            likePhones: ['0900000003', '0900000004'],
        },
        {
            slug: 'sub-longname-88',
            studentPhone: '0900000009',
            refSlug: 'lesson-swan-lake-vi',
            content:
                '#contemporary_dance #swan_lake Practice submission for Swan Lake Arm Wave — testing graceful tempo.',
            leftVideo: mediaUrls['left-b'],
            rightVideo: mediaUrls['right-a'],
            offsetHours: 14,
            score: 88.5,
            summaryComment: 'Score: 88.5/100. Smooth upper-body flow with slight shoulder lift at 5.0s.',
            mistakes: [
                {
                    code: 'SHOULDER_ELEVATION',
                    joint: 'left_shoulder',
                    startMs: 4800,
                    endMs: 5600,
                    severity: 'low',
                    deviation: 11.2,
                    unit: 'deg',
                    message: 'Relax left shoulder slightly during high arc at 4.8s–5.6s.',
                },
            ],
            likePhones: ['0900000001', '0900000010'],
        },
        {
            slug: 'sub-linh-86',
            studentPhone: '0900000010',
            refSlug: 'lesson-contemporary-floor',
            content: '#contemporary_dance #floorwork Controlled Floor Roll & Recovery practice.',
            leftVideo: mediaUrls['left-a'],
            rightVideo: null,
            offsetHours: 16,
            score: 86.2,
            summaryComment: 'Score: 86.2/100. Clean spiral entry and balanced recovery stance.',
            mistakes: [],
            likePhones: ['0900000001'],
        },
        {
            slug: 'sub-hana-79',
            studentPhone: '0900000012',
            refSlug: 'lesson-folk-lotus',
            content: '#traditional_dance #mua_sen Bài múa Hoa Sen practice — checking wrist curvature.',
            leftVideo: mediaUrls['left-b'],
            rightVideo: mediaUrls['right-b'],
            offsetHours: 20,
            score: 79.8,
            summaryComment: 'Score: 79.8/100. Expressive posture; keep both wrists symmetrical on lotus open.',
            mistakes: [
                {
                    code: 'WRIST_ASYMMETRY',
                    joint: 'right_wrist',
                    startMs: 2500,
                    endMs: 3900,
                    severity: 'medium',
                    deviation: 17.0,
                    unit: 'deg',
                    message: 'Match right wrist tilt to left wrist during open-petal pose.',
                },
            ],
            likePhones: ['0900000007', '0900000014'],
        },
        {
            slug: 'sub-david-76',
            studentPhone: '0900000013',
            refSlug: 'lesson-hiphop-bounce',
            content: '#hiphop_basics #groove Evening bounce timing drill — working on consistency.',
            leftVideo: mediaUrls['left-a'],
            rightVideo: null,
            offsetHours: 22,
            score: 76.4,
            summaryComment: 'Score: 76.4/100. Steady pulse; deepen knee bend on counts 2 and 4.',
            mistakes: [],
            likePhones: ['0900000003'],
        },
        {
            slug: 'sub-mai-91',
            studentPhone: '0900000014',
            refSlug: 'lesson-folk-fan',
            content: '#traditional_dance #mua_quat Traditional Fan Flick practice clip ^_^',
            leftVideo: mediaUrls['left-a'],
            rightVideo: mediaUrls['right-a'],
            offsetHours: 26,
            score: 91.1,
            summaryComment: 'Score: 91.1/100. Crisp fan snaps and poised neck alignment.',
            mistakes: [],
            likePhones: ['0900000007', '0900000012'],
        },
        {
            slug: 'sub-khoi-folk-82',
            studentPhone: '0900000004',
            refSlug: 'lesson-folk-ribbon',
            content: '#traditional_dance #mua_lua Silk ribbon figure-eight flow attempt.',
            leftVideo: null,
            rightVideo: mediaUrls['right-b'],
            offsetHours: 28,
            score: 82.7,
            summaryComment: 'Score: 82.7/100. Good momentum; widen upper-arm sweep on transitions.',
            mistakes: [],
            likePhones: ['0900000007'],
        },
        {
            slug: 'sub-vy-200-73',
            studentPhone: '0900000006',
            refSlug: 'lesson-exact-200',
            content: '#contemporary_dance #boundary_200 Practicing shoulder relaxation & ankle alignment.',
            leftVideo: mediaUrls['left-a'],
            rightVideo: null,
            offsetHours: 32,
            score: 73.0,
            summaryComment: 'Score: 73.0/100. Solid alignment; watch head tilt during side extension.',
            mistakes: [],
            likePhones: ['0900000001'],
        },
        {
            slug: 'sub-linh-201-64',
            studentPhone: '0900000010',
            refSlug: 'lesson-exact-201',
            content: '#contemporary_dance #boundary_201 Slow tempo balance check.',
            leftVideo: mediaUrls['left-b'],
            rightVideo: null,
            offsetHours: 34,
            score: 64.2,
            summaryComment: 'Score: 64.2/100. Balance drifted slightly at 3.5s; engage core earlier.',
            mistakes: [],
            likePhones: ['0900000001'],
        },
        {
            slug: 'sub-david-500w-71',
            studentPhone: '0900000013',
            refSlug: 'lesson-exact-500w',
            content: '#hiphop_basics #boundary_500w Trying the full groove bounce sequence.',
            leftVideo: mediaUrls['left-a'],
            rightVideo: mediaUrls['right-b'],
            offsetHours: 38,
            score: 71.5,
            summaryComment: 'Score: 71.5/100. Good rhythm; keep chin level on chest pops.',
            mistakes: [],
            likePhones: ['0900000003'],
        },
        {
            slug: 'sub-blocked-user-58',
            studentPhone: '0900000016',
            refSlug: 'lesson-hiphop-bounce',
            content:
                '#hiphop_basics #groove Practice upload from blocked boundary user (hidden from 0900000002 & 0900000004).',
            leftVideo: mediaUrls['left-a'],
            rightVideo: null,
            offsetHours: 40,
            score: 58.9,
            summaryComment: 'Score: 58.9/100. Timing inconsistent across the second half of the clip.',
            mistakes: [],
            likePhones: [],
        },
        {
            slug: 'sub-blocked-user-53',
            studentPhone: '0900000016',
            refSlug: 'lesson-swan-lake-vi',
            content:
                '#contemporary_dance #swan_lake Unrelated off-beat practice clip (reported for moderation review).',
            leftVideo: mediaUrls['left-b'],
            rightVideo: null,
            offsetHours: 44,
            score: 53.0,
            summaryComment: 'Score: 53.0/100. Low movement correlation with Swan Lake reference pose.',
            mistakes: [
                {
                    code: 'LOW_POSE_MATCH',
                    joint: 'left_shoulder',
                    startMs: 1000,
                    endMs: 6000,
                    severity: 'high',
                    deviation: 38.2,
                    unit: 'deg',
                    message: 'Arm trajectory diverged significantly from reference routine.',
                },
            ],
            likePhones: [],
        },
    ];

    const commentsByPostId = new Map();
    const recordCommentId = (postId, commentId) => {
        if (!commentsByPostId.has(postId)) commentsByPostId.set(postId, []);
        commentsByPostId.get(postId).push(commentId);
    };

    for (const sub of studentSubmissions) {
        const postId = deterministicUuid(`seed:post:${sub.slug}`);
        const student = u(sub.studentPhone);
        const refPost = postBySlug[sub.refSlug];
        const isSingleView = Boolean(sub.leftVideo) !== Boolean(sub.rightVideo);
        const resolvedLeft = isSingleView && sub.leftVideo ? mediaUrls.practice : sub.leftVideo;
        const resolvedRight = isSingleView && sub.rightVideo ? mediaUrls.practice : sub.rightVideo;
        const media = [resolvedLeft, resolvedRight].filter(Boolean);
        const likeIds = sub.likePhones.map((p) => u(p).id);
        const createdAt = atOffset({ hours: sub.offsetHours });
        const refTags = Array.isArray(refPost.hashtags) ? refPost.hashtags : [];

        const post = await prisma.post.upsert({
            where: { id: postId },
            update: {
                ownerId: student.id,
                content: sub.content,
                media,
                hashtags: refTags,
                likeIds,
                courseId: refPost.ownerId,
                exerciseId: refPost.id,
                leftVideo: resolvedLeft,
                rightVideo: resolvedRight,
                createdAt,
            },
            create: {
                id: postId,
                ownerId: student.id,
                content: sub.content,
                media,
                hashtags: refTags,
                likeIds,
                courseId: refPost.ownerId,
                exerciseId: refPost.id,
                leftVideo: resolvedLeft,
                rightVideo: resolvedRight,
                createdAt,
            },
        });
        postBySlug[sub.slug] = post;

        const timeline = [
            { timeMs: 1000, score: Math.min(100, Number((sub.score + 2.5).toFixed(1))), worstJoint: null },
            { timeMs: 3000, score: sub.score, worstJoint: sub.mistakes[0]?.joint || null },
            { timeMs: 5000, score: Math.max(20, Number((sub.score - 2.0).toFixed(1))), worstJoint: sub.mistakes[0]?.joint || null },
        ];

        const jobId = deterministicUuid(`seed:aijob:${sub.slug}`);
        const subCompletedAt = new Date(createdAt.getTime() + 18_000);
        const subSourceView =
            resolvedLeft && resolvedRight ? 'fused' : resolvedRight ? 'right' : 'left';
        const paths = writeSeedAiArtifacts(jobId, {
            jobType: 'grading',
            title: sub.slug,
            score: sub.score,
            summaryComment: sub.summaryComment,
            mistakes: sub.mistakes,
            timeline,
            sourceView: subSourceView,
            createdAt: createdAt.toISOString(),
            startedAt: createdAt.toISOString(),
            completedAt: subCompletedAt.toISOString(),
            metadata: {
                postId: post.id,
                courseId: refPost.ownerId,
                exerciseId: refPost.id,
                exerciseTitle: sub.slug,
                authorName: student.name,
            },
        });

        await prisma.aiJob.upsert({
            where: { id: jobId },
            update: {
                postId: post.id,
                referencePostId: refPost.id,
                status: 'completed',
                stage: 'completed',
                progress: 100,
                resultPayload: {
                    score: sub.score,
                    summaryComment: sub.summaryComment,
                    mistakes: sub.mistakes,
                    timeline,
                },
                ...paths,
            },
            create: {
                id: jobId,
                postId: post.id,
                referencePostId: refPost.id,
                externalJobId: `seed_grade_${sub.slug}`,
                idempotencyKey: `seed:idemp:${sub.slug}`,
                jobType: 'grading',
                status: 'completed',
                stage: 'completed',
                progress: 100,
                requestPayload: {
                    jobType: 'grading',
                    subjectId: post.id,
                    referencePostId: refPost.id,
                },
                resultPayload: {
                    score: sub.score,
                    summaryComment: sub.summaryComment,
                    mistakes: sub.mistakes,
                    timeline,
                },
                ...paths,
                createdAt,
                startedAt: createdAt,
                completedAt: new Date(createdAt.getTime() + 18_000),
            },
        });

        // Deterministic SystemBot grading comment
        const botCommentId = deterministicUuid(`seed:comment:${sub.slug}:system-bot:1`);
        const detailMistakes = JSON.stringify({
            schemaVersion: '1.0',
            jobId,
            summaryComment: sub.summaryComment,
            mistakes: sub.mistakes,
            timeline,
            artifacts: {
                pose3dUrl: `/it4788/ai-artifacts/jobs/${jobId}/pose3d.json`,
                reportHtmlUrl: `/it4788/ai-artifacts/jobs/${jobId}/report.html`,
                reportZipUrl: `/it4788/ai-artifacts/jobs/${jobId}/report.zip`,
            },
        });

        await prisma.comment.upsert({
            where: { id: botCommentId },
            update: {
                content: sub.summaryComment,
                score: sub.score.toFixed(1),
                detailMistakes,
                createdAt: new Date(createdAt.getTime() + 20_000),
            },
            create: {
                id: botCommentId,
                postId: post.id,
                authorId: SYSTEM_BOT_USER_ID,
                content: sub.summaryComment,
                score: sub.score.toFixed(1),
                detailMistakes,
                createdAt: new Date(createdAt.getTime() + 20_000),
            },
        });
        recordCommentId(post.id, botCommentId);
    }

    // 4.5 Rich Comments (18 comments on lesson-swan-lake-vi + 1 exact 500-word comment + emoticons)
    const swanLakePost = postBySlug['lesson-swan-lake-vi'];
    const exact500WordComment = buildExactWordText(
        'Detailed 500-word peer review on Swan Lake arm wave posture and breathing',
        500,
    );

    const swanLakeComments = [
        ['0900000002', 'Love how smooth the arm wave looks from the side camera :)'],
        ['0900000006', 'Thank you Ms. Minh Anh! The wrist cue helped my transitions so much <3'],
        ['0900000009', 'Practiced this 3 times tonight — spotting feels way steadier :D'],
        ['0900000010', 'Should we inhale on count 1 or count 2 before lifting the elbows?'],
        ['0900000001', 'Great question Linh! Inhale gently on count 1 and float the arms on 2 ^_^'],
        ['0900000004', 'Even coming from Hip-Hop, this shoulder control drill is super useful!'],
        ['0900000012', 'The dual-angle view makes checking elbow height effortless :)'],
        ['0900000014', 'Beautiful musicality on Bài múa Hồ Thiên Nga <3'],
        ['0900000002', 'Just uploaded my practice submission — scored 95.4/100! :D'],
        ['0900000001', 'Amazing score Alex! Keep softening the left wrist on the final phrase :)'],
        ['0900000006', 'Playing the dual player at 0.5x speed helped me catch my shoulder tension.'],
        ['0900000009', 'Recording from both front and side angles tonight!'],
        ['0900000010', 'My shoulders finally stopped creeping up toward my ears ^_^'],
        ['0900000003', 'Clean upper-body line Ms. Minh Anh! Great reference clip for all students.'],
        ['0900000007', 'Lovely arm articulation — complements our lotus wrist drills nicely <3'],
        ['0900000011', 'Trying this as a warm-up before footwork drills :)'],
        ['0900000013', 'Super clear framing and lighting on both camera views :D'],
        // #18: Exact 500-word comment boundary
        ['0900000002', exact500WordComment],
    ];

    for (let i = 0; i < swanLakeComments.length; i += 1) {
        const [authorPhone, content] = swanLakeComments[i];
        const commentId = deterministicUuid(`seed:comment:lesson-swan-lake-vi:${authorPhone}:${i + 1}`);
        await prisma.comment.upsert({
            where: { id: commentId },
            update: { content },
            create: {
                id: commentId,
                postId: swanLakePost.id,
                authorId: u(authorPhone).id,
                content,
                createdAt: atOffset({ minutes: 55 - i * 2 }),
            },
        });
        recordCommentId(swanLakePost.id, commentId);
    }

    // Extra peer/teacher comments on student submissions
    const extraComments = [
        ['sub-alex-95', '0900000001', 'Wonderful control Alex! Ready for next week’s pirouette combo <3'],
        ['sub-khoi-84', '0900000003', 'Strong bounce Khôi! Keep that right elbow slightly higher on the hit :)'],
        ['sub-tuan-41', '0900000003', 'Slow it down to 0.5x first Tuan, then rebuild tempo — you got this! :D'],
    ];
    for (let i = 0; i < extraComments.length; i += 1) {
        const [slug, authorPhone, content] = extraComments[i];
        const post = postBySlug[slug];
        const commentId = deterministicUuid(`seed:comment:${slug}:${authorPhone}:extra:${i + 1}`);
        await prisma.comment.upsert({
            where: { id: commentId },
            update: { content },
            create: {
                id: commentId,
                postId: post.id,
                authorId: u(authorPhone).id,
                content,
                createdAt: atOffset({ minutes: 20 - i * 3 }),
            },
        });
        recordCommentId(post.id, commentId);
    }

    // Sync Post.commentIds deterministically
    for (const [postId, commentIds] of commentsByPostId.entries()) {
        await prisma.post.update({
            where: { id: postId },
            data: { commentIds },
        });
    }

    // 4.6 Blocks (0900000016 blocked by 0900000002 and 0900000004)
    const blockPairs = [
        ['0900000002', '0900000016'],
        ['0900000004', '0900000016'],
    ];
    for (const [blockerPhone, blockedPhone] of blockPairs) {
        const blockerId = u(blockerPhone).id;
        const blockedId = u(blockedPhone).id;
        await prisma.block.upsert({
            where: { blockerId_blockedId: { blockerId, blockedId } },
            update: {},
            create: { blockerId, blockedId },
        });
    }

    // 4.7 1-on-1 Conversations & Messages (1 blocked thread + 2 active unblocked threads)
    const conversationSpecs = [
        {
            key: 'conv-blocked-02-16',
            phoneA: '0900000002',
            phoneB: '0900000016',
            createdAt: atOffset({ days: 4 }),
            messages: [
                { from: '0900000016', content: 'Hey, check out my random link!', isRead: true, offsetMins: 500 },
                { from: '0900000002', content: 'Please stop spamming class practice threads.', isRead: true, offsetMins: 490 },
                { from: '0900000016', content: 'Come on, just open it.', isRead: true, offsetMins: 485 },
                { from: '0900000002', content: 'I am blocking this account now.', isRead: true, offsetMins: 480 },
            ],
        },
        {
            key: 'conv-active-01-02',
            phoneA: '0900000001',
            phoneB: '0900000002',
            createdAt: atOffset({ days: 3 }),
            messages: [
                { from: '0900000002', content: 'Hi Ms. Minh Anh! Ready for the Swan Lake critique :)', isRead: true, offsetMins: 180 },
                { from: '0900000001', content: 'Hi Alex! Your 95.4/100 run looked super fluid <3', isRead: true, offsetMins: 170 },
                { from: '0900000002', content: 'Thank you! Should I record both angles again for the pirouette lesson?', isRead: true, offsetMins: 150 },
                { from: '0900000001', content: 'Yes, Left + Right views give the cleanest 3D spine alignment feedback :D', isRead: false, offsetMins: 45 },
                { from: '0900000001', content: 'Let me know once you upload it ^_^', isRead: false, offsetMins: 40 },
            ],
        },
        {
            key: 'conv-active-03-04',
            phoneA: '0900000003',
            phoneB: '0900000004',
            createdAt: atOffset({ days: 2 }),
            messages: [
                { from: '0900000004', content: 'Mr. Hoang Nam, thanks for approving my Hip-Hop enrollment! :D', isRead: true, offsetMins: 240 },
                { from: '0900000003', content: 'Welcome Khôi! Start with the Foundation Bounce reference clip.', isRead: true, offsetMins: 220 },
                { from: '0900000004', content: 'Uploaded my dual-angle run and scored 84.0/100 :)', isRead: true, offsetMins: 120 },
                { from: '0900000003', content: 'Solid groove! Lift the right elbow slightly on beat 3.', isRead: false, offsetMins: 30 },
            ],
        },
    ];

    for (const convSpec of conversationSpecs) {
        const id1 = u(convSpec.phoneA).id;
        const id2 = u(convSpec.phoneB).id;
        const [partnerAId, partnerBId] = id1 < id2 ? [id1, id2] : [id2, id1];

        const conversation = await prisma.conversation.upsert({
            where: { partnerAId_partnerBId: { partnerAId, partnerBId } },
            update: { isDeleted: false },
            create: {
                id: deterministicUuid(`seed:conv:${convSpec.key}`),
                partnerAId,
                partnerBId,
                isDeleted: false,
                createdAt: convSpec.createdAt,
            },
        });

        for (let i = 0; i < convSpec.messages.length; i += 1) {
            const msg = convSpec.messages[i];
            const senderId = u(msg.from).id;
            const receiverId = senderId === id1 ? id2 : id1;
            const messageId = deterministicUuid(`seed:msg:${convSpec.key}:${i + 1}`);
            await prisma.message.upsert({
                where: { id: messageId },
                update: {
                    content: msg.content,
                    isRead: msg.isRead,
                    isDeleted: false,
                },
                create: {
                    id: messageId,
                    conversationId: conversation.id,
                    senderId,
                    receiverId,
                    content: msg.content,
                    isRead: msg.isRead,
                    isDeleted: false,
                    createdAt: atOffset({ minutes: msg.offsetMins }),
                },
            });
        }
    }

    // 4.8 Notifications (Read & Unread English notifications for 0900000001, 0900000002, 0900000005, 0900000099)
    const notificationSpecs = [
        {
            key: 'notif-01-req',
            userPhone: '0900000001',
            actorPhone: '0900000005',
            type: 'course_request',
            objectId: u('0900000005').id,
            title: 'Khoa Le requested to join your course #contemporary_dance',
            isRead: false,
            offsetMins: 15,
        },
        {
            key: 'notif-01-comment',
            userPhone: '0900000001',
            actorPhone: '0900000002',
            type: 'comment',
            objectId: swanLakePost.id,
            title: 'Alex Nguyen commented on your Swan Lake reference lesson',
            isRead: false,
            offsetMins: 35,
        },
        {
            key: 'notif-01-like',
            userPhone: '0900000001',
            actorPhone: '0900000006',
            type: 'like',
            objectId: swanLakePost.id,
            title: 'Trần Thảo Vy liked your post',
            isRead: true,
            offsetMins: 120,
        },
        {
            key: 'notif-02-grade',
            userPhone: '0900000002',
            actorPhone: 'SYSTEM_BOT',
            type: 'comment',
            objectId: postBySlug['sub-alex-95'].id,
            title: 'AI grading completed for your practice submission (Score: 95.4/100)',
            isRead: false,
            offsetMins: 10,
        },
        {
            key: 'notif-02-msg',
            userPhone: '0900000002',
            actorPhone: '0900000001',
            type: 'message',
            objectId: u('0900000001').id,
            title: 'Ms. Minh Anh sent you a message',
            isRead: false,
            offsetMins: 40,
        },
        {
            key: 'notif-02-approve',
            userPhone: '0900000002',
            actorPhone: '0900000001',
            type: 'course_accept',
            objectId: u('0900000001').id,
            title: 'Ms. Minh Anh approved your course enrollment request',
            isRead: true,
            offsetMins: 600,
        },
        {
            key: 'notif-05-reject',
            userPhone: '0900000005',
            actorPhone: '0900000003',
            type: 'course_reject',
            objectId: u('0900000003').id,
            title: 'Mr. Hoang Nam declined your enrollment request for #hiphop_basics',
            isRead: false,
            offsetMins: 180,
        },
        {
            key: 'notif-99-report-pending',
            userPhone: '0900000099',
            actorPhone: '0900000002',
            type: 'report',
            objectId: postBySlug['sub-blocked-user-53'].id,
            title: 'New post report pending moderation review',
            isRead: false,
            offsetMins: 25,
        },
        {
            key: 'notif-99-login',
            userPhone: '0900000099',
            actorPhone: '0900000099',
            type: 'login_alert',
            objectId: u('0900000099').id,
            title: 'Account signed in from another device',
            isRead: true,
            offsetMins: 300,
        },
    ];

    for (const notif of notificationSpecs) {
        const id = deterministicUuid(`seed:notif:${notif.key}`);
        await prisma.notification.upsert({
            where: { id },
            update: {
                title: notif.title,
                isRead: notif.isRead,
            },
            create: {
                id,
                userId: u(notif.userPhone).id,
                actorId: u(notif.actorPhone).id,
                type: notif.type,
                objectId: notif.objectId,
                title: notif.title,
                avatar: u(notif.actorPhone).avatar,
                groupType: notif.type === 'course_request' || notif.type === 'course_accept' ? 1 : 0,
                isRead: notif.isRead,
                createdAt: atOffset({ minutes: notif.offsetMins }),
            },
        });
    }

    // 4.9 Saved Search History
    const searchHistorySpecs = [
        ['0900000002', 'Ho Thien Nga', 50],
        ['0900000002', 'Nga Thien Ho', 45],
        ['0900000002', '#contemporary_dance', 30],
        ['0900000001', 'Swan Lake', 40],
        ['0900000001', '#pirouette', 20],
        ['0900000099', '#hiphop_basics', 15],
    ];

    for (const [phone, keyword, offsetMins] of searchHistorySpecs) {
        const id = deterministicUuid(`seed:search:${phone}:${keyword}`);
        await prisma.searchHistory.upsert({
            where: { id },
            update: { keyword },
            create: {
                id,
                userId: u(phone).id,
                keyword,
                createdAt: atOffset({ minutes: offsetMins }),
            },
        });
    }

    // 4.10 Admin Reports (2 Pending + 1 Already Resolved)
    const reportSpecs = [
        {
            key: 'pending-1',
            postSlug: 'sub-blocked-user-53',
            reporterPhone: '0900000002',
            subject: '[Pending] Video is not a dance/movement practice clip',
            details:
                'Status: PENDING — Off-topic upload tagged under Swan Lake contemporary reference.',
            offsetMins: 90,
        },
        {
            key: 'pending-2',
            postSlug: 'sub-blocked-user-58',
            reporterPhone: '0900000004',
            subject: '[Pending] Spam or misleading content',
            details:
                'Status: PENDING — Repeated promotional caption posted in #hiphop_basics.',
            offsetMins: 75,
        },
        {
            key: 'resolved-1',
            postSlug: 'sub-tuan-41',
            reporterPhone: '0900000013',
            subject: '[Resolved] Inappropriate content',
            details:
                'Status: RESOLVED — Reviewed by System Admin; verified as a genuine beginner practice clip.',
            offsetMins: 360,
        },
    ];

    for (const rep of reportSpecs) {
        const postId = postBySlug[rep.postSlug].id;
        const userId = u(rep.reporterPhone).id;
        await prisma.report.upsert({
            where: { postId_userId: { postId, userId } },
            update: {
                subject: rep.subject,
                details: rep.details,
            },
            create: {
                id: deterministicUuid(`seed:report:${rep.key}`),
                postId,
                userId,
                subject: rep.subject,
                details: rep.details,
                createdAt: atOffset({ minutes: rep.offsetMins }),
            },
        });
    }

    // 4.11 Print Verification Row Counts Across All Tables
    const [
        usersCount,
        teachersCount,
        enrollmentsCount,
        enrollmentRequestsCount,
        postsCount,
        aiJobsCount,
        refArtifactsCount,
        commentsCount,
        conversationsCount,
        messagesCount,
        blocksCount,
        notificationsCount,
        reportsCount,
        searchHistoryCount,
        allPostsLikes,
    ] = await Promise.all([
        prisma.user.count(),
        prisma.user.count({
            where: {
                role: UserRole.GV,
                phonenumber: { not: 'SYSTEM_BOT' },
            },
        }),
        prisma.enrollment.count(),
        prisma.enrollmentRequest.count(),
        prisma.post.count(),
        prisma.aiJob.count(),
        prisma.referenceArtifact.count(),
        prisma.comment.count(),
        prisma.conversation.count(),
        prisma.message.count(),
        prisma.block.count(),
        prisma.notification.count(),
        prisma.report.count(),
        prisma.searchHistory.count(),
        prisma.post.findMany({ select: { likeIds: true } }),
    ]);

    const totalLikes = allPostsLikes.reduce((acc, p) => acc + (p.likeIds?.length || 0), 0);

    console.log('=== SkillSocial Deterministic Seed Summary ===');
    console.table([
        { Table: 'User', Rows: usersCount },
        { Table: 'Course (Teacher GV accounts)', Rows: teachersCount },
        { Table: 'Enrollment (Active)', Rows: enrollmentsCount },
        { Table: 'EnrollmentRequest (Pending)', Rows: enrollmentRequestsCount },
        { Table: 'Post', Rows: postsCount },
        { Table: 'AiJob', Rows: aiJobsCount },
        { Table: 'ReferenceArtifact', Rows: refArtifactsCount },
        { Table: 'Comment', Rows: commentsCount },
        { Table: 'Like (sum of Post.likeIds)', Rows: totalLikes },
        { Table: 'Conversation', Rows: conversationsCount },
        { Table: 'Message', Rows: messagesCount },
        { Table: 'Block', Rows: blocksCount },
        { Table: 'Notification', Rows: notificationsCount },
        { Table: 'Report', Rows: reportsCount },
        { Table: 'SearchHistory (SavedSearch)', Rows: searchHistoryCount },
    ]);
}

main()
    .catch((error) => {
        console.error('Seed failed:', error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
