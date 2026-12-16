import { useEffect, useMemo, useRef, useState } from 'react';
import type { PostItem } from '../types';

interface DualVideoPlayerProps {
  post: PostItem;
}

interface ResolvedViews {
  leftUrl: string | null;
  rightUrl: string | null;
}

function resolveViews(post: PostItem): ResolvedViews {
  const fromLeftField = post.left_video || post.video.find((v) => v.side === 'left')?.url || null;
  const fromRightField = post.right_video || post.video.find((v) => v.side === 'right')?.url || null;

  if (fromLeftField || fromRightField) {
    return { leftUrl: fromLeftField, rightUrl: fromRightField };
  }

  return {
    leftUrl: post.video[0]?.url || null,
    rightUrl: post.video[1]?.url || null,
  };
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function DualVideoPlayer({ post }: DualVideoPlayerProps) {
  const { leftUrl, rightUrl } = useMemo(() => resolveViews(post), [post]);
  const isDual = Boolean(leftUrl && rightUrl);

  const leftRef = useRef<HTMLVideoElement | null>(null);
  const rightRef = useRef<HTMLVideoElement | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<0.5 | 1>(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [failedViews, setFailedViews] = useState({ left: false, right: false });

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setPlaybackRate(1);
    setFailedViews({ left: false, right: false });
  }, [leftUrl, rightUrl]);

  useEffect(() => {
    if (leftRef.current) leftRef.current.playbackRate = playbackRate;
    if (rightRef.current) rightRef.current.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    if (leftRef.current) {
      leftRef.current.muted = muted;
      leftRef.current.volume = volume;
    }
    if (rightRef.current) {
      rightRef.current.muted = muted;
      rightRef.current.volume = volume;
    }
  }, [muted, volume]);

  function getActiveVideos(): HTMLVideoElement[] {
    return [failedViews.left ? null : leftRef.current, failedViews.right ? null : rightRef.current].filter(
      (video): video is HTMLVideoElement => video !== null,
    );
  }

  function updateDuration() {
    const videos = getActiveVideos();
    const durations = videos
      .map((v) => v.duration)
      .filter((d) => Number.isFinite(d) && d > 0);
    if (durations.length > 0) {
      setDuration(Math.max(...durations));
    }
  }

  async function togglePlay() {
    const videos = getActiveVideos();
    if (videos.length === 0) return;

    if (playing) {
      videos.forEach((v) => v.pause());
      setPlaying(false);
      return;
    }

    if (duration > 0 && currentTime >= duration - 0.05) {
      videos.forEach((v) => {
        v.currentTime = 0;
      });
      setCurrentTime(0);
    }

    if (leftRef.current && rightRef.current) {
      const target = leftRef.current.currentTime;
      const clampedRight =
        Number.isFinite(rightRef.current.duration) && rightRef.current.duration > 0
          ? Math.min(target, rightRef.current.duration)
          : target;
      rightRef.current.currentTime = clampedRight;
    }

    try {
      await Promise.all(
        videos.map((v) => {
          v.playbackRate = playbackRate;
          return v.play();
        }),
      );
      setPlaying(true);
    } catch {
      videos.forEach((v) => v.pause());
      setPlaying(false);
    }
  }

  function handleSeek(nextTime: number) {
    setCurrentTime(nextTime);
    getActiveVideos().forEach((v) => {
      const clamped =
        Number.isFinite(v.duration) && v.duration > 0
          ? Math.min(nextTime, v.duration)
          : nextTime;
      v.currentTime = clamped;
    });
  }

  function handleMasterTimeUpdate() {
    const master = leftRef.current || rightRef.current;
    if (!master) return;
    setCurrentTime(master.currentTime);

    if (isDual && leftRef.current && rightRef.current) {
      const right = rightRef.current;
      const maxRight = Number.isFinite(right.duration) ? right.duration : master.currentTime;
      const expectedRight = Math.min(master.currentTime, maxRight);
      if (Math.abs(right.currentTime - expectedRight) > 0.12) {
        right.currentTime = expectedRight;
      }
    }
  }

  function handleEnded() {
    const videos = getActiveVideos();
    const allEnded = videos.every(
      (v) => v.ended || (Number.isFinite(v.duration) && v.currentTime >= v.duration - 0.05),
    );
    if (allEnded) {
      setPlaying(false);
    }
  }

  if (!leftUrl && !rightUrl) {
    return (
      <div className="post-media">
        <div className="video-placeholder">Video preview unavailable</div>
      </div>
    );
  }

  return (
    <div className={isDual ? 'dual-player' : 'single-player'} onClick={(event) => event.stopPropagation()}>
      <div className={isDual ? 'dual-video-frames' : 'single-video-frame'}>
        {leftUrl && (
          <div className="video-frame" onClick={() => void togglePlay()}>
            {failedViews.left ? (
              <div className="video-placeholder">Video preview unavailable</div>
            ) : (
              <video
                ref={leftRef}
                src={leftUrl}
                preload="metadata"
                playsInline
                onLoadedMetadata={updateDuration}
                onTimeUpdate={handleMasterTimeUpdate}
                onEnded={handleEnded}
                onError={() => setFailedViews((current) => ({ ...current, left: true }))}
              />
            )}
            <span className="view-badge">Left View</span>
          </div>
        )}
        {rightUrl && (
          <div className="video-frame" onClick={() => void togglePlay()}>
            {failedViews.right ? (
              <div className="video-placeholder">Video preview unavailable</div>
            ) : (
              <video
                ref={rightRef}
                src={rightUrl}
                preload="metadata"
                playsInline
                onLoadedMetadata={updateDuration}
                onTimeUpdate={leftUrl ? undefined : handleMasterTimeUpdate}
                onEnded={handleEnded}
                onError={() => setFailedViews((current) => ({ ...current, right: true }))}
              />
            )}
            <span className="view-badge">Right View</span>
          </div>
        )}
      </div>

      <div
        className="sync-controls"
        aria-label={isDual ? 'Synchronized dual-angle playback controls' : 'Video playback controls'}
      >
        <button
          type="button"
          className="sync-btn"
          onClick={() => void togglePlay()}
          aria-label={
            playing
              ? isDual ? 'Pause both videos' : 'Pause video'
              : isDual ? 'Play both videos in sync' : 'Play video'
          }
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={playing ? 'M9 5v14m6-14v14' : 'm8 5 12 7-12 7z'} />
          </svg>
        </button>

        <span className="sync-time">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>

        <input
          type="range"
          className="sync-scrubber"
          min={0}
          max={duration > 0 ? duration : 1}
          step={0.05}
          value={Math.min(currentTime, duration > 0 ? duration : 1)}
          onChange={(event) => handleSeek(Number(event.target.value))}
          aria-label={isDual ? 'Seek both camera angles' : 'Seek video'}
        />

        <div className="speed-group" role="group" aria-label="Playback speed">
          <button
            type="button"
            className={`sync-chip ${playbackRate === 0.5 ? 'active' : ''}`}
            onClick={() => setPlaybackRate(0.5)}
          >
            0.5x
          </button>
          <button
            type="button"
            className={`sync-chip ${playbackRate === 1 ? 'active' : ''}`}
            onClick={() => setPlaybackRate(1)}
          >
            1.0x
          </button>
        </div>

        <div className="volume-group">
          <button
            type="button"
            className="sync-btn"
            onClick={() => setMuted((prev) => !prev)}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9h4l5-4v14l-5-4H4z" />
              <path d={muted || volume === 0 ? 'm16 10 4 4m0-4-4 4' : 'M16 9a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12'} />
            </svg>
          </button>
          <input
            type="range"
            className="volume-slider"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={(event) => {
              const nextVol = Number(event.target.value);
              setVolume(nextVol);
              setMuted(nextVol === 0);
            }}
            aria-label={isDual ? 'Synchronized volume' : 'Video volume'}
          />
        </div>
      </div>
    </div>
  );
}
