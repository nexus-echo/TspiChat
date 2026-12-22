import { useId, useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import {
  Input,
  Label,
  Button,
  Spinner,
  Checkbox,
  Dropdown,
  useMediaQuery,
  useToastContext,
} from '@librechat/client';
import type { TTspiKnowledgeItem } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import {
  useGetStartupConfig,
  useTspiMyKnowledgeQuery,
  useUploadTspiKnowledgeMutation,
} from '~/data-provider';
import { useAuthContext, useDocumentTitle, useLocalize } from '~/hooks';
import OpenSidebar from '~/components/Chat/Menus/OpenSidebar';
import { cn, getAppTitle, tspiUploadErrorKey } from '~/utils';
import { canAddKnowledge } from './access';

const KINDS = ['research', 'guideline', 'module', 'product', 'safety', 'dosing', 'faq', 'doc'];
const EVIDENCE_LEVELS = ['unrated', 'official', 'monograph', 'reference', 'external', 'registry'];
const ACCEPT =
  '.pdf,.docx,.md,.txt,.png,.jpg,.jpeg,application/pdf,text/markdown,text/plain,image/png,image/jpeg';
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;
const CITATION_FIELDS = ['authors', 'year', 'publisher', 'doi', 'url'] as const;
/** The same limits as the server's citation check (packages/api/src/tspi/upload.ts). */
const CITATION_MAX: Record<(typeof CITATION_FIELDS)[number], number> = {
  authors: 500,
  year: 4,
  publisher: 300,
  doi: 200,
  url: 1000,
};

type Citation = Record<(typeof CITATION_FIELDS)[number], string>;

const EMPTY_CITATION: Citation = { authors: '', year: '', publisher: '', doi: '', url: '' };

const STAGE_KEYS: Record<string, TranslationKeys> = {
  queued: 'com_tspi_knowledge_stage_queued',
  processing: 'com_tspi_knowledge_stage_processing',
  review: 'com_tspi_knowledge_stage_review',
  published: 'com_tspi_knowledge_stage_published',
  rejected: 'com_tspi_knowledge_stage_rejected',
  failed: 'com_tspi_knowledge_stage_failed',
  retired: 'com_tspi_knowledge_stage_retired',
  deleted: 'com_tspi_knowledge_stage_deleted',
};

const STAGE_TONE: Record<string, string> = {
  published: 'text-text-primary',
  rejected: 'text-text-destructive',
  failed: 'text-text-destructive',
};

/** The form body for TspiChat's knowledge route: the file plus the route's own field names. */
export function knowledgeForm(input: {
  file: File;
  title: string;
  kind: string;
  citation: Citation;
  collection?: string;
  evidenceLevel?: string;
}): FormData {
  const form = new FormData();
  form.append('title', input.title.trim());
  form.append('kind', input.kind);
  form.append('attestedNoPatientData', 'true');
  const citation = Object.fromEntries(
    Object.entries(input.citation)
      .map(([key, value]) => [key, value.trim()])
      .filter(([, value]) => value),
  );
  if (Object.keys(citation).length) {
    form.append('citation', JSON.stringify(citation));
  }
  if (input.collection) {
    form.append('collection', input.collection);
  }
  if (input.evidenceLevel) {
    form.append('evidenceLevel', input.evidenceLevel);
  }
  form.append('file', input.file, input.file.name);
  return form;
}

function MyUploads({ items }: { items: TTspiKnowledgeItem[] }) {
  const localize = useLocalize();
  if (!items.length) {
    return <p className="text-sm text-text-secondary">{localize('com_tspi_knowledge_none')}</p>;
  }
  return (
    <ul className="grid gap-3 md:grid-cols-2" aria-label={localize('com_tspi_knowledge_mine')}>
      {items.map((item) => {
        const stageKey = STAGE_KEYS[item.stage];
        return (
          <li key={item.id} className="rounded-lg border border-border-light p-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <span className="break-words font-medium text-text-primary">{item.title}</span>
              <span
                className={`shrink-0 text-xs ${STAGE_TONE[item.stage] ?? 'text-text-secondary'}`}
              >
                {stageKey ? localize(stageKey) : item.stage}
              </span>
            </div>
            <div className="text-xs text-text-secondary">
              {localize('com_tspi_knowledge_version', { 0: String(item.version) })} ·{' '}
              {localize(`com_tspi_knowledge_kind_${item.kind}` as TranslationKeys)}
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
          </li>
        );
      })}
    </ul>
  );
}

/**
 * "Add to TSPI knowledge" (M15): a doctor's or reviewer's upload on its own full page,
 * without asking the assistant. The file goes to TspiChat's knowledge route and on to the TSPI
 * Brain; it is never sent to the model. A doctor's upload waits for a knowledge reviewer.
 */
export default function KnowledgeView() {
  const localize = useLocalize();
  const fieldId = useId();
  const { user } = useAuthContext();
  const { showToast } = useToastContext();
  const isSmallScreen = useMediaQuery('(max-width: 768px)');
  const { data: startupConfig, isLoading: isConfigLoading } = useGetStartupConfig();
  const fileInput = useRef<HTMLInputElement>(null);
  const allowed = canAddKnowledge(user?.tspiRole, startupConfig?.tspiKnowledgeUploads);
  const isReviewer = user?.tspiRole === 'reviewer';
  const maxBytes = startupConfig?.tspiUploadMaxBytes ?? DEFAULT_MAX_BYTES;

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('research');
  const [citation, setCitation] = useState<Citation>(EMPTY_CITATION);
  const [collection, setCollection] = useState('approved');
  const [evidenceLevel, setEvidenceLevel] = useState('unrated');
  const [attested, setAttested] = useState(false);

  const mine = useTspiMyKnowledgeQuery(allowed);
  const upload = useUploadTspiKnowledgeMutation();

  useDocumentTitle(`${localize('com_tspi_knowledge_title')} | ${getAppTitle()}`);

  if (user == null || isConfigLoading) {
    return null;
  }
  if (!allowed) {
    return <Navigate to="/c/new" replace />;
  }

  const tooLarge = file != null && file.size > maxBytes;
  const canUpload =
    file != null && !tooLarge && title.trim() !== '' && attested && !upload.isLoading;

  const reset = () => {
    setFile(null);
    setTitle('');
    setCitation(EMPTY_CITATION);
    setAttested(false);
    if (fileInput.current) {
      fileInput.current.value = '';
    }
  };

  const submit = () => {
    if (!canUpload || file == null) {
      return;
    }
    const form = knowledgeForm({
      file,
      title,
      kind,
      citation,
      ...(isReviewer ? { collection, evidenceLevel } : {}),
    });
    upload.mutate(form, {
      onSuccess: (receipt) => {
        showToast({
          message: localize(
            receipt.duplicate
              ? 'com_tspi_knowledge_duplicate'
              : 'com_ui_tspi_upload_knowledge_sent',
          ),
          status: 'success',
        });
        reset();
      },
      onError: (error) =>
        showToast({ message: localize(tspiUploadErrorKey(error)), status: 'error' }),
    });
  };

  const kindOptions = KINDS.map((value) => ({
    value,
    label: localize(`com_tspi_knowledge_kind_${value}` as TranslationKeys),
  }));

  return (
    <div className="flex h-full w-full min-w-0 flex-col bg-presentation text-text-primary">
      <header className="z-20 flex min-h-14 w-full flex-shrink-0 items-center gap-3 border-b border-border-light bg-presentation px-4 py-3 sm:px-5 md:px-6 lg:px-8">
        {isSmallScreen && <OpenSidebar />}
        <h1 className="text-base font-semibold">{localize('com_tspi_knowledge_title')}</h1>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="flex w-full min-w-0 max-w-5xl flex-col gap-4 px-4 pb-8 pt-6 sm:px-8">
          <p className="text-sm text-text-secondary">
            {localize(
              isReviewer ? 'com_tspi_knowledge_intro_reviewer' : 'com_tspi_knowledge_intro',
            )}
          </p>

          <form
            aria-label={localize('com_tspi_knowledge_title')}
            className="flex flex-col gap-5 rounded-lg border border-border-light p-4 sm:p-6"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="relative flex flex-col gap-1">
              <input
                ref={fileInput}
                id={`${fieldId}-file`}
                type="file"
                accept={ACCEPT}
                className="sr-only"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
              <Button
                type="button"
                variant="outline"
                className="w-full justify-start gap-2 md:w-fit md:max-w-full"
                aria-describedby={`${fieldId}-file-note`}
                onClick={() => fileInput.current?.click()}
              >
                <FileUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {file ? file.name : localize('com_tspi_knowledge_choose')}
                </span>
              </Button>
              <p id={`${fieldId}-file-note`} className="text-xs text-text-secondary">
                {tooLarge
                  ? localize('com_ui_tspi_upload_too_large')
                  : localize('com_tspi_knowledge_types', {
                      0: String(Math.round(maxBytes / (1024 * 1024))),
                    })}
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor={`${fieldId}-title`}>
                  {localize('com_tspi_knowledge_field_title')}
                </Label>
                <Input
                  id={`${fieldId}-title`}
                  value={title}
                  maxLength={300}
                  required
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <Label id={`${fieldId}-kind`}>{localize('com_tspi_knowledge_field_kind')}</Label>
                <Dropdown
                  value={kind}
                  aria-labelledby={`${fieldId}-kind`}
                  variant="field"
                  onChange={(value) => setKind(value)}
                  options={kindOptions}
                />
              </div>
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-text-primary">
                {localize('com_tspi_knowledge_source')}
              </legend>
              <div className="grid gap-4 md:grid-cols-2">
                {CITATION_FIELDS.map((field) => (
                  <div
                    key={field}
                    className={cn(
                      'flex min-w-0 flex-col gap-1',
                      field === 'url' && 'md:col-span-2',
                    )}
                  >
                    <Label htmlFor={`${fieldId}-${field}`}>
                      {localize(`com_tspi_knowledge_field_${field}` as TranslationKeys)}
                    </Label>
                    <Input
                      id={`${fieldId}-${field}`}
                      value={citation[field]}
                      maxLength={CITATION_MAX[field]}
                      inputMode={field === 'year' ? 'numeric' : undefined}
                      placeholder={field === 'url' ? 'https://' : undefined}
                      onChange={(event) =>
                        setCitation({ ...citation, [field]: event.target.value })
                      }
                    />
                  </div>
                ))}
              </div>
            </fieldset>

            {isReviewer && (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-1">
                  <Label id={`${fieldId}-collection`}>
                    {localize('com_tspi_knowledge_field_collection')}
                  </Label>
                  <Dropdown
                    value={collection}
                    aria-labelledby={`${fieldId}-collection`}
                    variant="field"
                    onChange={(value) => setCollection(value)}
                    options={[
                      {
                        value: 'approved',
                        label: localize('com_tspi_knowledge_collection_approved'),
                      },
                      {
                        value: 'external',
                        label: localize('com_tspi_knowledge_collection_external'),
                      },
                    ]}
                  />
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <Label id={`${fieldId}-evidence`}>
                    {localize('com_tspi_knowledge_field_evidence')}
                  </Label>
                  <Dropdown
                    value={evidenceLevel}
                    aria-labelledby={`${fieldId}-evidence`}
                    variant="field"
                    onChange={(value) => setEvidenceLevel(value)}
                    options={EVIDENCE_LEVELS.map((value) => ({ value, label: value }))}
                  />
                </div>
              </div>
            )}

            <div className="flex items-start gap-2">
              <Checkbox
                id={`${fieldId}-attest`}
                checked={attested}
                aria-labelledby={`${fieldId}-attest-label`}
                onCheckedChange={(checked) => setAttested(checked === true)}
              />
              <label
                id={`${fieldId}-attest-label`}
                htmlFor={`${fieldId}-attest`}
                className="text-sm text-text-primary"
              >
                {localize('com_tspi_knowledge_attest')}
              </label>
            </div>

            <Button
              type="submit"
              disabled={!canUpload}
              className="w-full gap-2 md:w-fit md:self-end"
            >
              {upload.isLoading && <Spinner className="h-4 w-4" />}
              {localize('com_tspi_knowledge_upload')}
            </Button>
          </form>

          <section className="flex flex-col gap-3 pt-2">
            <h2 className="text-sm font-semibold text-text-primary">
              {localize('com_tspi_knowledge_mine')}
            </h2>
            {mine.isLoading && <Spinner className="h-4 w-4" />}
            {mine.isError && (
              <p className="text-sm text-text-destructive">
                {localize(tspiUploadErrorKey(mine.error))}
              </p>
            )}
            {mine.data && <MyUploads items={mine.data.items} />}
          </section>
        </div>
      </main>
    </div>
  );
}
