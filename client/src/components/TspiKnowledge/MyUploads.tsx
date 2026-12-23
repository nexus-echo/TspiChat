import { useState } from 'react';
import { Button, useToastContext } from '@librechat/client';
import type { TTspiKnowledgeItem } from 'librechat-data-provider';
import {
  useDeleteTspiKnowledgeMutation,
  useRequestTspiKnowledgeReviewMutation,
} from '~/data-provider';
import { STAGE_KEYS, kindKey, reviewErrorKey } from './labels';
import ActionDialog from './ActionDialog';
import { useLocalize } from '~/hooks';

const STAGE_TONE: Record<string, string> = {
  published: 'text-text-primary',
  rejected: 'text-text-destructive',
  failed: 'text-text-destructive',
};
const REMOVABLE = new Set(['queued', 'review', 'failed']);

type Action = { type: 'delete' | 'request'; item: TTspiKnowledgeItem };

/** The user's own uploads: where each stands, and what its uploader may still do with it. */
export default function MyUploads({ items }: { items: TTspiKnowledgeItem[] }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [action, setAction] = useState<Action | null>(null);
  const remove = useDeleteTspiKnowledgeMutation();
  const request = useRequestTspiKnowledgeReviewMutation();

  if (!items.length) {
    return <p className="text-sm text-text-secondary">{localize('com_tspi_knowledge_none')}</p>;
  }

  const result = (doneKey: 'com_tspi_knowledge_deleted' | 'com_tspi_knowledge_requested') => ({
    onSuccess: () => {
      showToast({ message: localize(doneKey), status: 'success' });
      setAction(null);
    },
    onError: (error: unknown) =>
      showToast({ message: localize(reviewErrorKey(error)), status: 'error' }),
  });

  return (
    <>
      <ul className="grid gap-3 md:grid-cols-2" aria-label={localize('com_tspi_knowledge_mine')}>
        {items.map((item) => {
          const stageKey = STAGE_KEYS[item.stage];
          return (
            <li key={item.id} className="rounded-lg border border-border-light p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words font-medium text-text-primary">
                  {item.title}
                </span>
                <span
                  className={`shrink-0 text-xs ${STAGE_TONE[item.stage] ?? 'text-text-secondary'}`}
                >
                  {stageKey ? localize(stageKey) : item.stage}
                </span>
              </div>
              <div className="text-xs text-text-secondary">
                {localize('com_tspi_knowledge_version', { 0: String(item.version) })} ·{' '}
                {localize(kindKey(item.kind))}
              </div>
              {item.needsPhiAck && (
                <p className="mt-1 text-xs text-text-warning">
                  {localize('com_tspi_knowledge_phi_flag')}
                </p>
              )}
              {item.reviewReason && (
                <p className="mt-1 text-xs text-text-secondary">
                  {localize('com_tspi_knowledge_reviewer_note', { 0: item.reviewReason })}
                </p>
              )}
              {REMOVABLE.has(item.stage) && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  aria-label={localize('com_tspi_knowledge_delete_item', { title: item.title })}
                  onClick={() => setAction({ type: 'delete', item })}
                >
                  {localize('com_ui_delete')}
                </Button>
              )}
              {item.stage === 'rejected' && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  aria-label={localize('com_tspi_knowledge_request_item', { title: item.title })}
                  onClick={() => setAction({ type: 'request', item })}
                >
                  {localize('com_tspi_knowledge_request')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {action?.type === 'delete' && (
        <ActionDialog
          destructive
          title={localize('com_tspi_knowledge_delete_title')}
          description={localize('com_tspi_knowledge_delete_confirm', { title: action.item.title })}
          actionLabel={localize('com_ui_delete')}
          isLoading={remove.isLoading}
          onClose={() => setAction(null)}
          onSubmit={() => remove.mutate(action.item.id, result('com_tspi_knowledge_deleted'))}
        />
      )}
      {action?.type === 'request' && (
        <ActionDialog
          title={localize('com_tspi_knowledge_request')}
          description={action.item.title}
          inputLabel={localize('com_tspi_knowledge_request_note')}
          actionLabel={localize('com_tspi_knowledge_request_send')}
          isLoading={request.isLoading}
          onClose={() => setAction(null)}
          onSubmit={(note) =>
            request.mutate(
              { sourceId: action.item.id, note },
              result('com_tspi_knowledge_requested'),
            )
          }
        />
      )}
    </>
  );
}
