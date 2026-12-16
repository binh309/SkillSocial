interface VideoFieldsProps {
  left: File | null;
  right: File | null;
  existingLeft?: boolean;
  existingRight?: boolean;
  uploading?: boolean;
  leftError?: string | null;
  rightError?: string | null;
  onLeft: (file: File | null) => void;
  onRight: (file: File | null) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface VideoSlotProps {
  label: string;
  file: File | null;
  existing?: boolean;
  uploading?: boolean;
  error?: string | null;
  onChange: (file: File | null) => void;
}

function VideoSlot({ label, file, existing, uploading, error, onChange }: VideoSlotProps) {
  const stateClass = uploading
    ? 'is-uploading'
    : error
      ? 'is-invalid'
      : file
        ? 'is-selected'
        : 'is-empty';

  const badgeText = uploading
    ? 'Uploading…'
    : error
      ? error.includes('100 MB')
        ? 'Too large'
        : 'Invalid'
      : file
        ? '✓ Ready'
        : existing
          ? 'Saved'
          : 'Optional';

  return (
    <div className={`file-drop-card ${stateClass}`}>
      <label className={`file-drop ${stateClass}`}>
        <div className="file-drop-top">
          <svg className="camera-icon upload-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4" />
          </svg>
          <span className={`upload-state-badge ${stateClass}`}>{badgeText}</span>
        </div>
        <strong>
          {label} {existing ? '(uploaded)' : ''}
        </strong>
        {file ? (
          <>
            <span className="file-drop-name" title={file.name}>
              {file.name}
            </span>
            <small>
              {error ? error : `${formatFileSize(file.size)} · Click to replace`}
            </small>
          </>
        ) : (
          <small>
            {existing
              ? 'Keep existing or select a replacement'
              : 'MP4, MOV, or WebM · 10–120s · max 100 MB'}
          </small>
        )}
        <input
          type="file"
          accept="video/mp4,video/quicktime,video/webm"
          disabled={uploading}
          onChange={(event) => onChange(event.target.files?.[0] || null)}
        />
      </label>
      {file && !uploading && (
        <button
          type="button"
          className="file-remove-btn"
          onClick={() => onChange(null)}
          aria-label={`Remove ${label}`}
        >
          Remove
        </button>
      )}
    </div>
  );
}

export function VideoFields({
  left,
  right,
  existingLeft,
  existingRight,
  uploading = false,
  leftError,
  rightError,
  onLeft,
  onRight,
}: VideoFieldsProps) {
  return (
    <div className="video-upload-section">
      <div className="video-grid">
        <VideoSlot
          label="Left View"
          file={left}
          existing={existingLeft}
          uploading={uploading}
          error={leftError}
          onChange={onLeft}
        />
        <VideoSlot
          label="Right View"
          file={right}
          existing={existingRight}
          uploading={uploading}
          error={rightError}
          onChange={onRight}
        />
      </div>
      <p className="helper video-rules-note">
        At least 1 video angle (Left or Right) is required · MP4, MOV, or WebM · 10–120s · max 100 MB per file.
      </p>
    </div>
  );
}
