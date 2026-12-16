import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';

const SCRYPT_PREFIX = 'scrypt$';
const KEY_LENGTH = 64;

export function isHashedPassword(stored: string): boolean {
    return typeof stored === 'string' && stored.startsWith(SCRYPT_PREFIX);
}

export function hashPassword(plain: string): string {
    const salt = randomBytes(16).toString('hex');
    const derived = scryptSync(plain, salt, KEY_LENGTH).toString('hex');
    return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
    if (!stored || typeof stored !== 'string') {
        return false;
    }

    if (isHashedPassword(stored)) {
        const parts = stored.split('$');
        if (parts.length !== 3) {
            return false;
        }
        const [, salt, hexHash] = parts;
        if (!salt || !hexHash) {
            return false;
        }
        const expected = Buffer.from(hexHash, 'hex');
        const actual = scryptSync(plain, salt, expected.length);
        if (actual.length !== expected.length) {
            return false;
        }
        return timingSafeEqual(actual, expected);
    }

    // Backward-compatible plaintext comparison for seeded demo accounts and legacy fixtures.
    return stored === plain;
}
