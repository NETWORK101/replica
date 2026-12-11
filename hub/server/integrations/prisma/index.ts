import "dotenv/config"
import { PrismaPg } from "@prisma/adapter-pg"

import { PrismaClient } from "../../generated/prisma/client.ts"
import { readDatabaseSchema } from "./read-database-schema/index.ts"

const connectionString = process.env.DATABASE_URL
if (!connectionString) {
  throw new Error("Set DATABASE_URL before importing the Prisma client.")
}

const globalForPrisma = globalThis as typeof globalThis & { prisma?: PrismaClient }

const schema = readDatabaseSchema(connectionString)

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: new PrismaPg({ connectionString }, schema ? { schema } : undefined),
  })

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma
