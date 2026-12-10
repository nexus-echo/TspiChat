import React from 'react';
import axios from 'axios';
import { ToastContext } from '@librechat/client';
import { renderHook, act } from '@testing-library/react';
import { useMCPUIAction } from '../useMCPUIAction';

const mockAsk = jest.fn();
let mockParams: { conversationId?: string } = {};
jest.mock('~/Providers', () => ({
  useOptionalMessagesOperations: () => ({ ask: mockAsk }),
}));
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useParams: () => mockParams,
}));

const REPORT_ID = '0f34c5c43a2a499598bef3a73e7aeb54';
const pdfClick = {
  type: 'prompt' as const,
  payload: { prompt: `Create and give me the PDF for report ${REPORT_ID}` },
};

describe('useMCPUIAction', () => {
  const showToast = jest.fn();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <ToastContext.Provider value={{ showToast }}>{children}</ToastContext.Provider>
  );

  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    mockParams = {};
    URL.createObjectURL = jest.fn(() => 'blob:report');
    URL.revokeObjectURL = jest.fn();
  });

  it('downloads the TSPI PDF directly instead of asking the model', async () => {
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const download = jest.spyOn(axios, 'get').mockResolvedValue({
      data: new Blob(['%PDF-'], { type: 'application/pdf' }),
      headers: { 'content-disposition': 'attachment; filename="TSPI_A_B_DRAFT.pdf"' },
    });

    const { result } = renderHook(() => useMCPUIAction(), { wrapper });
    await act(() => result.current(pdfClick));

    expect(download).toHaveBeenCalledWith(
      expect.stringContaining(`/api/tspi/reports/${REPORT_ID}/pdf`),
      expect.objectContaining({ responseType: 'blob' }),
    );
    expect(click).toHaveBeenCalledTimes(1);
    expect(mockAsk).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'success' }));
  });

  it('shows a not-found message when the server cannot find the report', async () => {
    jest
      .spyOn(axios, 'get')
      .mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));

    const { result } = renderHook(() => useMCPUIAction(), { wrapper });
    await act(() => result.current(pdfClick));

    expect(showToast).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'error', message: expect.stringContaining('not found') }),
    );
    expect(mockAsk).not.toHaveBeenCalled();
  });

  it('sends every other button to the model', async () => {
    const download = jest.spyOn(axios, 'get');
    const { result } = renderHook(() => useMCPUIAction(), { wrapper });
    await act(() =>
      result.current({
        type: 'prompt',
        payload: { prompt: 'Generate the TSPI report for case X' },
      }),
    );

    expect(download).not.toHaveBeenCalled();
    expect(mockAsk).toHaveBeenCalledTimes(1);
  });

  describe('TSPI uploads', () => {
    const upload = {
      type: 'intent' as const,
      payload: {
        intent: 'tspi.upload_knowledge',
        params: {
          title: 'Formula K',
          kind: 'module',
          citation: { authors: 'Lee K' },
          attested_no_patient_data: true,
          filename: 'secret-HN-7712345.pdf',
          mime: 'application/pdf',
          data_b64: Buffer.from('%PDF-').toString('base64'),
        },
      },
    };

    it('sends the file to TspiChat and tells the model only the id and stage', async () => {
      mockParams = { conversationId: 'cnv-1' };
      const post = jest
        .spyOn(axios, 'post')
        .mockResolvedValue({ data: { target: 'knowledge', id: 's-15', stage: 'queued' } });

      const { result } = renderHook(() => useMCPUIAction(), { wrapper });
      await act(() => result.current(upload));

      expect(post).toHaveBeenCalledWith(
        expect.stringContaining('/api/tspi/knowledge'),
        expect.any(FormData),
        expect.objectContaining({ headers: { 'Content-Type': 'multipart/form-data' } }),
      );
      const form = post.mock.calls[0][1] as FormData;
      expect(form.get('conversationId')).toBe('cnv-1');
      expect(form.get('attestedNoPatientData')).toBe('true');
      expect(mockAsk).toHaveBeenCalledTimes(1);
      const told = mockAsk.mock.calls[0][0].text as string;
      expect(told).toContain('s-15');
      expect(told).not.toContain('7712345');
      expect(showToast).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'success' }));
    });

    it('sends a patient document to its own route', async () => {
      mockParams = { conversationId: 'cnv-1' };
      const post = jest.spyOn(axios, 'post').mockResolvedValue({
        data: { target: 'patient_document', id: 'doc-1', stage: 'awaiting_confirmation' },
      });
      const { result } = renderHook(() => useMCPUIAction(), { wrapper });
      await act(() =>
        result.current({
          type: 'intent',
          payload: {
            ...upload.payload,
            intent: 'tspi.upload_document',
            params: { ...upload.payload.params, patient_id: 'p-1' },
          },
        }),
      );
      expect(post).toHaveBeenCalledWith(
        expect.stringContaining('/api/tspi/documents'),
        expect.any(FormData),
        expect.anything(),
      );
      expect((post.mock.calls[0][1] as FormData).get('patientId')).toBe('p-1');
    });

    it('explains a refusal and tells the model nothing', async () => {
      mockParams = { conversationId: 'cnv-1' };
      jest.spyOn(axios, 'post').mockRejectedValue(
        Object.assign(new Error('Bad Request'), {
          response: { status: 400, data: { error: 'attestation_required' } },
        }),
      );
      const { result } = renderHook(() => useMCPUIAction(), { wrapper });
      await act(() => result.current(upload));
      expect(showToast).toHaveBeenLastCalledWith(
        expect.objectContaining({
          status: 'error',
          message: expect.stringContaining('no patient details'),
        }),
      );
      expect(mockAsk).not.toHaveBeenCalled();
    });

    it('never sends a file from a chat that is not saved yet, or to the model', async () => {
      const post = jest.spyOn(axios, 'post');
      const { result } = renderHook(() => useMCPUIAction(), { wrapper });
      await act(() => result.current(upload));
      expect(post).not.toHaveBeenCalled();
      expect(mockAsk).not.toHaveBeenCalled();
      expect(showToast).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'error' }));
    });
  });
});
