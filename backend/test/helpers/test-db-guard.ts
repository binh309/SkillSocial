import * as dotenv from 'dotenv';
import * as path from 'path';

/**
 * Hard safety guard for all database-backed backend integration/e2e tests.
 * Aborts immediately if DATABASE_URL_TEST is missing, equals DATABASE_URL,
 * or does not target a database or PostgreSQL schema ending with `_test`.
 */
export function enforceIsolatedTestDatabase(): string {
    dotenv.config({ path: path.resolve(__dirname, '../../.env') });

    const devUrl = (process.env.DATABASE_URL || '').trim();
    const testUrl = (process.env.DATABASE_URL_TEST || '').trim();

    if (!testUrl) {
        throw new Error(
            '[TEST-DB-GUARD] ABORT: DATABASE_URL_TEST is not set. Refusing to run integration tests against dev DB.',
        );
    }

    if (devUrl && testUrl === devUrl) {
        throw new Error(
            '[TEST-DB-GUARD] ABORT: DATABASE_URL_TEST === DATABASE_URL. Refusing to run destructive tests on dev DB.',
        );
    }

    let parsed: URL;
    try {
        parsed = new URL(testUrl);
    } catch {
        throw new Error(
            `[TEST-DB-GUARD] ABORT: DATABASE_URL_TEST is not a valid URL (${testUrl}).`,
        );
    }

    const dbName = parsed.pathname.replace(/^\//, '');
    const schemaName = parsed.searchParams.get('schema') || '';

    const hasTestDbSuffix = dbName.endsWith('_test');
    const hasTestSchemaSuffix = schemaName.endsWith('_test');

    if (!hasTestDbSuffix && !hasTestSchemaSuffix) {
        throw new Error(
            `[TEST-DB-GUARD] ABORT: Target database ("${dbName}") and schema ("${schemaName || 'public'}") do not end with "_test".`,
        );
    }

    // Bind PrismaClient / NestJS ConfigService to the isolated test URL for this process.
    process.env.DATABASE_URL = testUrl;
    return testUrl;
}
