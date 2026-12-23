import { useId, useState } from 'react';
import {
  Label,
  Button,
  Spinner,
  Checkbox,
  Dropdown,
  OGDialog,
  Textarea,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type {
  TTspiPendingReview,
  TTspiKnowledgeReview,
  TTspiKnowledgePreview,
  TTspiKnowledgeSimilar,
  TTspiDuplicateDecision,
} from 'librechat-data-provider';
import type { ReactNode } from 'react';
import {
  useTspiKnowledgePreviewQuery,
  useReviewTspiKnowledgeMutation,
  useDecideTspiKnowledgeReviewMutation,
} from '~/data-provider';
import { EVIDENCE_LEVELS, kindKey, reviewErrorKey } from './labels';
import { useLocalize } from '~/hooks';
import Notice from './Notice';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
      {children}
    </section>
  );
}

function Similar({ items }: { items: TTspiKnowledgeSimilar[] }) {
  const localize = useLocalize();
  const why = (m: TTspiKnowledgeSimilar): string => {
    if (m.relation === 'exact') {
      return localize('com_tspi_knowledge_similar_exact');
    }
    if (m.relation === 'title') {
      return localize('com_tspi_knowledge_similar_title');
    }
    return [
      m.sameDoi && localize('com_tspi_knowledge_similar_doi'),
      m.overlap > 0 &&
        localize('com_tspi_knowledge_similar_overlap', {
          percent: String(Math.round(m.overlap * 100)),
        }),
    ]
      .filter(Boolean)
      .join(' · ');
  };
  return (
    <ul className="flex flex-col gap-2">
      {items.map((m) => (
        <li key={m.sourceId}>
          <Notice tone={m.relation === 'title' ? 'info' : 'warning'}>
            <p className="font-medium">
              {m.title} ({localize('com_tspi_knowledge_version', { 0: String(m.version) })},{' '}
              {localize(
                m.status === 'published'
                  ? 'com_tspi_knowledge_stage_published'
                  : 'com_tspi_knowledge_stage_review',
              )}
              )
            </p>
            <p className="text-xs text-text-secondary">{why(m)}</p>
          </Notice>
        </li>
      ))}
    </ul>
  );
}

function Preview({ view }: { view: TTspiKnowledgePreview }) {
  const localize = useLocalize();
  const { document: doc, read } = view;
  const citation = ['authors', 'year', 'publisher', 'doi', 'url']
    .map((field) => doc.citation[field])
    .filter(Boolean)
    .join(', ');
  return (
    <div className="flex flex-col gap-5">
      <div className="text-sm text-text-secondary">
        <p>
          {localize(kindKey(doc.kind))} ·{' '}
          {localize('com_tspi_knowledge_read', {
            passages: String(read.passages),
            pages: String(read.pages),
          })}
          {read.ocrPages > 0 &&
            ` · ${localize('com_tspi_knowledge_read_ocr', { pages: String(read.ocrPages) })}`}
        </p>
        <p className="break-words">{citation || localize('com_tspi_knowledge_no_source')}</p>
        {doc.uploader && (
          <p>{localize('com_tspi_knowledge_uploaded_by', { name: doc.uploader })}</p>
        )}
      </div>
      {doc.notes && (
        <Section title={localize('com_tspi_knowledge_history')}>
          <p className="whitespace-pre-wrap break-words text-sm text-text-secondary">{doc.notes}</p>
        </Section>
      )}
      {doc.similar.length > 0 && (
        <Section title={localize('com_tspi_knowledge_similar')}>
          <Similar items={doc.similar} />
        </Section>
      )}
      {doc.findings.length > 0 && (
        <Section title={localize('com_tspi_knowledge_findings')}>
          <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-sm text-text-secondary">
            {doc.findings.map((f, i) => (
              <li
                key={`${f.issue}-${i}`}
                className={f.issue === 'possible_patient_data' ? 'text-text-warning' : undefined}
              >
                {f.detail}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {view.concepts.length > 0 && (
        <Section title={localize('com_tspi_knowledge_concepts')}>
          <p className="break-words text-sm text-text-secondary">
            {view.concepts.map((c) => `${c.code} (${c.passages})`).join(', ')}
          </p>
        </Section>
      )}
      <Section title={localize('com_tspi_knowledge_samples')}>
        {view.samples.map((s, i) => (
          <blockquote
            key={i}
            className="whitespace-pre-wrap break-words border-l-2 border-border-medium pl-3 text-sm text-text-secondary"
          >
            {s.page != null && (
              <span className="block text-xs">
                {localize('com_tspi_knowledge_page', { page: String(s.page) })}
              </span>
            )}
            {s.text}
          </blockquote>
        ))}
      </Section>
      {view.impact.length > 0 && (
        <Section title={localize('com_tspi_knowledge_impact')}>
          <ul className="flex flex-col gap-2 text-sm text-text-secondary">
            {view.impact.map((x) => (
              <li key={x.query} className="break-words">
                <span className="text-text-primary">{x.query}</span>:{' '}
                {x.entersAt != null
                  ? localize('com_tspi_knowledge_impact_rank', { rank: String(x.entersAt) })
                  : localize('com_tspi_knowledge_impact_none')}
                {x.pushedOut.length > 0 &&
                  ` ${localize('com_tspi_knowledge_impact_out', { titles: x.pushedOut.join(', ') })}`}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

/** The published near copies the reviewer must decide about, and whether it is the same file. */
export function duplicatesOf(view: TTspiKnowledgePreview) {
  const target = view.document.collection === 'external' ? 'external' : 'approved';
  const published = view.document.similar.filter(
    (m) => m.status === 'published' && m.collection === target,
  );
  return {
    exact: published.some((m) => m.relation === 'exact'),
    near: published.filter((m) => m.relation === 'near'),
  };
}

function Decision({
  view,
  isLoading,
  onDecide,
}: {
  view: TTspiKnowledgePreview;
  isLoading: boolean;
  onDecide: (review: TTspiKnowledgeReview) => void;
}) {
  const localize = useLocalize();
  const id = useId();
  const { document: doc } = view;
  const { exact, near } = duplicatesOf(view);
  const replaceable = near.filter((m) => m.replaceable);
  const [reason, setReason] = useState('');
  const [level, setLevel] = useState(doc.evidenceLevel);
  const [phiChecked, setPhiChecked] = useState(false);
  /** `keep_both`, or the id of the document this becomes a new version of. */
  const [picked, setChoice] = useState('');
  const offered = picked === 'keep_both' || replaceable.some((m) => m.sourceId === picked);
  const choice = near.length > 0 && offered ? picked : '';

  const undecided = near.length > 0 && !choice;
  const needsReason = choice === 'keep_both';
  const text = reason.trim();
  const canPublish =
    !exact && !undecided && (!needsReason || text !== '') && (!doc.needsPhiAck || phiChecked);

  const publish = () => {
    let duplicateDecision: TTspiDuplicateDecision | undefined;
    if (choice) {
      duplicateDecision = needsReason ? 'keep_both' : 'new_version';
    }
    onDecide({
      decision: 'approve',
      reason: text || undefined,
      evidenceLevel: level,
      acknowledgePhi: phiChecked || undefined,
      duplicateDecision,
      newVersionOf: choice && !needsReason ? choice : undefined,
    });
  };

  const option = (value: string, label: string) => (
    <label key={value} className="flex items-start gap-2 text-sm text-text-primary">
      <input
        type="radio"
        className="mt-1"
        name={`${id}-duplicate`}
        value={value}
        checked={choice === value}
        onChange={() => setChoice(value)}
      />
      <span className="min-w-0 break-words">{label}</span>
    </label>
  );

  return (
    <form
      aria-label={localize('com_tspi_knowledge_decision')}
      className="flex flex-col gap-4 border-t border-border-light pt-4"
      onSubmit={(event) => event.preventDefault()}
    >
      {exact && <Notice tone="warning">{localize('com_tspi_knowledge_error_exact')}</Notice>}
      {!exact && near.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-text-primary">
            {localize('com_tspi_knowledge_duplicate_choice')}
          </legend>
          {replaceable.map((m) =>
            option(m.sourceId, localize('com_tspi_knowledge_new_version_of', { title: m.title })),
          )}
          {option('keep_both', localize('com_tspi_knowledge_keep_both'))}
        </fieldset>
      )}
      {doc.needsPhiAck && (
        <div className="flex items-start gap-2">
          <Checkbox
            id={`${id}-phi`}
            checked={phiChecked}
            aria-labelledby={`${id}-phi-label`}
            onCheckedChange={(checked) => setPhiChecked(checked === true)}
          />
          <label id={`${id}-phi-label`} htmlFor={`${id}-phi`} className="text-sm text-text-primary">
            {localize('com_tspi_knowledge_phi_ack')}
          </label>
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-1">
        <Label id={`${id}-level`}>{localize('com_tspi_knowledge_field_evidence')}</Label>
        <Dropdown
          value={level}
          aria-labelledby={`${id}-level`}
          variant="field"
          onChange={setLevel}
          options={EVIDENCE_LEVELS.map((value) => ({ value, label: value }))}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <Label htmlFor={`${id}-reason`}>{localize('com_tspi_knowledge_reason')}</Label>
        <Textarea
          id={`${id}-reason`}
          value={reason}
          maxLength={2000}
          aria-describedby={`${id}-reason-note`}
          onChange={(event) => setReason(event.target.value)}
        />
        <p id={`${id}-reason-note`} className="text-xs text-text-secondary">
          {localize('com_tspi_knowledge_reason_note')}
        </p>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={isLoading || text === ''}
          onClick={() => onDecide({ decision: 'reject', reason: text })}
        >
          {localize('com_tspi_knowledge_reject')}
        </Button>
        <Button
          type="button"
          variant="submit"
          disabled={isLoading || !canPublish}
          onClick={publish}
        >
          {isLoading && <Spinner className="size-4" />}
          {localize('com_tspi_knowledge_publish')}
        </Button>
      </div>
    </form>
  );
}

/**
 * One document's review: what was read and found, the decision, then a last look at the summary the
 * TSPI Brain wrote. Nothing changes until that is confirmed.
 */
export default function ReviewDialog({
  sourceId,
  onClose,
}: {
  sourceId: string;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const preview = useTspiKnowledgePreviewQuery(sourceId);
  const review = useReviewTspiKnowledgeMutation();
  const decide = useDecideTspiKnowledgeReviewMutation();
  const [pending, setPending] = useState<TTspiPendingReview | null>(null);

  const fail = (error: unknown) => {
    showToast({ message: localize(reviewErrorKey(error)), status: 'error' });
    setPending(null);
    preview.refetch();
  };

  const cancelPending = () => {
    if (pending && !decide.isLoading) {
      decide.mutate({ pending, decision: 'cancel' });
    }
    setPending(null);
  };

  const close = () => {
    cancelPending();
    onClose();
  };

  const confirm = () => {
    if (!pending) {
      return;
    }
    decide.mutate(
      { pending, decision: 'confirm' },
      {
        onSuccess: () => {
          showToast({
            message: localize('com_tspi_knowledge_decision_saved'),
            status: 'success',
          });
          onClose();
        },
        onError: fail,
      },
    );
  };

  let main: ReactNode;
  if (preview.isLoading) {
    main = (
      <div role="status" className="flex items-center gap-3 p-6 text-sm text-text-secondary">
        <Spinner className="size-5" />
        {localize('com_tspi_knowledge_preview_loading')}
      </div>
    );
  } else if (preview.data == null) {
    main = (
      <div role="alert" className="flex flex-col items-start gap-3">
        <Notice tone="warning">{localize(reviewErrorKey(preview.error))}</Notice>
        <Button variant="outline" onClick={() => preview.refetch()}>
          {localize('com_ui_retry')}
        </Button>
      </div>
    );
  } else {
    main = (
      <>
        <div hidden={pending != null}>
          <div className="flex flex-col gap-5">
            <Preview view={preview.data} />
            <Decision
              view={preview.data}
              isLoading={review.isLoading}
              onDecide={(body) =>
                review.mutate({ sourceId, review: body }, { onSuccess: setPending, onError: fail })
              }
            />
          </div>
        </div>
        {pending && (
          <div className="flex flex-col gap-4">
            <p className="text-sm font-medium text-text-primary">{pending.summary}</p>
            {pending.warnings.length > 0 && (
              <ul className="list-disc pl-5 text-sm text-text-secondary">
                {pending.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" disabled={decide.isLoading} onClick={cancelPending}>
                {localize('com_ui_back')}
              </Button>
              <Button variant="submit" disabled={decide.isLoading} onClick={confirm}>
                {decide.isLoading && <Spinner className="size-4" />}
                {localize('com_ui_confirm')}
              </Button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <OGDialog open onOpenChange={(open) => !open && close()}>
      <OGDialogTemplate
        showCloseButton
        showCancelButton={false}
        title={preview.data?.document.title ?? localize('com_tspi_knowledge_review')}
        className="max-h-[90vh] max-w-3xl overflow-y-auto"
        main={main}
      />
    </OGDialog>
  );
}
