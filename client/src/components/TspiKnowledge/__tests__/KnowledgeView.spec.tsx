import { createElement } from 'react';
import { ToastContext } from '@librechat/client';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import { Route, Routes, MemoryRouter } from 'react-router-dom';
import type { TTspiKnowledgeItem } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import KnowledgeView, { knowledgeForm } from '../KnowledgeView';

let mockRole: string | undefined = 'clinician';
let mockItems: TTspiKnowledgeItem[] = [];
let mockChatRole = 'USER';
let mockEnabled = true;
let mockConfigLoading = false;
let mockMaxBytes: number | undefined = 1024;
const mockMutate = jest.fn();
const mockDelete = jest.fn();
const mockShowToast = jest.fn();
const mockRequest = jest.fn();
const mockQueueEnabled = jest.fn();

jest.mock('../ReviewQueue', () => () => 'the queue');

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: { id: 'u-1', tspiRole: mockRole, role: mockChatRole } }),
  useDocumentTitle: () => undefined,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }),
}));

jest.mock('~/components/Chat/Menus/OpenSidebar', () => () => null);

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({
    data: mockConfigLoading
      ? undefined
      : { tspiKnowledgeUploads: mockEnabled, tspiUploadMaxBytes: mockMaxBytes },
    isLoading: mockConfigLoading,
  }),
  useTspiMyKnowledgeQuery: () => ({ data: { items: mockItems }, isLoading: false, isError: false }),
  useUploadTspiKnowledgeMutation: () => ({ mutate: mockMutate, isLoading: false }),
  useTspiKnowledgeQueueQuery: (enabled: boolean) => {
    mockQueueEnabled(enabled);
    return { data: enabled ? { documents: [{}, {}], proposals: [] } : undefined };
  },
  useDeleteTspiKnowledgeMutation: () => ({ mutate: mockDelete, isLoading: false }),
  useRequestTspiKnowledgeReviewMutation: () => ({ mutate: mockRequest, isLoading: false }),
}));

const Wrapper = ({ children }: { children: ReactNode }) =>
  createElement(
    MemoryRouter,
    { initialEntries: ['/knowledge'] },
    createElement(
      ToastContext.Provider,
      { value: { showToast: mockShowToast } },
      createElement(
        Routes,
        null,
        createElement(Route, { path: '/knowledge', element: children }),
        createElement(Route, { path: '/c/new', element: 'chat page' }),
      ),
    ),
  );

const pdf = (size = 10) =>
  new File([new Uint8Array(size)], 'formula-k.pdf', { type: 'application/pdf' });

async function fill({ tick = true, file = pdf() } = {}) {
  const user = userEvent.setup();
  render(<KnowledgeView />, { wrapper: Wrapper });
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  await user.upload(input, file);
  await user.type(screen.getByLabelText('com_tspi_knowledge_field_title'), 'Formula K monograph');
  await user.type(screen.getByLabelText('com_tspi_knowledge_field_authors'), 'Lee K');
  await user.type(screen.getByLabelText('com_tspi_knowledge_field_year'), '2023');
  if (tick) {
    await user.click(screen.getByRole('checkbox'));
  }
  return user;
}

beforeEach(() => {
  mockRole = 'clinician';
  mockChatRole = 'USER';
  mockItems = [];
  mockEnabled = true;
  mockConfigLoading = false;
  mockMaxBytes = 1024;
  mockMutate.mockReset();
  mockDelete.mockReset();
  mockShowToast.mockReset();
  mockRequest.mockReset();
  mockQueueEnabled.mockReset();
});

describe('KnowledgeView', () => {
  it('is a page with its own heading', () => {
    render(<KnowledgeView />, { wrapper: Wrapper });
    expect(
      screen.getByRole('heading', { level: 1, name: 'com_tspi_knowledge_title' }),
    ).toBeInTheDocument();
  });

  it.each(['patient', 'clinic_staff', undefined])('sends %s back to chat', (role) => {
    mockRole = role;
    render(<KnowledgeView />, { wrapper: Wrapper });
    expect(screen.getByText('chat page')).toBeInTheDocument();
  });

  it('sends everyone back to chat when knowledge uploads are off', () => {
    mockEnabled = false;
    render(<KnowledgeView />, { wrapper: Wrapper });
    expect(screen.getByText('chat page')).toBeInTheDocument();
  });

  it('waits for the startup config before deciding, so a page reload stays here', () => {
    mockConfigLoading = true;
    render(<KnowledgeView />, { wrapper: Wrapper });
    expect(screen.queryByText('chat page')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('needs a file, a title and the no-patient-details tick before it uploads', async () => {
    await fill({ tick: false });
    const upload = screen.getByRole('button', { name: 'com_tspi_knowledge_upload' });
    expect(upload).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox'));
    expect(upload).toBeEnabled();
  });

  it("sends a doctor's upload with its source and attestation, never a collection", async () => {
    const user = await fill();
    expect(screen.queryByText('com_tspi_knowledge_field_collection')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'com_tspi_knowledge_upload' }));
    expect(mockMutate).toHaveBeenCalledTimes(1);
    const form = mockMutate.mock.calls[0][0] as FormData;
    expect(form.get('title')).toBe('Formula K monograph');
    expect(form.get('kind')).toBe('research');
    expect(form.get('attestedNoPatientData')).toBe('true');
    expect(JSON.parse(form.get('citation') as string)).toEqual({ authors: 'Lee K', year: '2023' });
    expect(form.get('collection')).toBeNull();
    expect(form.get('conversationId')).toBeNull();
    expect((form.get('file') as File).name).toBe('formula-k.pdf');
  });

  it('lets a reviewer choose the collection and evidence level', async () => {
    mockRole = 'reviewer';
    const user = await fill();
    expect(screen.getByText('com_tspi_knowledge_field_collection')).toBeInTheDocument();
    expect(screen.getByText('com_tspi_knowledge_intro_reviewer')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'com_tspi_knowledge_upload' }));
    const form = mockMutate.mock.calls[0][0] as FormData;
    expect(form.get('collection')).toBe('approved');
    expect(form.get('evidenceLevel')).toBe('unrated');
  });

  it('shows the review queue to reviewers only, and keeps a half-filled form', async () => {
    render(<KnowledgeView />, { wrapper: Wrapper }).unmount();
    expect(mockQueueEnabled).toHaveBeenLastCalledWith(false);
    mockRole = 'reviewer';
    const user = await fill();
    expect(screen.queryByText('the queue')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'com_tspi_knowledge_tab_review_count' }));
    expect(screen.getByText('the queue')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'com_tspi_knowledge_tab_add' }));
    expect(screen.getByLabelText('com_tspi_knowledge_field_title')).toHaveValue(
      'Formula K monograph',
    );
  });

  it.each(['clinician', 'patient', undefined])('shows the queue to a chat admin (%s)', (role) => {
    mockRole = role;
    mockChatRole = 'ADMIN';
    render(<KnowledgeView />, { wrapper: Wrapper });
    expect(
      screen.getByRole('tab', { name: 'com_tspi_knowledge_tab_review_count' }),
    ).toBeInTheDocument();
  });

  it('has no tabs for a doctor', () => {
    render(<KnowledgeView />, { wrapper: Wrapper });
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it.each([
    ['published', 'com_tspi_knowledge_duplicate'],
    ['waiting', 'com_tspi_knowledge_duplicate_waiting'],
    ['rejected', 'com_tspi_knowledge_duplicate_rejected'],
  ])('says where a file TSPI already has stands: %s', async (duplicateState, message) => {
    mockMutate.mockImplementation((_form, { onSuccess }) =>
      onSuccess({ duplicate: true, duplicateState }),
    );
    const user = await fill();
    await user.click(screen.getByRole('button', { name: 'com_tspi_knowledge_upload' }));
    expect(mockShowToast).toHaveBeenCalledWith({ message, status: 'warning' });
  });

  it('refuses a file over the limit before sending', async () => {
    await fill({ file: pdf(4096) });
    expect(screen.getByText('com_ui_tspi_upload_too_large')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_tspi_knowledge_upload' })).toBeDisabled();
  });

  it("lists the user's uploads with their stage and any patient-detail flag", () => {
    mockItems = [
      {
        id: 's-1',
        title: 'Formula K monograph',
        kind: 'module',
        version: 2,
        collection: 'pending',
        stage: 'review',
        needsPhiAck: true,
        reviewReason: null,
        createdAt: null,
      },
      {
        id: 's-2',
        title: 'Old note',
        kind: 'doc',
        version: 1,
        collection: 'pending',
        stage: 'rejected',
        needsPhiAck: false,
        reviewReason: 'Duplicate of the 2022 monograph',
        createdAt: null,
      },
    ];
    render(<KnowledgeView />, { wrapper: Wrapper });
    const list = screen.getByRole('list', { name: 'com_tspi_knowledge_mine' });
    expect(list.querySelectorAll('li')).toHaveLength(2);
    expect(screen.getByText('com_tspi_knowledge_stage_review')).toBeInTheDocument();
    expect(screen.getByText('com_tspi_knowledge_stage_rejected')).toBeInTheDocument();
    expect(screen.getByText('com_tspi_knowledge_phi_flag')).toBeInTheDocument();
    expect(screen.getByText('com_tspi_knowledge_reviewer_note')).toBeInTheDocument();
  });

  it('asks for another review of a rejected upload, with a note', async () => {
    mockItems = [
      {
        id: 's-2',
        title: 'Old note',
        kind: 'doc',
        version: 1,
        collection: 'pending',
        stage: 'rejected',
        needsPhiAck: false,
        reviewReason: 'No source',
        createdAt: null,
      },
    ];
    const user = userEvent.setup();
    render(<KnowledgeView />, { wrapper: Wrapper });
    await user.click(screen.getByRole('button', { name: 'com_tspi_knowledge_request_item' }));
    const send = screen.getByRole('button', { name: 'com_tspi_knowledge_request_send' });
    expect(send).toBeDisabled();
    await user.type(screen.getByLabelText('com_tspi_knowledge_request_note'), 'Source added');
    await user.click(send);
    expect(mockRequest.mock.calls[0][0]).toEqual({ sourceId: 's-2', note: 'Source added' });
  });

  it('shows an empty state with no uploads', () => {
    render(<KnowledgeView />, { wrapper: Wrapper });
    expect(screen.getByText('com_tspi_knowledge_none')).toBeInTheDocument();
  });
});

describe('knowledgeForm', () => {
  it('drops blank citation fields and adds nothing optional that was not given', () => {
    const form = knowledgeForm({
      file: pdf(),
      title: '  Title  ',
      kind: 'safety',
      citation: { authors: ' ', year: '', publisher: '', doi: '10.1/x', url: '' },
    });
    expect(form.get('title')).toBe('Title');
    expect(JSON.parse(form.get('citation') as string)).toEqual({ doi: '10.1/x' });
    expect(form.get('evidenceLevel')).toBeNull();
    const bare = knowledgeForm({
      file: pdf(),
      title: 'T',
      kind: 'doc',
      citation: { authors: '', year: '', publisher: '', doi: '', url: '' },
    });
    expect(bare.get('citation')).toBeNull();
  });
});
