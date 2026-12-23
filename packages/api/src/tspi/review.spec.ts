import { generateKeyPairSync } from 'crypto';
import type { TspiActionDeps } from './actions';
import {
  deleteTspiKnowledge,
  reviewTspiKnowledge,
  previewTspiKnowledge,
  getTspiKnowledgeQueue,
  decideTspiKnowledgeReview,
  requestTspiKnowledgeReview,
  decideTspiKnowledgeProposal,
} from './review';
import { resetTspiMcpTokenCache } from '../auth/tspiMcpToken';
import { createTspiBrainClient } from './brainClient';
import { tspiActionError } from './actions';

const { privateKey } = generateKeyPairSync('ed25519');
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const user = { id: '66a1b2c3d4e5f60718293a4b', tspiRole: 'reviewer' };
const SHA = 'a'.repeat(64);

interface Sent {
  method: string;
  url: string;
  claims: Record<string, unknown>;
  body: unknown;
}

function fakeBrain(status: number, response: unknown) {
  const sent: Sent[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    const token = (init.headers as Record<string, string>).Authorization.replace('Bearer ', '');
    sent.push({
      method: init.method ?? 'GET',
      url,
      claims: JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()),
      body: init.body ? JSON.parse(init.body as string) : undefined,
    });
    return new Response(JSON.stringify(response), { status });
  }) as unknown as typeof fetch;
  const deps: TspiActionDeps = {
    ownsConversation: async () => false,
    brain: (u, cnv) =>
      createTspiBrainClient(u, { baseUrl: 'https://brain.test', conversationId: cnv, fetch: impl }),
  };
  return { sent, deps };
}

const SIMILAR = {
  source_id: 's-0',
  title: 'First edition',
  version: 1,
  kind: 'research',
  collection: 'approved',
  status: 'published',
  relation: 'near',
  same_doi: false,
  overlap: 0.9,
  replaceable: true,
};
const SOURCE = {
  id: 's-1',
  title: 'Formula K',
  kind: 'module',
  version: 1,
  collection: 'pending',
  stage: 'review',
  uploader: 'Dr Lee',
  evidence_level: 'unrated',
  chunks: 4,
  citation: { doi: '10.1/x' },
  quality: [{ issue: 'unknown', code: 'A0', detail: 'not a 39-axis code' }],
  similar: [SIMILAR],
  storage_key: 'never-shown',
};
const PENDING = {
  status: 'pending_confirmation',
  confirmation: {
    confirmation_id: 'c-1',
    status: 'pending',
    summary: "Publish 'Formula K'",
    warnings: ['Once published, clinical answers can cite this document.'],
    payload_sha256: SHA,
  },
};

beforeEach(() => {
  process.env.TSPI_MCP_JWT_PRIVATE_KEY_BASE64 = Buffer.from(PEM).toString('base64');
  delete process.env.TSPI_MCP_JWT_AUDIENCE;
  delete process.env.TSPI_BRAIN_JWT_AUDIENCE;
  resetTspiMcpTokenCache();
});

describe('getTspiKnowledgeQueue', () => {
  it('asks the Brain as the reviewer, outside any chat, and keeps storage details back', async () => {
    const { sent, deps } = fakeBrain(200, {
      documents: [SOURCE, { ...SOURCE, id: 's-2', stage: 'failed', job: { error: 'No text' } }],
      proposals: [{ id: 'p-1', target: 'H-003', proposal: 'Remap', created_at: null }],
    });
    const queue = await getTspiKnowledgeQueue(user, deps);
    expect(sent[0].url).toBe('https://brain.test/api/v2/knowledge/review-queue');
    expect(sent[0].claims.aud).toBe('tspi-api');
    expect(sent[0].claims.cnv).toBeUndefined();
    expect(queue.documents[0]).toMatchObject({
      id: 's-1',
      uploader: 'Dr Lee',
      passages: 4,
      findings: [{ issue: 'unknown', detail: 'A0: not a 39-axis code' }],
      similar: [{ sourceId: 's-0', relation: 'near', overlap: 0.9, replaceable: true }],
      error: null,
    });
    expect(queue.documents[1].error).toBe('No text');
    expect(queue.proposals).toEqual([
      { id: 'p-1', target: 'H-003', proposal: 'Remap', createdAt: null },
    ]);
    expect(JSON.stringify(queue)).not.toContain('never-shown');
  });
});

describe('previewTspiKnowledge', () => {
  it('uses the live duplicates of the preview', async () => {
    const { deps } = fakeBrain(200, {
      source: { ...SOURCE, similar: undefined },
      similar: [SIMILAR],
      read: { chunks: 4, pages_indexed: 2, ocr_pages: 1 },
      samples: [{ page: 1, text: 'Formula K supports A17' }],
      retrieval_preview: [{ query: 'Formula K', enters_at: 1, pushed_out: [{ title: 'Old' }] }],
    });
    const view = await previewTspiKnowledge(user, 's-1', deps);
    expect(view.document.similar).toHaveLength(1);
    expect(view.read).toEqual({
      passages: 4,
      pages: 2,
      ocrPages: 1,
      skippedPages: 0,
      embeddingHeld: false,
    });
    expect(view.impact).toEqual([{ query: 'Formula K', entersAt: 1, pushedOut: ['Old'] }]);
  });

  it('refuses an id that is not one', async () => {
    const { sent, deps } = fakeBrain(200, {});
    await expect(previewTspiKnowledge(user, '../me', deps)).rejects.toMatchObject({ status: 400 });
    expect(sent).toHaveLength(0);
  });
});

describe('reviewTspiKnowledge', () => {
  it('sends a new-version decision and returns what the reviewer must confirm', async () => {
    const { sent, deps } = fakeBrain(202, PENDING);
    const pending = await reviewTspiKnowledge(
      user,
      's-1',
      {
        decision: 'approve',
        evidenceLevel: 'reference',
        acknowledgePhi: true,
        duplicateDecision: 'new_version',
        newVersionOf: 's-0',
      },
      deps,
    );
    expect(sent[0].url).toBe('https://brain.test/api/v2/knowledge/documents/s-1/review');
    expect(sent[0].body).toEqual({
      decision: 'approve',
      evidence_level: 'reference',
      acknowledge_phi: true,
      duplicate_decision: 'new_version',
      new_version_of: 's-0',
    });
    expect(pending).toEqual({
      confirmationId: 'c-1',
      payloadSha256: SHA,
      summary: "Publish 'Formula K'",
      warnings: ['Once published, clinical answers can cite this document.'],
    });
  });

  it('needs a reason to reject, and sends nothing meant for publishing', async () => {
    const { sent, deps } = fakeBrain(202, PENDING);
    await expect(
      reviewTspiKnowledge(user, 's-1', { decision: 'reject', reason: ' ' }, deps),
    ).rejects.toMatchObject({ status: 400 });
    await reviewTspiKnowledge(
      user,
      's-1',
      { decision: 'reject', reason: 'No source', acknowledgePhi: true, evidenceLevel: 'official' },
      deps,
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ decision: 'reject', reason: 'No source' });
  });

  it.each([{ decision: 'publish' }, { decision: 'approve', evidenceLevel: 'best' }, {}])(
    'refuses %j',
    async (input) => {
      const { sent, deps } = fakeBrain(202, PENDING);
      await expect(reviewTspiKnowledge(user, 's-1', input, deps)).rejects.toMatchObject({
        status: 400,
      });
      expect(sent).toHaveLength(0);
    },
  );

  it.each([
    [422, 'VALIDATION_FAILED', 'duplicate_decision_required', 'duplicate_decision_required'],
    [409, 'WORKFLOW_CONFLICT', 'exact_duplicate', 'exact_duplicate'],
    [422, 'VALIDATION_FAILED', 'something_new', 'VALIDATION_FAILED'],
    [403, 'FORBIDDEN', undefined, 'FORBIDDEN'],
  ])('maps a %i refusal to a code the page explains', async (status, code, error, expected) => {
    const { deps } = fakeBrain(status, { code, error, detail: 'x' });
    const failure = await reviewTspiKnowledge(user, 's-1', { decision: 'approve' }, deps).catch(
      (e: unknown) => e,
    );
    expect(tspiActionError(failure)).toEqual({ status, body: { error: expected } });
  });
});

describe('decideTspiKnowledgeReview', () => {
  it('confirms exactly the decision that was shown', async () => {
    const { sent, deps } = fakeBrain(200, { status: 'confirmed' });
    await decideTspiKnowledgeReview(user, 'c-1', { decision: 'confirm', payloadSha256: SHA }, deps);
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: 'https://brain.test/api/v2/confirmations/c-1',
      body: { decision: 'confirm', payload_sha256: SHA },
    });
    await expect(
      decideTspiKnowledgeReview(user, 'c-1', { decision: 'confirm' }, deps),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('uploader and proposal actions', () => {
  it('sends a rejected document back with a note', async () => {
    const { sent, deps } = fakeBrain(202, { ...SOURCE, stage: 'queued' });
    await expect(requestTspiKnowledgeReview(user, 's-1', {}, deps)).rejects.toMatchObject({
      status: 400,
    });
    expect(await requestTspiKnowledgeReview(user, 's-1', { note: 'Source added' }, deps)).toEqual({
      id: 's-1',
      stage: 'queued',
    });
    expect(sent[0].body).toEqual({ note: 'Source added' });
  });

  it('deletes a document', async () => {
    const { sent, deps } = fakeBrain(200, { ...SOURCE, stage: 'deleted' });
    expect(await deleteTspiKnowledge(user, 's-1', deps)).toEqual({ id: 's-1', stage: 'deleted' });
    expect(sent[0].method).toBe('DELETE');
  });

  it('records a proposal decision', async () => {
    const { sent, deps } = fakeBrain(200, { id: 'p-1', status: 'accepted' });
    await decideTspiKnowledgeProposal(user, 'p-1', { decision: 'accepted', note: 'ok' }, deps);
    expect(sent[0].url).toBe('https://brain.test/api/v2/knowledge/proposals/p-1/decision');
    await expect(
      decideTspiKnowledgeProposal(user, 'p-1', { decision: 'maybe' }, deps),
    ).rejects.toMatchObject({ status: 400 });
  });
});
