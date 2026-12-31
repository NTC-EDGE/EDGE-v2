import { normalizeApplicationStatus } from './applicationStatusHelpers';

describe('normalizeApplicationStatus', () => {
  it('maps Returned (Evaluator -> Client) to DECLINED', () => {
    expect(normalizeApplicationStatus('Returned')).toBe('DECLINED');
    expect(normalizeApplicationStatus('ReturnedToClient')).toBe('DECLINED');
    expect(normalizeApplicationStatus('Declined')).toBe('DECLINED');
  });

  it('maps internal bounces (ReturnedForEvaluation, ReturnedForOp) to FOR_EVALUATION, never DECLINED', () => {
    expect(normalizeApplicationStatus('ReturnedForEvaluation')).toBe('FOR_EVALUATION');
    expect(normalizeApplicationStatus('Returned_For_Evaluation')).toBe('FOR_EVALUATION');
    expect(normalizeApplicationStatus('ReturnedForOp')).toBe('FOR_EVALUATION');
    expect(normalizeApplicationStatus('Returned_For_Op')).toBe('FOR_EVALUATION');
  });

  it('keeps standard workflow statuses mapped properly', () => {
    expect(normalizeApplicationStatus('ForAccountant')).toBe('FOR_EVALUATION');
    expect(normalizeApplicationStatus('PendingPayment')).toBe('READY_FOR_PAYMENT');
    expect(normalizeApplicationStatus('ForIssuance')).toBe('FOR_APPROVAL');
    expect(normalizeApplicationStatus('Completed')).toBe('APPROVED');
  });
});
