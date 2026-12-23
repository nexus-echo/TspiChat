/** TSPI roles that may add documents to TSPI knowledge (the Brain checks propose_knowledge too). */
export const KNOWLEDGE_ROLES: ReadonlySet<string> = new Set(['clinician', 'reviewer']);

/** Who sees the review queue (the Brain requires its `knowledge_reviewer` role). */
export const canReviewKnowledge = (tspiRole: string | null | undefined): boolean =>
  tspiRole === 'reviewer';

export const canAddKnowledge = (
  tspiRole: string | null | undefined,
  uploadsEnabled: boolean | undefined,
): boolean => uploadsEnabled === true && tspiRole != null && KNOWLEDGE_ROLES.has(tspiRole);
