import { useState } from 'react';
import { Inbox, RefreshCw } from 'lucide-react';
import { Tag, Button, Spinner, EmptyState, useToastContext } from '@librechat/client';
import type { TTspiKnowledgeProposal, TTspiKnowledgeQueueItem } from 'librechat-data-provider';
import {
  useTspiKnowledgeQueueQuery,
  useDeleteTspiKnowledgeMutation,
  useReindexTspiKnowledgeMutation,
  useDecideTspiKnowledgeProposalMutation,
} from '~/data-provider';
import { STAGE_KEYS, kindKey, reviewErrorKey } from './labels';
import ReviewDialog from './ReviewDialog';
import ActionDialog from './ActionDialog';
import { useLocalize } from '~/hooks';
import Notice from './Notice';

const shortDate = (value: string | null): string =>
  value ? new Date(value).toLocaleDateString() : '';

function QueueRow({
  item,
  busy,
  onReview,
  onReindex,
  onDelete,
}: {
  item: TTspiKnowledgeQueueItem;
  busy: boolean;
  onReview: () => void;
  onReindex: () => void;
  onDelete: () => void;
}) {
  const localize = useLocalize();
  const stageKey = STAGE_KEYS[item.stage];
  const settled = item.stage === 'review' || item.stage === 'failed';
  const copy = item.similar.some((m) => m.relation !== 'title');
  const details = [
    localize(kindKey(item.kind)),
    localize('com_tspi_knowledge_version', { 0: String(item.version) }),
    item.uploader && localize('com_tspi_knowledge_uploaded_by', { name: item.uploader }),
    shortDate(item.createdAt),
  ].filter(Boolean);
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border-light p-4 text-sm md:flex-row md:items-center">
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium text-text-primary">{item.title}</p>
        <p className="text-xs text-text-secondary">{details.join(' · ')}</p>
        {item.error && <p className="mt-1 text-xs text-text-destructive">{item.error}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <Tag
            variant={item.stage === 'failed' ? 'error' : 'info'}
            label={stageKey ? localize(stageKey) : item.stage}
          />
          {item.collection === 'external' && (
            <Tag variant="neutral" label={localize('com_tspi_knowledge_collection_external')} />
          )}
          {copy && <Tag variant="warning" label={localize('com_tspi_knowledge_tag_duplicate')} />}
          {item.needsPhiAck && (
            <Tag variant="warning" label={localize('com_tspi_knowledge_tag_phi')} />
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {item.stage === 'review' && (
          <Button
            size="sm"
            variant="submit"
            aria-label={localize('com_tspi_knowledge_review_item', { title: item.title })}
            onClick={onReview}
          >
            {localize('com_tspi_knowledge_review')}
          </Button>
        )}
        {settled && (
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={localize('com_tspi_knowledge_reindex_item', { title: item.title })}
              onClick={onReindex}
            >
              {localize('com_tspi_knowledge_reindex')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={localize('com_tspi_knowledge_delete_item', { title: item.title })}
              onClick={onDelete}
            >
              {localize('com_ui_delete')}
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

type ProposalAction = { row: TTspiKnowledgeProposal; decision: 'accepted' | 'rejected' };

function Proposals({ rows }: { rows: TTspiKnowledgeProposal[] }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [action, setAction] = useState<ProposalAction | null>(null);
  const decide = useDecideTspiKnowledgeProposalMutation();
  return (
    <section className="flex flex-col gap-3" aria-labelledby="tspi-knowledge-proposals">
      <h2 id="tspi-knowledge-proposals" className="text-sm font-semibold text-text-primary">
        {localize('com_tspi_knowledge_proposals')}
      </h2>
      <p className="text-xs text-text-secondary">{localize('com_tspi_knowledge_proposals_note')}</p>
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex flex-col gap-3 rounded-lg border border-border-light p-4 text-sm md:flex-row md:items-center"
          >
            <div className="min-w-0 flex-1">
              <p className="break-words font-medium text-text-primary">{row.target}</p>
              <p className="whitespace-pre-wrap break-words text-text-secondary">{row.proposal}</p>
              <p className="text-xs text-text-secondary">{shortDate(row.createdAt)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                aria-label={localize('com_tspi_knowledge_accept_item', { title: row.target })}
                onClick={() => setAction({ row, decision: 'accepted' })}
              >
                {localize('com_tspi_knowledge_accept')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                aria-label={localize('com_tspi_knowledge_reject_item', { title: row.target })}
                onClick={() => setAction({ row, decision: 'rejected' })}
              >
                {localize('com_tspi_knowledge_reject')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {action && (
        <ActionDialog
          title={localize(
            action.decision === 'accepted'
              ? 'com_tspi_knowledge_accept'
              : 'com_tspi_knowledge_reject',
          )}
          description={action.row.target}
          inputLabel={localize('com_tspi_knowledge_reason')}
          actionLabel={localize(
            action.decision === 'accepted'
              ? 'com_tspi_knowledge_accept'
              : 'com_tspi_knowledge_reject',
          )}
          isLoading={decide.isLoading}
          onClose={() => setAction(null)}
          onSubmit={(note) =>
            decide.mutate(
              { proposalId: action.row.id, decision: action.decision, note },
              {
                onSuccess: () => {
                  showToast({
                    message: localize('com_tspi_knowledge_decision_saved'),
                    status: 'success',
                  });
                  setAction(null);
                },
                onError: (error) =>
                  showToast({ message: localize(reviewErrorKey(error)), status: 'error' }),
              },
            )
          }
        />
      )}
    </section>
  );
}

/** Knowledge reviewers: every document and proposal waiting for a decision, oldest first. */
export default function ReviewQueue() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const queue = useTspiKnowledgeQueueQuery();
  const reindex = useReindexTspiKnowledgeMutation();
  const remove = useDeleteTspiKnowledgeMutation();
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<TTspiKnowledgeQueueItem | null>(null);

  const fail = (error: unknown) =>
    showToast({ message: localize(reviewErrorKey(error)), status: 'error' });

  if (queue.isLoading) {
    return (
      <div role="status" aria-label={localize('com_ui_loading')} className="p-6">
        <Spinner className="size-6" />
      </div>
    );
  }
  if (queue.data == null) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <Notice tone="warning">{localize(reviewErrorKey(queue.error))}</Notice>
        <Button variant="outline" onClick={() => queue.refetch()}>
          {localize('com_ui_retry')}
        </Button>
      </div>
    );
  }

  const { documents, proposals } = queue.data;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-text-secondary">{localize('com_tspi_knowledge_queue_intro')}</p>
        <Button
          size="icon"
          variant="ghost"
          aria-label={localize('com_ui_refresh')}
          disabled={queue.isFetching}
          onClick={() => queue.refetch()}
        >
          <RefreshCw className="size-4" aria-hidden="true" />
        </Button>
      </div>
      {documents.length === 0 ? (
        <EmptyState icon={Inbox} title={localize('com_tspi_knowledge_queue_empty')} />
      ) : (
        <ul className="flex flex-col gap-3" aria-label={localize('com_tspi_knowledge_queue')}>
          {documents.map((item) => (
            <QueueRow
              key={item.id}
              item={item}
              busy={reindex.isLoading || remove.isLoading}
              onReview={() => setReviewing(item.id)}
              onReindex={() => reindex.mutate(item.id, { onError: fail })}
              onDelete={() => setDeleting(item)}
            />
          ))}
        </ul>
      )}
      {proposals.length > 0 && <Proposals rows={proposals} />}
      {reviewing && <ReviewDialog sourceId={reviewing} onClose={() => setReviewing(null)} />}
      {deleting && (
        <ActionDialog
          destructive
          title={localize('com_tspi_knowledge_delete_title')}
          description={localize('com_tspi_knowledge_delete_confirm', { title: deleting.title })}
          actionLabel={localize('com_ui_delete')}
          isLoading={remove.isLoading}
          onClose={() => setDeleting(null)}
          onSubmit={() =>
            remove.mutate(deleting.id, {
              onSuccess: () => {
                showToast({ message: localize('com_tspi_knowledge_deleted'), status: 'success' });
                setDeleting(null);
              },
              onError: fail,
            })
          }
        />
      )}
    </div>
  );
}
