process.env.NODE_ENV ??= "test";
process.env.DATABASE_URL ??= "postgresql://tickora:tickora_dev@localhost:5432/tickora?schema=public";
process.env.JWT_SECRET ??= "test-only-secret-with-more-than-thirty-two-characters";
process.env.JWT_EXPIRES_IN ??= "1h";
process.env.CLIENT_ORIGIN ??= "http://localhost:5173";
import "@testing-library/jest-dom/vitest";
