-- Add ADMIN role to UserRole enum and invalidate all previously issued session tokens
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'ADMIN';
UPDATE "users" SET "token" = NULL;
