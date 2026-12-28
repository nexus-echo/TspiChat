import { SystemRoles } from 'librechat-data-provider';

/** TSPI roles that may add documents to TSPI knowledge (the Brain checks propose_knowledge too). */
export const KNOWLEDGE_ROLES: ReadonlySet<string> = new Set(['clinician', 'reviewer']);

/** What the knowledge page needs to know about the signed-in user. */
type KnowledgeUser = { tspiRole?: string | null; role?: string | null } | null | undefined;

/** Who sees the review queue: reviewers and chat admins. The Brain has the last word: it requires
 * its `knowledge_reviewer` or `platform_admin` role. */
export const canReviewKnowledge = (user: KnowledgeUser): boolean =>
  user?.tspiRole === 'reviewer' || user?.role === SystemRoles.ADMIN;

export const canAddKnowledge = (
  user: KnowledgeUser,
  uploadsEnabled: boolean | undefined,
): boolean =>
  uploadsEnabled === true &&
  (canReviewKnowledge(user) || (user?.tspiRole != null && KNOWLEDGE_ROLES.has(user.tspiRole)));
