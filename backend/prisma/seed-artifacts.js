'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const H36M_17_JOINTS = Object.freeze([
    'pelvis',
    'right_hip',
    'right_knee',
    'right_ankle',
    'left_hip',
    'left_knee',
    'left_ankle',
    'spine',
    'thorax',
    'neck',
    'head',
    'left_shoulder',
    'left_elbow',
    'left_wrist',
    'right_shoulder',
    'right_elbow',
    'right_wrist',
]);

const UNIT_MAP = Object.freeze({
    '°': 'deg',
    deg: 'deg',
    ms: 'ms',
    norm: 'norm',
});

const REPO_ROOT = path.resolve(__dirname, '../..');
const REGENERATE_SCRIPT = path.join(REPO_ROOT, 'ai-service', 'scripts', 'regenerate_reports.py');

function findPythonExecutable() {
    const candidates = [
        path.join(REPO_ROOT, 'ai-service', '.venv', 'Scripts', 'python.exe'),
        path.join(REPO_ROOT, 'ai-service', '.venv', 'bin', 'python'),
        'python',
        'python3',
    ];
    for (const candidate of candidates) {
        if (candidate.includes(path.sep) && !fs.existsSync(candidate)) {
            continue;
        }
        const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
        if (probe.status === 0) {
            return candidate;
        }
    }
    return null;
}

function buildCanonicalSeedPose3d({ sourceView = 'left', fps = 15 } = {}) {
    const frameSpecs = [
        { index: 0, timeMs: 0, x: 0, y: 0, z: 0, confidence: 0.98 },
        { index: 1, timeMs: 67, x: 0.01, y: 0.02, z: 0, confidence: 0.97 },
    ];

    const frames = frameSpecs.map((spec) => ({
        index: spec.index,
        timeMs: spec.timeMs,
        joints: H36M_17_JOINTS.map((name, jointIdx) => ({
            name,
            x: jointIdx === 0 ? 0 : spec.x,
            y: jointIdx === 0 ? 0 : spec.y,
            z: jointIdx === 0 ? 0 : spec.z,
            confidence: spec.confidence,
        })),
    }));

    return {
        schemaVersion: '1.0',
        skeleton: 'h36m_17',
        poseType: '3d',
        sourceView,
        coordinateSystem: 'root_relative_right_handed',
        units: 'normalized',
        normalization: {
            rootJoint: 'pelvis',
            scaleMethod: 'mean_bone_length',
            facingCanonicalized: false,
        },
        modelInfo: {
            pose2d: 'seed-canonical',
            pose3d: 'seed-canonical',
        },
        fps,
        durationMs: Math.round((frames.length / fps) * 1000),
        frames,
        views: null,
    };
}

function normalizeSeedMistake(mistake) {
    const mappedUnit = UNIT_MAP[mistake.unit];
    if (!mappedUnit) {
        throw new Error(`Unsupported seed mistake unit: ${String(mistake.unit)}`);
    }
    return {
        ...mistake,
        unit: mappedUnit,
    };
}

function buildCanonicalSeedResult(
    jobId,
    {
        jobType,
        score = null,
        summaryComment = null,
        mistakes = [],
        timeline = [],
        createdAt,
        startedAt = createdAt,
        completedAt = createdAt,
        metadata = {},
        scoringConfig = { mode: 'seed-canonical' },
    },
) {
    if (!createdAt) {
        throw new Error('createdAt is required for canonical seed result.');
    }
    return {
        jobId,
        jobType,
        status: 'completed',
        stage: 'completed',
        progress: 100,
        score: jobType === 'reference' ? null : score,
        summaryComment,
        mistakes: (mistakes || []).map(normalizeSeedMistake),
        timeline: timeline || [],
        artifacts: {
            pose3dUrl: `/it4788/ai-artifacts/jobs/${jobId}/pose3d.json`,
            reportHtmlUrl: `/it4788/ai-artifacts/jobs/${jobId}/report.html`,
            reportZipUrl: `/it4788/ai-artifacts/jobs/${jobId}/report.zip`,
        },
        error: null,
        createdAt,
        startedAt,
        completedAt,
        metadata,
        scoringConfig,
    };
}

function writeCanonicalSeedArtifacts(artifactStorageDir, jobId, options, _unusedZipBuilder, { pythonExe } = {}) {
    const dir = path.join(artifactStorageDir, jobId);
    fs.mkdirSync(dir, { recursive: true });

    const pose3dPath = path.join(dir, 'pose3d.json');
    const reportHtmlPath = path.join(dir, 'report.html');
    const reportZipPath = path.join(dir, 'report.zip');

    const pose3d = buildCanonicalSeedPose3d({ sourceView: options.sourceView || 'left' });
    const result = buildCanonicalSeedResult(jobId, options);

    const resolvedPython = pythonExe === undefined ? findPythonExecutable() : pythonExe;
    if (!resolvedPython || !fs.existsSync(REGENERATE_SCRIPT)) {
        throw new Error(
            `Shared Python report_renderer is required to generate canonical seed reports (jobId=${jobId}).`,
        );
    }

    const proc = spawnSync(
        resolvedPython,
        [REGENERATE_SCRIPT, '--render-json-stdin', '--output-dir', dir],
        {
            input: JSON.stringify({ pose3d, result }),
            encoding: 'utf8',
        },
    );
    if (proc.status !== 0) {
        throw new Error(
            `Shared report_renderer invocation failed for ${jobId}: ${proc.stderr || proc.stdout}`,
        );
    }
    return { pose3dPath, reportHtmlPath, reportZipPath };
}

module.exports = {
    H36M_17_JOINTS,
    buildCanonicalSeedPose3d,
    buildCanonicalSeedResult,
    writeCanonicalSeedArtifacts,
};
