import { describe, expect, it } from "vitest"

import { readDatabaseSchema } from "."

describe("readDatabaseSchema", () => {
  it("leaves the schema to Prisma when the URL does not name one", () => {
    expect(readDatabaseSchema("postgresql://hub:secret@db.example.com:5432/hub")).toBeUndefined()
  })

  it("returns the schema the Prisma CLI migrates", () => {
    expect(
      readDatabaseSchema(
        "postgresql://hub:secret@db.example.com:5432/postgres?schema=hub&sslmode=verify-full",
      ),
    ).toBe("hub")
  })

  it("decodes the schema name", () => {
    expect(readDatabaseSchema("postgresql://hub@db.example.com/postgres?schema=Hub%20Data")).toBe(
      "Hub Data",
    )
  })

  it("ignores an empty schema parameter", () => {
    expect(readDatabaseSchema("postgresql://hub@db.example.com/postgres?schema=")).toBeUndefined()
  })
})
