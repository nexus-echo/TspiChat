import { QueryKeys, dataService } from 'librechat-data-provider';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  TTspiKnowledgeItem,
  TTspiPendingReview,
  TTspiUploadReceipt,
  TTspiKnowledgeQueue,
  TTspiKnowledgeReview,
  TTspiKnowledgePreview,
} from 'librechat-data-provider';
import type { QueryObserverResult, UseMutationResult } from '@tanstack/react-query';

type TMyKnowledge = { items: TTspiKnowledgeItem[] };

const IN_PROGRESS = new Set(['queued', 'processing']);
const POLL_MS = 5000;

/** The user's own knowledge uploads; polls while one is still being read. */
export const useTspiMyKnowledgeQuery = (enabled = true): QueryObserverResult<TMyKnowledge> =>
  useQuery<TMyKnowledge>([QueryKeys.tspiMyKnowledge], dataService.getTspiMyKnowledge, {
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (data) =>
      data?.items.some((item) => IN_PROGRESS.has(item.stage)) ? POLL_MS : false,
  });

/** Knowledge reviewers: what waits for a decision. Shared by every reviewer, so it refetches on focus. */
export const useTspiKnowledgeQueueQuery = (
  enabled = true,
): QueryObserverResult<TTspiKnowledgeQueue> =>
  useQuery<TTspiKnowledgeQueue>([QueryKeys.tspiKnowledgeQueue], dataService.getTspiKnowledgeQueue, {
    enabled,
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: (data) =>
      data?.documents.some((item) => IN_PROGRESS.has(item.stage)) ? POLL_MS : false,
  });

/** Always fresh: what a document duplicates can change while the queue is open. */
export const useTspiKnowledgePreviewQuery = (
  sourceId: string,
): QueryObserverResult<TTspiKnowledgePreview> =>
  useQuery<TTspiKnowledgePreview>(
    [QueryKeys.tspiKnowledgePreview, sourceId],
    () => dataService.getTspiKnowledgePreview(sourceId),
    { retry: false, cacheTime: 0, refetchOnWindowFocus: false },
  );

/** Every change to a document can move it in the uploader's list and in the review queue. */
function useRefreshKnowledge() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries([QueryKeys.tspiMyKnowledge]);
    queryClient.invalidateQueries([QueryKeys.tspiKnowledgeQueue]);
  };
}

/** Upload one knowledge document from the knowledge page, then refresh the list. */
export const useUploadTspiKnowledgeMutation = (): UseMutationResult<
  TTspiUploadReceipt,
  unknown,
  FormData
> => {
  const refresh = useRefreshKnowledge();
  return useMutation<TTspiUploadReceipt, unknown, FormData>(
    (form) => dataService.uploadTspiKnowledge(form),
    { onSuccess: refresh },
  );
};

/** Prepares a publish or reject decision; `useDecideTspiKnowledgeReviewMutation` applies it. */
export const useReviewTspiKnowledgeMutation = (): UseMutationResult<
  TTspiPendingReview,
  unknown,
  { sourceId: string; review: TTspiKnowledgeReview }
> =>
  useMutation(({ sourceId, review }: { sourceId: string; review: TTspiKnowledgeReview }) =>
    dataService.reviewTspiKnowledge(sourceId, review),
  );

export const useDecideTspiKnowledgeReviewMutation = (): UseMutationResult<
  { status: string },
  unknown,
  { pending: TTspiPendingReview; decision: 'confirm' | 'cancel' }
> => {
  const refresh = useRefreshKnowledge();
  return useMutation(
    ({ pending, decision }: { pending: TTspiPendingReview; decision: 'confirm' | 'cancel' }) =>
      dataService.decideTspiKnowledgeReview(pending.confirmationId, {
        decision,
        payloadSha256: pending.payloadSha256,
      }),
    { onSettled: refresh },
  );
};

export const useRequestTspiKnowledgeReviewMutation = (): UseMutationResult<
  { id: string; stage: string },
  unknown,
  { sourceId: string; note: string }
> => {
  const refresh = useRefreshKnowledge();
  return useMutation(
    ({ sourceId, note }: { sourceId: string; note: string }) =>
      dataService.requestTspiKnowledgeReview(sourceId, { note }),
    { onSettled: refresh },
  );
};

export const useReindexTspiKnowledgeMutation = (): UseMutationResult<
  { id: string },
  unknown,
  string
> => {
  const refresh = useRefreshKnowledge();
  return useMutation((sourceId: string) => dataService.reindexTspiKnowledge(sourceId), {
    onSettled: refresh,
  });
};

export const useDeleteTspiKnowledgeMutation = (): UseMutationResult<
  { id: string; stage: string },
  unknown,
  string
> => {
  const refresh = useRefreshKnowledge();
  return useMutation((sourceId: string) => dataService.deleteTspiKnowledge(sourceId), {
    onSettled: refresh,
  });
};

export const useDecideTspiKnowledgeProposalMutation = (): UseMutationResult<
  { id: string; status: string },
  unknown,
  { proposalId: string; decision: 'accepted' | 'rejected'; note?: string }
> => {
  const refresh = useRefreshKnowledge();
  return useMutation(
    ({
      proposalId,
      decision,
      note,
    }: {
      proposalId: string;
      decision: 'accepted' | 'rejected';
      note?: string;
    }) => dataService.decideTspiKnowledgeProposal(proposalId, { decision, note }),
    { onSettled: refresh },
  );
};
