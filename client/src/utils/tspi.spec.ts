import type { UIActionResult } from '@mcp-ui/client';
import {
  isTspiIntent,
  getTspiUpload,
  tspiUploadForm,
  getTspiPdfReportId,
  getTspiOpenPatient,
  getTspiConfirmation,
  getAttachmentFilename,
} from './tspi';

const REPORT_ID = '0f34c5c43a2a499598bef3a73e7aeb54';

describe('getTspiPdfReportId', () => {
  it('reads the report id from the Download PDF prompt', () => {
    const result: UIActionResult = {
      type: 'prompt',
      payload: { prompt: `Create and give me the PDF for report ${REPORT_ID}.` },
    };
    expect(getTspiPdfReportId(result)).toBe(REPORT_ID);
  });

  it('reads the report id from intent and tool actions', () => {
    expect(
      getTspiPdfReportId({
        type: 'intent',
        payload: { intent: 'download_pdf', params: { report_id: REPORT_ID } },
      }),
    ).toBe(REPORT_ID);
    expect(
      getTspiPdfReportId({
        type: 'tool',
        payload: { toolName: 'tspi_download_pdf', params: { reportId: REPORT_ID } },
      }),
    ).toBe(REPORT_ID);
  });

  it('leaves every other button to the model', () => {
    expect(
      getTspiPdfReportId({
        type: 'prompt',
        payload: { prompt: 'Generate the TSPI report for case TSPI-261008-0214-01' },
      }),
    ).toBeUndefined();
    expect(
      getTspiPdfReportId({
        type: 'prompt',
        payload: { prompt: `Approve report ${REPORT_ID} (confirmed with the Approve button)` },
      }),
    ).toBeUndefined();
    expect(
      getTspiPdfReportId({
        type: 'intent',
        payload: { intent: 'download_pdf', params: { report_id: '../../etc' } },
      }),
    ).toBeUndefined();
  });
});

describe('getAttachmentFilename', () => {
  it('uses the server file name when present', () => {
    expect(getAttachmentFilename('attachment; filename="TSPI_A_B_DRAFT.pdf"', 'x.pdf')).toBe(
      'TSPI_A_B_DRAFT.pdf',
    );
    expect(getAttachmentFilename(undefined, 'x.pdf')).toBe('x.pdf');
  });
});

describe('M04 click intents', () => {
  const SHA = 'ab'.repeat(32);
  const confirmIntent = (params: Record<string, unknown>): UIActionResult => ({
    type: 'intent',
    payload: { intent: 'tspi.confirmation', params },
  });

  it('recognizes Confirm and Cancel', () => {
    expect(
      getTspiConfirmation(
        confirmIntent({ confirmation_id: 'c-1', payload_sha256: SHA, decision: 'confirm' }),
      ),
    ).toEqual({ confirmationId: 'c-1', decision: 'confirm', payloadSha256: SHA });
    expect(
      getTspiConfirmation(
        confirmIntent({ confirmation_id: 'c-1', payload_sha256: SHA, decision: 'cancel' }),
      )?.decision,
    ).toBe('cancel');
  });

  it('ignores malformed or foreign confirmations', () => {
    expect(
      getTspiConfirmation(
        confirmIntent({ confirmation_id: 'c-1', payload_sha256: 'short', decision: 'confirm' }),
      ),
    ).toBeUndefined();
    expect(
      getTspiConfirmation(
        confirmIntent({ confirmation_id: 'c-1', payload_sha256: SHA, decision: 'approve' }),
      ),
    ).toBeUndefined();
    expect(
      getTspiConfirmation({
        type: 'prompt',
        payload: { prompt: 'I confirmed with the Confirm button' },
      }),
    ).toBeUndefined();
  });

  it('recognizes Open and keeps every tspi.* intent away from the model', () => {
    const open: UIActionResult = {
      type: 'intent',
      payload: {
        intent: 'tspi.open_patient',
        params: { patient_id: 'p-1', patient_number: 'C-1' },
      },
    };
    expect(getTspiOpenPatient(open)).toEqual({ patientId: 'p-1', patientNumber: 'C-1' });
    expect(isTspiIntent(open)).toBe(true);
    expect(isTspiIntent(confirmIntent({}))).toBe(true);
    expect(isTspiIntent({ type: 'intent', payload: { intent: 'download_pdf', params: {} } })).toBe(
      false,
    );
  });
});

describe('getTspiUpload', () => {
  const b64 = Buffer.from('%PDF-1.7 hello').toString('base64');
  const knowledge = (params: Record<string, unknown>): UIActionResult => ({
    type: 'intent',
    payload: { intent: 'tspi.upload_knowledge', params },
  });

  it('reads a patient document upload with the patient it was shown for', () => {
    const action = getTspiUpload({
      type: 'intent',
      payload: {
        intent: 'tspi.upload_document',
        params: {
          patient_id: 'p-1',
          kind: 'lab',
          title: null,
          filename: 'report.pdf',
          mime: 'application/pdf',
          size: 14,
          data_b64: b64,
        },
      },
    });
    expect(action).toEqual({
      target: 'patient_document',
      filename: 'report.pdf',
      mime: 'application/pdf',
      dataB64: b64,
      fields: { patientId: 'p-1', kind: 'lab' },
    });
  });

  it('reads a knowledge upload with its citation and attestation', () => {
    const action = getTspiUpload(
      knowledge({
        title: 'Formula K',
        kind: 'module',
        collection: null,
        evidence_level: null,
        replaces: null,
        citation: { authors: 'Lee K', year: '2023' },
        attested_no_patient_data: true,
        filename: 'k.md',
        mime: 'text/markdown',
        data_b64: b64,
      }),
    );
    expect(action?.target).toBe('knowledge');
    expect(action?.fields).toEqual({
      title: 'Formula K',
      kind: 'module',
      citation: JSON.stringify({ authors: 'Lee K', year: '2023' }),
      attestedNoPatientData: 'true',
    });
  });

  it('only sends the attestation when it is exactly true', () => {
    const action = getTspiUpload(
      knowledge({ title: 'T', filename: 'k.md', data_b64: b64, attested_no_patient_data: 'yes' }),
    );
    expect(action?.fields.attestedNoPatientData).toBeUndefined();
  });

  it('ignores malformed uploads and other intents', () => {
    expect(getTspiUpload(knowledge({ filename: 'k.md', data_b64: 'not base64!' }))).toBeUndefined();
    expect(getTspiUpload(knowledge({ data_b64: b64 }))).toBeUndefined();
    expect(getTspiUpload(knowledge({ filename: 'k.md', data_b64: '' }))).toBeUndefined();
    expect(
      getTspiUpload({ type: 'intent', payload: { intent: 'tspi.upload_other', params: {} } }),
    ).toBeUndefined();
    expect(getTspiUpload({ type: 'prompt', payload: { prompt: 'upload' } })).toBeUndefined();
  });

  it('builds the multipart body with the decoded file and the conversation', async () => {
    const action = getTspiUpload(
      knowledge({ title: 'T', filename: 'k.pdf', mime: 'application/pdf', data_b64: b64 }),
    );
    const form = tspiUploadForm(action!, 'cnv-1');
    expect(form.get('conversationId')).toBe('cnv-1');
    expect(form.get('title')).toBe('T');
    const file = form.get('file') as File;
    expect(file.name).toBe('k.pdf');
    expect(file.type).toBe('application/pdf');
    expect(file.size).toBe(14);
  });
});
