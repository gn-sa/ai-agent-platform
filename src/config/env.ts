import 'dotenv/config';
import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    HOST: z.string().default('0.0.0.0'),
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_FALLBACK_MODEL: z
      .string()
      .trim()
      .transform((value) => (value.length === 0 ? undefined : value))
      .optional(),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GOOGLE_REDIRECT_URI: z.string().optional(),
    MELI_CLIENT_ID: z.string().optional(),
    MELI_CLIENT_SECRET: z.string().optional(),
    MELI_REDIRECT_URI: z.string().optional(),
    ADMIN_FRONTEND_URL: z.string().default('http://localhost:3001'),
    DATABASE_URL: z.string().optional(),
    TEST_DATABASE_URL: z.string().optional(),
    ADMIN_API_KEY: z
      .string()
      .trim()
      .transform((value) => (value.length === 0 ? undefined : value))
      .optional(),
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    CHAT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
    CHAT_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
    TENANT_QUOTA_MAX_REQUESTS: z.coerce.number().int().positive().default(1000),
    TENANT_QUOTA_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
    VISITOR_SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(86400),
    CORS_ALLOWED_ORIGINS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter((origin) => origin.length > 0)
      ),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && !data.ADMIN_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_API_KEY'],
        message: 'ADMIN_API_KEY is required when NODE_ENV is production',
      });
    }

    if (data.NODE_ENV === 'production' && data.CORS_ALLOWED_ORIGINS.includes('*')) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ALLOWED_ORIGINS'],
        message: 'Wildcard (*) origin is not allowed in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(rawEnv: Record<string, string | undefined>): Env {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    throw new Error(
      `Invalid environment variables: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`
    );
  }

  return parsed.data;
}

function loadEnv(): Env {
  try {
    return parseEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Invalid environment variables');
    process.exit(1);
  }
}

export const env = loadEnv();
