import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { env } from "../../config/env.js";
import { PrismaClient } from "../../generated/prisma/client.js";

export interface PrismaDatabaseConnection {
  prisma: PrismaClient;
  pool: Pool;
  disconnect(): Promise<void>;
}

export function createPrismaClient(databaseUrl = env.DATABASE_URL): PrismaDatabaseConnection {
  if (!databaseUrl || databaseUrl.trim().length === 0) {
    throw new Error("DATABASE_URL is required to connect to PostgreSQL");
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  return {
    prisma,
    pool,
    async disconnect() {
      await prisma.$disconnect();
      await pool.end();
    }
  };
}
