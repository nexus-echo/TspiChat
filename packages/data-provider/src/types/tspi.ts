import type { TTspiRole } from '../config';

/** TSPI Brain account and membership status. */
export type TTspiBrainStatus = 'active' | 'suspended' | 'revoked';
export type TTspiClinicRole = 'clinic_admin' | 'doctor' | 'clinic_staff';

export type TTspiBrainMembership = {
  clinicId: string;
  clinicCode: string;
  clinicName: string;
  role: TTspiClinicRole;
  capabilities: string[];
  status: TTspiBrainStatus;
};

export type TTspiBrainDoctor = {
  licenseNumber: string | null;
  licenseAuthority: string | null;
  licenseCountry: string | null;
  licenseVerified: boolean;
  licenseVerifiedAt: string | null;
};

/** The Brain's record of a chat user: what they may do in TSPI. */
export type TTspiBrainUser = {
  id: string;
  status: TTspiBrainStatus;
  platformRoles: string[];
  memberships: TTspiBrainMembership[];
  doctor: TTspiBrainDoctor | null;
};

/** One row of the admin Users page: the chat account and its Brain record. */
export type TTspiAdminUser = {
  id: string;
  name: string;
  username: string;
  email: string;
  avatar: string;
  provider: string;
  /** The chat's own admin role (LibreChat ADMIN / USER). */
  chatAdmin: boolean;
  tspiRole: TTspiRole | null;
  tspiClinicId: string | null;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  suspended: boolean;
  suspendedAt: string | null;
  createdAt: string | null;
  /** null: not in the Brain yet (no TSPI role ever set), or the Brain is not connected. */
  brain: TTspiBrainUser | null;
};

export type TTspiAdminClinic = {
  code: string;
  name: string;
  status: string;
  legacyRef: string | null;
};

export type TTspiAdminVocabulary = {
  platformRoles: string[];
  clinicRoles: TTspiClinicRole[];
  capabilities: string[];
  defaultCapabilities: Record<TTspiClinicRole, string[]>;
};

export type TTspiAdminUsersResponse = {
  users: TTspiAdminUser[];
  clinics: TTspiAdminClinic[];
  vocabulary: TTspiAdminVocabulary | null;
  brain: { connected: boolean; error: string | null };
};

export type TTspiAdminMembershipInput = {
  clinicCode: string;
  role: TTspiClinicRole;
  capabilities: string[];
  status: TTspiBrainStatus;
};

/** Chat fields and Brain access in one save. A changed `tspiRole` or `tspiClinicId` first
 * resets the Brain's access from the role's template; `brain` is then applied on top, so it is
 * the final state. */
export type TTspiAdminUserUpdate = {
  chat?: {
    name?: string;
    chatAdmin?: boolean;
    tspiRole?: TTspiRole | null;
    tspiClinicId?: string | null;
  };
  brain?: {
    platformRoles?: string[];
    memberships?: TTspiAdminMembershipInput[];
    licenseVerified?: boolean;
  };
};

/** What the chat learns about a file it sent to the TSPI Brain (M08, M15): an id and a stage. */
export type TTspiUploadReceipt = {
  target: 'patient_document' | 'knowledge';
  id: string;
  stage: string;
  duplicate: boolean;
  /** Where the document TSPI already had stands (knowledge duplicates only). */
  duplicateState?: TTspiDuplicateState;
};

export type TTspiDuplicateState = 'published' | 'waiting' | 'rejected';

/** One of the user's own TSPI knowledge uploads (M15 side panel). */
export type TTspiKnowledgeItem = {
  id: string;
  title: string;
  kind: string;
  version: number;
  collection: string;
  /** queued | processing | review | published | rejected | failed | retired | deleted */
  stage: string;
  needsPhiAck: boolean;
  reviewReason: string | null;
  createdAt: string | null;
};

/** A document that is, or may be, the same work as the one under review. */
export type TTspiKnowledgeSimilar = {
  sourceId: string;
  title: string;
  version: number;
  collection: string;
  /** published | in_review | draft */
  status: string;
  /** `exact`: the same file; `near`: repeated passages or the same DOI; `title`: a hint only. */
  relation: 'exact' | 'near' | 'title';
  sameDoi: boolean;
  /** Share (0 to 1) of this document's passages that nearly repeat the other one's. */
  overlap: number;
  /** False for curated TSPI files, which an upload cannot replace. */
  replaceable: boolean;
};

export type TTspiKnowledgeFinding = { issue: string; detail: string };

/** A knowledge document as a reviewer sees it. */
export type TTspiKnowledgeQueueItem = TTspiKnowledgeItem & {
  uploader: string | null;
  evidenceLevel: string;
  passages: number;
  notes: string | null;
  citation: Record<string, string>;
  findings: TTspiKnowledgeFinding[];
  similar: TTspiKnowledgeSimilar[];
  /** Why reading failed (stage `failed`). */
  error: string | null;
};

/** A clinician's or reviewer's suggested change to shared knowledge or a registry. */
export type TTspiKnowledgeProposal = {
  id: string;
  target: string;
  proposal: string;
  createdAt: string | null;
};

export type TTspiKnowledgeQueue = {
  documents: TTspiKnowledgeQueueItem[];
  proposals: TTspiKnowledgeProposal[];
};

/** What a reviewer checks before publishing. */
export type TTspiKnowledgePreview = {
  document: TTspiKnowledgeQueueItem;
  read: {
    passages: number;
    pages: number;
    ocrPages: number;
    skippedPages: number;
    embeddingHeld: boolean;
  };
  samples: { page: number | null; section: string | null; text: string }[];
  concepts: { code: string; passages: number }[];
  /** For a few questions: where this document would rank, and what it would push out. */
  impact: { query: string; entersAt: number | null; pushedOut: string[] }[];
};

export type TTspiDuplicateDecision = 'new_version' | 'keep_both';

export type TTspiKnowledgeReview = {
  decision: 'approve' | 'reject';
  reason?: string;
  evidenceLevel?: string;
  acknowledgePhi?: boolean;
  duplicateDecision?: TTspiDuplicateDecision;
  newVersionOf?: string;
};

/** A decision the Brain has prepared; it applies only when the reviewer confirms it. */
export type TTspiPendingReview = {
  confirmationId: string;
  payloadSha256: string;
  summary: string;
  warnings: string[];
};

/** One site the TSPI web evidence search may return (guideline and agency sites). */
export type TTspiWebDomain = {
  id: string;
  domain: string;
  label: string | null;
  active: boolean;
  rowVersion: number;
  updatedAt: string | null;
};

/** The Web search domains page: managed sites and the list searches use now. */
export type TTspiWebDomainsResponse = {
  domains: TTspiWebDomain[];
  /** The sites searches use now. */
  effective: string[];
  /** `database`: the managed list; `environment`: no site is active, the server default is used. */
  source: 'database' | 'environment';
  environmentDefault: string[];
  webSearchEnabled: boolean;
  siteSearchEnabled: boolean;
};

export type TTspiWebDomainAdd = { domain: string; label?: string };

export type TTspiWebDomainUpdate = { active?: boolean; label?: string };

export type TTspiAdminUserMutation = {
  user: TTspiAdminUser;
  /** Set when the chat change saved but the Brain call failed. */
  brainError: string | null;
};
