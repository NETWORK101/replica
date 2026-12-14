import type { Request, Response } from "express"
import { z } from "zod"

import { EnsembleError } from "../../../../domains/ensemble/errors.ts"
import type {
  AuthorizeEnsembleWrite,
  EnsembleHumanActor,
} from "../../../../domains/ensemble/human-actor-types.ts"
import { ReviewCommentError } from "../../../../domains/review-comments/errors.ts"
import { readReviewSession } from "../../review-comments/read-review-session/index.ts"
import { requireReviewAccess } from "../../review-comments/require-review-access/index.ts"
import type { MountedEnsembleDependencies } from "../types.ts"

/**
 * Admits a signed-in person with access to the repository. Ensemble uses review access: viewing a
 * session needs view access, and every decision needs change access. Only a Hub session cookie is
 * accepted, so agent and canvas credentials can never reach these operations.
 *
 * Access can end after this check, so every write also calls the returned `authorize` inside its
 * transaction, under the same locks as review comments.
 */
export async function authorizeEnsembleRequest(
  request: Request,
  response: Response,
  dependencies: MountedEnsembleDependencies,
  permission: "view" | "change",
): Promise<{
  repositoryId: string
  actor: EnsembleHumanActor
  authorize: AuthorizeEnsembleWrite
} | null> {
  const current = await readReviewSession(request, dependencies.session)
  if (!current) {
    response.status(401).json({ error: "Sign in to continue." })
    return null
  }
  const repositoryId = z.uuid().safeParse(request.params.repositoryId)
  if (!repositoryId.success) {
    response.status(400).json({ error: "Enter a valid repository address." })
    return null
  }
  if (!(await dependencies.isRepositoryVisible(current, repositoryId.data))) {
    response.status(404).json({ error: "Repository not found." })
    return null
  }
  if (
    !(await requireReviewAccess(
      response,
      dependencies.review,
      repositoryId.data,
      current,
      permission,
    ))
  ) {
    return null
  }
  return {
    repositoryId: repositoryId.data,
    actor: { kind: "human", userId: current.userId },
    authorize: async (transaction) => {
      let signedIn: boolean
      try {
        signedIn = await dependencies.authorizeReviewMutation(
          transaction,
          current.sessionDigest,
          current.userId,
          repositoryId.data,
        )
      } catch (error) {
        if (error instanceof ReviewCommentError && error.code === "not_found") {
          throw new EnsembleError("repository_not_found", error.message)
        }
        throw error
      }
      if (!signedIn) throw new EnsembleError("signed_out", "Sign in to continue.")
    },
  }
}
