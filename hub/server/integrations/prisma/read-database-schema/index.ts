/**
 * The Prisma CLI migrates the schema named by `?schema=` in DATABASE_URL. The pg driver adapter
 * ignores that parameter, so pass this value to it to query the schema the CLI migrated.
 */
export function readDatabaseSchema(databaseUrl: string) {
  return new URL(databaseUrl).searchParams.get("schema") || undefined
}
