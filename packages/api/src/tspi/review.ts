/**
 * The knowledge page's review queue and the uploader's own actions (M15).
 *
 * These calls carry no conversation: they are not about a patient or a chat. The Brain decides who
 * may do what (knowledge reviewers; an uploader for their own waiting or rejected document). A
 * publish or reject decision is still two steps: the Brain prepares it, with a summary and warnings
 * it wrote itself, and applies it only when the reviewer confirms exactly that one.
 */
import type {
  TTspiKnowledgeQueue,
  TTspiPendingReview,
  TTspiKnowledgeReview,
  TTspiKnowledgePreview,
  TTspiKnowledgeSimilar,
  TTspiKnowledgeQueueItem,
} from 'librechat-data-provider';
import type {
  TspiBrainClient,
  TspiBrainSimilar,
  TspiConfirmation,
  TspiBrainKnowledgeSource,
} from './brainClient';
import type { TspiTokenUser } from '../auth/tspiMcpToken';
import type { TspiActionDeps } from './actions';
import { EVIDENCE_LEVELS, oneOf, optionalText, toKnowledgeItem } from './upload';
import { TspiBrainError } from './brainClient';
import { brainFor } from './actions';

const MAX_TEXT = 2000;
const REVIEW_DECISIONS = new Set(['approve', 'reject']);
const DUPLICATE_DECISIONS = new Set(['new_version', 'keep_both']);
const PROPOSAL_DECISIONS = new Set(['accepted', 'rejected']);

/** A request body, unchecked. */
export type TspiKnowledgeInput<K extends string> = { [key in K]?: unknown };

export type TspiKnowledgeReviewInput = TspiKnowledgeInput<keyof TTspiKnowledgeReview>;

const invalid = (message: string): TspiBrainError => new TspiBrainError('invalid', 400, message);

const brain = (user: TspiTokenUser, deps: TspiActionDeps): Promise<TspiBrainClient> =>
  brainFor(user, undefined, deps, { optionalConversation: true });

const toSimilar = (m: TspiBrainSimilar): TTspiKnowledgeSimilar => ({
  sourceId: m.source_id,
  title: m.title,
  version: m.version,
  collection: m.collection,
  status: m.status,
  relation: m.relation,
  sameDoi: m.same_doi === true,
  overlap: m.overlap ?? 0,
  replaceable: m.replaceable === true,
});

function toQueueItem(
  s: TspiBrainKnowledgeSource,
  similar: TspiBrainSimilar[] = s.similar ?? [],
): TTspiKnowledgeQueueItem {
  const item = toKnowledgeItem(s);
  return {
    ...item,
    uploader: s.uploader ?? null,
    evidenceLevel: s.evidence_level ?? 'unrated',
    passages: s.chunks ?? 0,
    notes: s.notes ?? null,
    citation: s.citation ?? {},
    findings: (s.quality ?? []).map((q) => ({
      issue: q.issue ?? 'other',
      detail: [q.code, q.detail].filter(Boolean).join(': '),
    })),
    similar: similar.map(toSimilar),
    error: item.stage === 'failed' ? (s.job?.error ?? null) : null,
  };
}

export async function getTspiKnowledgeQueue(
  user: TspiTokenUser,
  deps: TspiActionDeps,
): Promise<TTspiKnowledgeQueue> {
  const queue = await (await brain(user, deps)).getKnowledgeQueue();
  return {
    documents: (queue.documents ?? []).map((s) => toQueueItem(s)),
    proposals: (queue.proposals ?? []).map((p) => ({
      id: p.id,
      target: p.target ?? '',
      proposal: p.proposal ?? '',
      createdAt: p.created_at ?? null,
    })),
  };
}

export async function previewTspiKnowledge(
  user: TspiTokenUser,
  sourceId: string,
  deps: TspiActionDeps,
): Promise<TTspiKnowledgePreview> {
  const view = await (await brain(user, deps)).previewKnowledge(sourceId);
  return {
    document: toQueueItem(view.source, view.similar),
    read: {
      passages: view.read?.chunks ?? 0,
      pages: view.read?.pages_indexed ?? 0,
      ocrPages: view.read?.ocr_pages ?? 0,
      skippedPages: view.read?.scanned_pages_skipped ?? 0,
      embeddingHeld: view.read?.embedding_held === true,
    },
    samples: (view.samples ?? []).map((s) => ({
      page: s.page ?? null,
      section: s.section ?? null,
      text: s.text,
    })),
    concepts: view.concepts ?? [],
    impact: (view.retrieval_preview ?? []).map((x) => ({
      query: x.query,
      entersAt: x.enters_at ?? null,
      pushedOut: (x.pushed_out ?? []).map((o) => o.title ?? '').filter(Boolean),
    })),
  };
}

/** Prepares a decision. A rejection needs a reason: the uploader sees it. */
export async function reviewTspiKnowledge(
  user: TspiTokenUser,
  sourceId: string,
  input: TspiKnowledgeReviewInput,
  deps: TspiActionDeps,
): Promise<TTspiPendingReview> {
  const decision = oneOf(input.decision, REVIEW_DECISIONS, 'decision');
  if (decision !== 'approve' && decision !== 'reject') {
    throw invalid('Invalid decision');
  }
  const reason = optionalText(input.reason, MAX_TEXT, 'reason');
  if (decision === 'reject' && !reason) {
    throw invalid('A reason is required');
  }
  const approve = decision === 'approve';
  const duplicate = oneOf(input.duplicateDecision, DUPLICATE_DECISIONS, 'duplicate decision');
  const newVersionOf = optionalText(input.newVersionOf, 64, 'document');
  const level = oneOf(input.evidenceLevel, EVIDENCE_LEVELS, 'evidence level');
  const { confirmation } = await (
    await brain(user, deps)
  ).reviewKnowledge(sourceId, {
    decision,
    ...(reason ? { reason } : {}),
    ...(approve && level ? { evidence_level: level } : {}),
    ...(approve && input.acknowledgePhi === true ? { acknowledge_phi: true } : {}),
    ...(approve && (duplicate === 'new_version' || duplicate === 'keep_both')
      ? { duplicate_decision: duplicate }
      : {}),
    ...(approve && duplicate === 'new_version' && newVersionOf
      ? { new_version_of: newVersionOf }
      : {}),
  });
  return {
    confirmationId: confirmation.confirmation_id,
    payloadSha256: confirmation.payload_sha256 ?? '',
    summary: confirmation.summary,
    warnings: confirmation.warnings ?? [],
  };
}

/** The reviewer's Confirm or Cancel on a decision prepared on the knowledge page. */
export async function decideTspiKnowledgeReview(
  user: TspiTokenUser,
  confirmationId: string,
  input: TspiKnowledgeInput<'decision' | 'payloadSha256'>,
  deps: TspiActionDeps,
): Promise<TspiConfirmation> {
  const { decision, payloadSha256 } = input;
  if ((decision !== 'confirm' && decision !== 'cancel') || typeof payloadSha256 !== 'string') {
    throw invalid('Invalid confirmation');
  }
  return (await brain(user, deps)).decideConfirmation(confirmationId, decision, payloadSha256);
}

export async function requestTspiKnowledgeReview(
  user: TspiTokenUser,
  sourceId: string,
  input: TspiKnowledgeInput<'note'>,
  deps: TspiActionDeps,
): Promise<{ id: string; stage: string }> {
  const note = optionalText(input.note, MAX_TEXT, 'note');
  if (!note) {
    throw invalid('A note is required');
  }
  const source = await (await brain(user, deps)).requestKnowledgeReview(sourceId, note);
  return { id: source.id, stage: source.stage ?? 'queued' };
}

export async function reindexTspiKnowledge(
  user: TspiTokenUser,
  sourceId: string,
  deps: TspiActionDeps,
): Promise<{ id: string }> {
  await (await brain(user, deps)).reindexKnowledge(sourceId);
  return { id: sourceId };
}

export async function deleteTspiKnowledge(
  user: TspiTokenUser,
  sourceId: string,
  deps: TspiActionDeps,
): Promise<{ id: string; stage: string }> {
  const source = await (await brain(user, deps)).deleteKnowledge(sourceId);
  return { id: source.id, stage: source.stage ?? 'deleted' };
}

export async function decideTspiKnowledgeProposal(
  user: TspiTokenUser,
  proposalId: string,
  input: TspiKnowledgeInput<'decision' | 'note'>,
  deps: TspiActionDeps,
): Promise<{ id: string; status: string }> {
  const decision = oneOf(input.decision, PROPOSAL_DECISIONS, 'decision');
  if (decision !== 'accepted' && decision !== 'rejected') {
    throw invalid('Invalid decision');
  }
  const note = optionalText(input.note, MAX_TEXT, 'note');
  const row = await (await brain(user, deps)).decideKnowledgeProposal(proposalId, decision, note);
  return { id: row.id, status: row.status ?? decision };
}
