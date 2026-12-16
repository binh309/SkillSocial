export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const MIN_VIDEO_DURATION_SEC = 10;
export const MAX_VIDEO_DURATION_SEC = 120;
export const MAX_WORDS = 500;
export const ALLOWED_VIDEO_MIMES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
export const ALLOWED_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm'] as const;

export const VALIDATION_MESSAGES = {
  PHONE_REQUIRED: 'Phone number is required.',
  PHONE_INVALID: 'Invalid phone number format (must be 10 digits starting with 0).',
  PASSWORD_REQUIRED: 'Password is required.',
  PASSWORD_INVALID:
    'Invalid password (must be 6–10 alphanumeric characters and different from your phone number).',
  NAME_REQUIRED: 'Full name is required.',
  NAME_INVALID: 'Invalid full name (1–50 letters/numbers, cannot match your phone number).',
  VERIFY_CODE_REQUIRED: 'Verification code is required.',
  VERIFY_CODE_INVALID: 'Enter a 6-character verification code using only letters and numbers.',
  OFFLINE: 'No internet connection. Please check your network and try again.',
  WORD_LIMIT_EXCEEDED: `Content must not exceed ${MAX_WORDS} words.`,
  VIDEO_TOO_LARGE: 'Each video must be 100 MB or smaller.',
  VIDEO_UNSUPPORTED_FORMAT: 'Unsupported video format. Please choose an MP4, MOV, or WebM file.',
  VIDEO_TOO_SHORT: `Each video must be at least ${MIN_VIDEO_DURATION_SEC} seconds long.`,
  VIDEO_TOO_LONG: `Each video must be ${MAX_VIDEO_DURATION_SEC} seconds or shorter.`,
  VIDEO_INVALID_METADATA:
    'Unable to read video metadata. Please choose a valid MP4, MOV, or WebM video.',
} as const;

const PHONE_REGEX = /^0\d{9}$/;
const PASSWORD_REGEX = /^[a-zA-Z0-9]{6,10}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_\u00C0-\u024F\u1E00-\u1EFF ]+$/;
const VERIFY_CODE_REGEX = /^[A-Za-z0-9]{6}$/;

export function validatePhone(rawPhone: string): string | null {
  if (typeof rawPhone !== 'string' || !rawPhone.trim()) {
    return VALIDATION_MESSAGES.PHONE_REQUIRED;
  }
  if (!PHONE_REGEX.test(rawPhone)) {
    return VALIDATION_MESSAGES.PHONE_INVALID;
  }
  return null;
}

export function validatePassword(rawPassword: string, rawPhone?: string): string | null {
  if (typeof rawPassword !== 'string' || !rawPassword) {
    return VALIDATION_MESSAGES.PASSWORD_REQUIRED;
  }
  if (!PASSWORD_REGEX.test(rawPassword)) {
    return VALIDATION_MESSAGES.PASSWORD_INVALID;
  }
  if (typeof rawPhone === 'string' && rawPassword === rawPhone) {
    return VALIDATION_MESSAGES.PASSWORD_INVALID;
  }
  return null;
}

export function validateUsername(rawName: string, rawPhone?: string): string | null {
  if (typeof rawName !== 'string' || !rawName.trim()) {
    return VALIDATION_MESSAGES.NAME_REQUIRED;
  }
  const name = rawName.trim();
  if (name.length > 50 || !USERNAME_REGEX.test(name)) {
    return VALIDATION_MESSAGES.NAME_INVALID;
  }
  if (typeof rawPhone === 'string' && name === rawPhone.trim()) {
    return VALIDATION_MESSAGES.NAME_INVALID;
  }
  return null;
}

export function validateVerifyCode(rawCode: string): string | null {
  if (typeof rawCode !== 'string' || !rawCode.trim()) {
    return VALIDATION_MESSAGES.VERIFY_CODE_REQUIRED;
  }
  if (!VERIFY_CODE_REGEX.test(rawCode.trim())) {
    return VALIDATION_MESSAGES.VERIFY_CODE_INVALID;
  }
  return null;
}

/**
 * Shared credential validator used identically by both Login and Signup forms
 * (per IT4409 Slide 34). Always run BEFORE checking navigator.onLine.
 */
export function validateAuthCredentials(phone: string, password: string): string | null {
  const phoneError = validatePhone(phone);
  if (phoneError) return phoneError;

  const passwordError = validatePassword(password, phone);
  if (passwordError) return passwordError;

  return null;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function validateWordLimit(text: string, limit = MAX_WORDS): string | null {
  if (countWords(text) > limit) {
    return `Content must not exceed ${limit} words.`;
  }
  return null;
}

export function validateVideoFileSize(file: File | null): string | null {
  if (file && file.size > MAX_VIDEO_BYTES) {
    return VALIDATION_MESSAGES.VIDEO_TOO_LARGE;
  }
  return null;
}

export function validateVideoFormat(file: File | null): string | null {
  if (!file) return null;
  const mime = (file.type || '').toLowerCase().trim();
  if (mime && !(ALLOWED_VIDEO_MIMES as readonly string[]).includes(mime)) {
    return VALIDATION_MESSAGES.VIDEO_UNSUPPORTED_FORMAT;
  }
  const dotIdx = file.name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
  if (ext && !(ALLOWED_VIDEO_EXTENSIONS as readonly string[]).includes(ext)) {
    return VALIDATION_MESSAGES.VIDEO_UNSUPPORTED_FORMAT;
  }
  return null;
}

export function validateVideoFile(file: File | null): string | null {
  return validateVideoFileSize(file) || validateVideoFormat(file);
}

export function validateVideoMetadata(file: File | null): Promise<string | null> {
  if (!file) return Promise.resolve(null);
  const syncError = validateVideoFile(file);
  if (syncError) return Promise.resolve(syncError);

  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const video = document.createElement('video');
    let settled = false;
    let objectUrl = '';

    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      if (objectUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
      resolve(result);
    };

    const timer = setTimeout(() => finish(null), 3000);

    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) {
        finish(VALIDATION_MESSAGES.VIDEO_INVALID_METADATA);
        return;
      }
      if (duration < MIN_VIDEO_DURATION_SEC) {
        finish(VALIDATION_MESSAGES.VIDEO_TOO_SHORT);
        return;
      }
      if (duration > MAX_VIDEO_DURATION_SEC) {
        finish(VALIDATION_MESSAGES.VIDEO_TOO_LONG);
        return;
      }
      finish(null);
    };
    video.onerror = () => finish(VALIDATION_MESSAGES.VIDEO_INVALID_METADATA);

    try {
      objectUrl = URL.createObjectURL(file);
      video.src = objectUrl;
    } catch {
      finish(null);
    }
  });
}
