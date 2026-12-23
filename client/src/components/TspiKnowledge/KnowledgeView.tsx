import { useId, useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import {
  Tabs,
  Input,
  Label,
  Button,
  Spinner,
  Checkbox,
  Dropdown,
  TabsList,
  TabsContent,
  TabsTrigger,
  useMediaQuery,
  useToastContext,
} from '@librechat/client';
import type { TranslationKeys } from '~/hooks';
import {
  useGetStartupConfig,
  useTspiMyKnowledgeQuery,
  useTspiKnowledgeQueueQuery,
  useUploadTspiKnowledgeMutation,
} from '~/data-provider';
import { DUPLICATE_KEYS, EVIDENCE_LEVELS, KINDS, kindKey } from './labels';
import { useAuthContext, useDocumentTitle, useLocalize } from '~/hooks';
import { canAddKnowledge, canReviewKnowledge } from './access';
import OpenSidebar from '~/components/Chat/Menus/OpenSidebar';
import { cn, getAppTitle, tspiUploadErrorKey } from '~/utils';
import ReviewQueue from './ReviewQueue';
import MyUploads from './MyUploads';

const ACCEPT =
  '.pdf,.docx,.md,.txt,.png,.jpg,.jpeg,application/pdf,text/markdown,text/plain,image/png,image/jpeg';
const NOT_A_VERSION = 'none';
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

const CITATION_KEYS: Record<(typeof CITATION_FIELDS)[number], TranslationKeys> = {
  authors: 'com_tspi_knowledge_field_authors',
  year: 'com_tspi_knowledge_field_year',
  publisher: 'com_tspi_knowledge_field_publisher',
  doi: 'com_tspi_knowledge_field_doi',
  url: 'com_tspi_knowledge_field_url',
};

type Citation = Record<(typeof CITATION_FIELDS)[number], string>;

const EMPTY_CITATION: Citation = { authors: '', year: '', publisher: '', doi: '', url: '' };

/** The form body for TspiChat's knowledge route: the file plus the route's own field names. */
export function knowledgeForm(input: {
  file: File;
  title: string;
  kind: string;
  citation: Citation;
  collection?: string;
  evidenceLevel?: string;
  replaces?: string;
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
  if (input.replaces) {
    form.append('replaces', input.replaces);
  }
  form.append('file', input.file, input.file.name);
  return form;
}

/**
 * "Add to TSPI knowledge" (M15): a doctor's or reviewer's upload on its own full page,
 * without asking the assistant. The file goes to TspiChat's knowledge route and on to the TSPI
 * Brain; it is never sent to the model. A doctor's upload waits for a knowledge reviewer, who
 * decides on the page's second tab, the review queue (`?tab=review`).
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
  const isReviewer = canReviewKnowledge(user?.tspiRole);
  const [params, setParams] = useSearchParams();
  const tab = isReviewer && params.get('tab') === 'review' ? 'review' : 'add';
  const maxBytes = startupConfig?.tspiUploadMaxBytes ?? DEFAULT_MAX_BYTES;

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('research');
  const [citation, setCitation] = useState<Citation>(EMPTY_CITATION);
  const [collection, setCollection] = useState('approved');
  const [evidenceLevel, setEvidenceLevel] = useState('unrated');
  const [replaces, setReplaces] = useState(NOT_A_VERSION);
  const [attested, setAttested] = useState(false);

  const mine = useTspiMyKnowledgeQuery(allowed);
  const queue = useTspiKnowledgeQueueQuery(allowed && isReviewer);
  const upload = useUploadTspiKnowledgeMutation();

  useDocumentTitle(`${localize('com_tspi_knowledge_title')} | ${getAppTitle()}`);

  if (user == null || isConfigLoading) {
    return null;
  }
  if (!allowed) {
    return <Navigate to="/c/new" replace />;
  }

  const tooLarge = file != null && file.size > maxBytes;
  /** A new version stays in its document's collection. */
  const previous = (mine.data?.items ?? []).filter(
    (item) =>
      item.stage === 'published' &&
      (item.collection === 'external') === (isReviewer && collection === 'external'),
  );
  const previousId = previous.some((item) => item.id === replaces) ? replaces : NOT_A_VERSION;
  const canUpload =
    file != null && !tooLarge && title.trim() !== '' && attested && !upload.isLoading;

  const reset = () => {
    setFile(null);
    setTitle('');
    setCitation(EMPTY_CITATION);
    setReplaces(NOT_A_VERSION);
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
      replaces: previousId === NOT_A_VERSION ? undefined : previousId,
      ...(isReviewer ? { collection, evidenceLevel } : {}),
    });
    upload.mutate(form, {
      onSuccess: (receipt) => {
        showToast({
          message: localize(
            receipt.duplicate
              ? DUPLICATE_KEYS[receipt.duplicateState ?? 'published']
              : 'com_ui_tspi_upload_knowledge_sent',
          ),
          status: receipt.duplicate ? 'warning' : 'success',
        });
        reset();
      },
      onError: (error) =>
        showToast({ message: localize(tspiUploadErrorKey(error)), status: 'error' }),
    });
  };

  const kindOptions = KINDS.map((value) => ({
    value,
    label: localize(kindKey(value)),
  }));

  const waiting = (queue.data?.documents.length ?? 0) + (queue.data?.proposals.length ?? 0);

  const addDocument = (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm text-text-secondary">
        {localize(isReviewer ? 'com_tspi_knowledge_intro_reviewer' : 'com_tspi_knowledge_intro')}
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
            <Label htmlFor={`${fieldId}-title`}>{localize('com_tspi_knowledge_field_title')}</Label>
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

        {previous.length > 0 && (
          <div className="flex min-w-0 flex-col gap-1">
            <Label id={`${fieldId}-replaces`}>
              {localize('com_tspi_knowledge_field_replaces')}
            </Label>
            <Dropdown
              value={previousId}
              aria-labelledby={`${fieldId}-replaces`}
              variant="field"
              onChange={setReplaces}
              options={[
                { value: NOT_A_VERSION, label: localize('com_tspi_knowledge_replaces_none') },
                ...previous.map((item) => ({ value: item.id, label: item.title })),
              ]}
            />
          </div>
        )}

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-text-primary">
            {localize('com_tspi_knowledge_source')}
          </legend>
          <div className="grid gap-4 md:grid-cols-2">
            {CITATION_FIELDS.map((field) => (
              <div
                key={field}
                className={cn('flex min-w-0 flex-col gap-1', field === 'url' && 'md:col-span-2')}
              >
                <Label htmlFor={`${fieldId}-${field}`}>{localize(CITATION_KEYS[field])}</Label>
                <Input
                  id={`${fieldId}-${field}`}
                  value={citation[field]}
                  maxLength={CITATION_MAX[field]}
                  inputMode={field === 'year' ? 'numeric' : undefined}
                  placeholder={field === 'url' ? 'https://' : undefined}
                  onChange={(event) => setCitation({ ...citation, [field]: event.target.value })}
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

        <Button type="submit" disabled={!canUpload} className="w-full gap-2 md:w-fit md:self-end">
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
  );

  return (
    <div className="flex h-full w-full min-w-0 flex-col bg-presentation text-text-primary">
      <header className="z-20 flex min-h-14 w-full flex-shrink-0 items-center gap-3 border-b border-border-light bg-presentation px-4 py-3 sm:px-5 md:px-6 lg:px-8">
        {isSmallScreen && <OpenSidebar />}
        <h1 className="text-base font-semibold">{localize('com_tspi_knowledge_title')}</h1>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="flex w-full min-w-0 max-w-5xl flex-col px-4 pb-8 pt-6 sm:px-8">
          {isReviewer ? (
            <Tabs
              value={tab}
              onValueChange={(value) =>
                setParams(value === 'review' ? { tab: 'review' } : {}, { replace: true })
              }
            >
              <TabsList className="mb-4 bg-surface-secondary p-1">
                <TabsTrigger value="add">{localize('com_tspi_knowledge_tab_add')}</TabsTrigger>
                <TabsTrigger value="review">
                  {queue.data
                    ? localize('com_tspi_knowledge_tab_review_count', { count: waiting })
                    : localize('com_tspi_knowledge_queue')}
                </TabsTrigger>
              </TabsList>
              {/* Kept mounted so a half-filled form survives a look at the queue. */}
              <TabsContent value="add" forceMount hidden={tab !== 'add'} className="mt-0 p-0">
                {addDocument}
              </TabsContent>
              <TabsContent value="review" className="mt-0 p-0">
                <ReviewQueue />
              </TabsContent>
            </Tabs>
          ) : (
            addDocument
          )}
        </div>
      </main>
    </div>
  );
}
