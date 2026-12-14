import type { Prisma } from "../../generated/prisma/client.ts"

/**
 * Rechecks, inside a write's transaction, that the person is still signed in and can still change
 * the repository. It throws when they can't, so nothing is saved after access ends.
 */
export type AuthorizeEnsembleWrite = (transaction: Prisma.TransactionClient) => Promise<void>

/**
 * A signed-in person acting through a Hub session. Seat adapters and agent connections never
 * produce this type, so they cannot reach decision or approval operations.
 */
export interface EnsembleHumanActor {
  kind: "human"
  userId: string
}
