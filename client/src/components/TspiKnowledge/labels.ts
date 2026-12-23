import type { TTspiDuplicateState } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { tspiProblemCode, tspiUploadErrorKey } from '~/utils';

export const KINDS = [
  'research',
  'guideline',
  'module',
  'product',
  'safety',
  'dosing',
  'faq',
  'doc',
] as const;

export const EVIDENCE_LEVELS = [
  'unrated',
  'official',
  'monograph',
  'reference',
  'external',
  'registry',
] as const;

export const STAGE_KEYS: Record<string, TranslationKeys> = {
  queued: 'com_tspi_knowledge_stage_queued',
  processing: 'com_tspi_knowledge_stage_processing',
  review: 'com_tspi_knowledge_stage_review',
  published: 'com_tspi_knowledge_stage_published',
  rejected: 'com_tspi_knowledge_stage_rejected',
  failed: 'com_tspi_knowledge_stage_failed',
  retired: 'com_tspi_knowledge_stage_retired',
  deleted: 'com_tspi_knowledge_stage_deleted',
};

const KIND_KEYS: Record<string, TranslationKeys> = {
  research: 'com_tspi_knowledge_kind_research',
  guideline: 'com_tspi_knowledge_kind_guideline',
  module: 'com_tspi_knowledge_kind_module',
  product: 'com_tspi_knowledge_kind_product',
  safety: 'com_tspi_knowledge_kind_safety',
  dosing: 'com_tspi_knowledge_kind_dosing',
  faq: 'com_tspi_knowledge_kind_faq',
};

export const kindKey = (kind: string): TranslationKeys =>
  KIND_KEYS[kind] ?? 'com_tspi_knowledge_kind_doc';

/** What to tell an uploader whose file TSPI already has. */
export const DUPLICATE_KEYS: Record<TTspiDuplicateState, TranslationKeys> = {
  published: 'com_tspi_knowledge_duplicate',
  waiting: 'com_tspi_knowledge_duplicate_waiting',
  rejected: 'com_tspi_knowledge_duplicate_rejected',
};

const REVIEW_ERRORS: Record<string, TranslationKeys> = {
  exact_duplicate: 'com_tspi_knowledge_error_exact',
  duplicate_since: 'com_tspi_knowledge_error_since',
  not_replaceable: 'com_tspi_knowledge_error_curated',
  phi_ack_required: 'com_tspi_knowledge_error_phi',
  new_version_of_invalid: 'com_tspi_knowledge_error_version',
  duplicate_reason_required: 'com_tspi_knowledge_error_reason',
  duplicate_decision_required: 'com_tspi_knowledge_error_decision',
  FORBIDDEN: 'com_tspi_knowledge_error_forbidden',
  NOT_FOUND: 'com_tspi_knowledge_error_changed',
  WORKFLOW_CONFLICT: 'com_tspi_knowledge_error_changed',
  CONFIRMATION_INVALID: 'com_tspi_knowledge_error_changed',
  CONFIRMATION_EXPIRED: 'com_tspi_knowledge_error_expired',
};

/** The message for a failed review, delete or re-review request. */
export const reviewErrorKey = (error: unknown): TranslationKeys => {
  const known = REVIEW_ERRORS[tspiProblemCode(error) ?? ''];
  if (known) {
    return known;
  }
  const upload = tspiUploadErrorKey(error);
  return upload === 'com_ui_tspi_upload_error' ? 'com_tspi_knowledge_error_generic' : upload;
};
