import { ToastContext } from '@librechat/client';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import type {
  TTspiKnowledgeQueue,
  TTspiKnowledgePreview,
  TTspiKnowledgeSimilar,
  TTspiKnowledgeQueueItem,
} from 'librechat-data-provider';
import type { ReactNode } from 'react';
import ReviewQueue from '../ReviewQueue';

let mockQueue: { data?: TTspiKnowledgeQueue; isLoading: boolean; error?: unknown };
let mockPreview: TTspiKnowledgePreview;
const mockReview = jest.fn();
const mockDecide = jest.fn();
const mockDelete = jest.fn();
const mockReindex = jest.fn();
const mockProposal = jest.fn();
const mockRefetch = jest.fn();
const mockShowToast = jest.fn();

jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }),
}));

jest.mock('~/data-provider', () => ({
  useTspiKnowledgeQueueQuery: () => ({ ...mockQueue, refetch: mockRefetch }),
  useTspiKnowledgePreviewQuery: () => ({
    data: mockPreview,
    isLoading: false,
    refetch: mockRefetch,
  }),
  useReviewTspiKnowledgeMutation: () => ({ mutate: mockReview, isLoading: false }),
  useDecideTspiKnowledgeReviewMutation: () => ({ mutate: mockDecide, isLoading: false }),
  useDeleteTspiKnowledgeMutation: () => ({ mutate: mockDelete, isLoading: false }),
  useReindexTspiKnowledgeMutation: () => ({ mutate: mockReindex, isLoading: false }),
  useDecideTspiKnowledgeProposalMutation: () => ({ mutate: mockProposal, isLoading: false }),
}));

const Wrapper = ({ children }: { children: ReactNode }) => (
  <ToastContext.Provider value={{ showToast: mockShowToast }}>{children}</ToastContext.Provider>
);

const similar = (over: Partial<TTspiKnowledgeSimilar> = {}): TTspiKnowledgeSimilar => ({
  sourceId: 's-0',
  title: 'First edition',
  version: 1,
  collection: 'approved',
  status: 'published',
  relation: 'near',
  sameDoi: false,
  overlap: 0.9,
  replaceable: true,
  ...over,
});

const doc = (over: Partial<TTspiKnowledgeQueueItem> = {}): TTspiKnowledgeQueueItem => ({
  id: 's-1',
  title: 'Formula K',
  kind: 'research',
  version: 1,
  collection: 'pending',
  stage: 'review',
  needsPhiAck: false,
  reviewReason: null,
  createdAt: '2026-12-22T05:50:44Z',
  uploader: 'Dr Lee',
  evidenceLevel: 'unrated',
  passages: 4,
  notes: null,
  citation: {},
  findings: [],
  similar: [],
  error: null,
  ...over,
});

const PENDING = {
  confirmationId: 'c-1',
  payloadSha256: 'a',
  summary: "Publish 'Formula K'",
  warnings: ['Can be cited once published.'],
};

function show(item: TTspiKnowledgeQueueItem, proposals: TTspiKnowledgeQueue['proposals'] = []) {
  mockQueue = { data: { documents: [item], proposals }, isLoading: false };
  mockPreview = {
    document: item,
    read: { passages: 4, pages: 2, ocrPages: 0, skippedPages: 0, embeddingHeld: false },
    samples: [{ page: 1, section: null, text: 'Formula K supports A17' }],
    concepts: [],
    impact: [],
  };
  render(<ReviewQueue />, { wrapper: Wrapper });
  return userEvent.setup();
}

async function openReview(item: TTspiKnowledgeQueueItem) {
  const user = show(item);
  await user.click(screen.getByRole('button', { name: 'com_tspi_knowledge_review_item' }));
  const dialog = await screen.findByRole('dialog');
  return { user, dialog, button: (name: string) => within(dialog).getByRole('button', { name }) };
}

const sentReview = () => mockReview.mock.calls[0][0].review;

beforeEach(() =>
  [
    mockReview,
    mockDecide,
    mockDelete,
    mockReindex,
    mockProposal,
    mockRefetch,
    mockShowToast,
  ].forEach((mock) => mock.mockReset()),
);

describe('ReviewQueue', () => {
  it('shows an empty queue, and an error with a retry', async () => {
    mockQueue = { data: { documents: [], proposals: [] }, isLoading: false };
    const view = render(<ReviewQueue />, { wrapper: Wrapper });
    expect(screen.getByText('com_tspi_knowledge_queue_empty')).toBeInTheDocument();
    view.unmount();
    mockQueue = {
      isLoading: false,
      error: { response: { status: 403, data: { error: 'FORBIDDEN' } } },
    };
    render(<ReviewQueue />, { wrapper: Wrapper });
    expect(screen.getByText('com_tspi_knowledge_error_forbidden')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(mockRefetch).toHaveBeenCalled();
  });

  it('flags likely copies, and offers no review while a document is still being read', () => {
    show(doc({ similar: [similar()], stage: 'processing' }));
    expect(screen.getByText('com_tspi_knowledge_tag_duplicate')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /review_item|delete_item/ })).toBeNull();
  });

  it('can only re-read or delete a document that could not be read', async () => {
    const user = show(doc({ stage: 'failed', error: 'no readable text' }));
    expect(screen.getByText('no readable text')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'com_tspi_knowledge_review_item' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'com_tspi_knowledge_reindex_item' }));
    expect(mockReindex.mock.calls[0][0]).toBe('s-1');
    await user.click(screen.getByRole('button', { name: 'com_tspi_knowledge_delete_item' }));
    expect(mockDelete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'com_ui_delete' }));
    expect(mockDelete.mock.calls[0][0]).toBe('s-1');
  });

  it('decides a proposal with a reason', async () => {
    const user = show(doc(), [{ id: 'p-1', target: 'H-003', proposal: 'Remap', createdAt: null }]);
    await user.click(screen.getByRole('button', { name: 'com_tspi_knowledge_accept_item' }));
    await user.type(screen.getByLabelText('com_tspi_knowledge_reason'), 'Agreed');
    await user.click(screen.getByRole('button', { name: 'com_tspi_knowledge_accept' }));
    expect(mockProposal.mock.calls[0][0]).toEqual({
      proposalId: 'p-1',
      decision: 'accepted',
      note: 'Agreed',
    });
  });
});

describe('ReviewDialog', () => {
  it('publishes only after the summary is confirmed', async () => {
    mockReview.mockImplementation((_input, { onSuccess }) => onSuccess(PENDING));
    const { user, dialog, button } = await openReview(doc());
    await user.click(button('com_tspi_knowledge_publish'));
    expect(sentReview()).toMatchObject({ decision: 'approve', evidenceLevel: 'unrated' });
    expect(within(dialog).getByText(PENDING.summary)).toBeInTheDocument();
    expect(within(dialog).getByText(PENDING.warnings[0])).toBeInTheDocument();
    expect(mockDecide).not.toHaveBeenCalled();
    await user.click(button('com_ui_confirm'));
    expect(mockDecide.mock.calls[0][0]).toEqual({ pending: PENDING, decision: 'confirm' });
  });

  it('cancels the prepared decision when the reviewer goes back', async () => {
    mockReview.mockImplementation((_input, { onSuccess }) => onSuccess(PENDING));
    const { user, button } = await openReview(doc());
    await user.click(button('com_tspi_knowledge_publish'));
    await user.click(button('com_ui_back'));
    expect(mockDecide.mock.calls[0][0]).toEqual({ pending: PENDING, decision: 'cancel' });
    expect(button('com_tspi_knowledge_publish')).toBeInTheDocument();
  });

  it('needs a reason to reject', async () => {
    const { user, dialog, button } = await openReview(doc());
    expect(button('com_tspi_knowledge_reject')).toBeDisabled();
    await user.type(within(dialog).getByLabelText('com_tspi_knowledge_reason'), 'No source');
    await user.click(button('com_tspi_knowledge_reject'));
    expect(sentReview()).toEqual({ decision: 'reject', reason: 'No source' });
  });

  it('asks what to do about a near copy before publishing', async () => {
    const { user, dialog, button } = await openReview(doc({ similar: [similar()] }));
    expect(button('com_tspi_knowledge_publish')).toBeDisabled();
    await user.click(within(dialog).getByLabelText('com_tspi_knowledge_keep_both'));
    expect(button('com_tspi_knowledge_publish')).toBeDisabled();
    await user.click(within(dialog).getByLabelText('com_tspi_knowledge_new_version_of'));
    await user.click(button('com_tspi_knowledge_publish'));
    expect(sentReview()).toMatchObject({ duplicateDecision: 'new_version', newVersionOf: 's-0' });
  });

  it('does not offer to replace a curated document, but can keep both with a reason', async () => {
    const { user, dialog, button } = await openReview(
      doc({ similar: [similar({ replaceable: false })] }),
    );
    expect(within(dialog).queryByLabelText('com_tspi_knowledge_new_version_of')).toBeNull();
    await user.click(within(dialog).getByLabelText('com_tspi_knowledge_keep_both'));
    await user.type(within(dialog).getByLabelText('com_tspi_knowledge_reason'), 'Newer data');
    await user.click(button('com_tspi_knowledge_publish'));
    expect(sentReview()).toMatchObject({ duplicateDecision: 'keep_both', reason: 'Newer data' });
    expect(sentReview().newVersionOf).toBeUndefined();
  });

  it('never publishes the same file twice', async () => {
    const { dialog, button } = await openReview(doc({ similar: [similar({ relation: 'exact' })] }));
    expect(within(dialog).getByText('com_tspi_knowledge_error_exact')).toBeInTheDocument();
    expect(button('com_tspi_knowledge_publish')).toBeDisabled();
  });

  it('asks for nothing about a copy that is only waiting, or that shares a title', async () => {
    const { button } = await openReview(
      doc({ similar: [similar({ status: 'in_review' }), similar({ relation: 'title' })] }),
    );
    expect(button('com_tspi_knowledge_publish')).toBeEnabled();
  });

  it('needs the patient-detail pages checked', async () => {
    const { user, dialog, button } = await openReview(doc({ needsPhiAck: true }));
    expect(button('com_tspi_knowledge_publish')).toBeDisabled();
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(button('com_tspi_knowledge_publish'));
    expect(sentReview().acknowledgePhi).toBe(true);
  });

  it('checks the document again when the Brain refuses', async () => {
    mockReview.mockImplementation((_input, { onError }) =>
      onError({ response: { status: 409, data: { error: 'duplicate_since' } } }),
    );
    const { user, button } = await openReview(doc());
    await user.click(button('com_tspi_knowledge_publish'));
    expect(mockRefetch).toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_tspi_knowledge_error_since',
      status: 'error',
    });
  });
});
