import {
  getIssuanceStageBadge,
  isChiefEodRole,
  isRegionalDirectorRole,
  resolveIssuanceAction,
} from './issuanceApprovalHelpers';

describe('issuanceApprovalHelpers', () => {
  it('identifies Chief of EOD and Regional Director roles accurately', () => {
    expect(isChiefEodRole('Chief of EOD')).toBe(true);
    expect(isChiefEodRole('r07.chief_eod')).toBe(true);
    expect(isChiefEodRole('Evaluator')).toBe(false);

    expect(isRegionalDirectorRole('Regional Director')).toBe(true);
    expect(isRegionalDirectorRole('ntcr7.regional_director')).toBe(true);
    expect(isRegionalDirectorRole('Evaluator')).toBe(false);
  });

  it('keeps direct 1-step issuance when regional approval chain is disabled', () => {
    const res = resolveIssuanceAction({
      requireChain: false,
      stage: null,
      role: 'Evaluator',
      isAdmin: false,
      canIssueOrEvaluate: true,
    });
    expect(res).toEqual({
      label: 'Release Document',
      canAct: true,
      mode: 'direct',
    });
  });

  it('routes Evaluator -> Chief -> RD -> Evaluator actions when approval chain is enabled', () => {
    // 1. Evaluator prepares draft
    expect(
      resolveIssuanceAction({
        requireChain: true,
        stage: null,
        role: 'Evaluator',
        isAdmin: false,
        canIssueOrEvaluate: true,
      })
    ).toEqual({
      label: 'Prepare Issuance',
      canAct: true,
      mode: 'prepare',
    });

    // 2. While PendingChiefApproval: Evaluator waits, Chief reviews
    expect(
      resolveIssuanceAction({
        requireChain: true,
        stage: 'PendingChiefApproval',
        role: 'Evaluator',
        isAdmin: false,
        canIssueOrEvaluate: true,
      })
    ).toEqual({
      label: 'Awaiting Chief Review',
      canAct: false,
      mode: 'view_only',
    });

    expect(
      resolveIssuanceAction({
        requireChain: true,
        stage: 'PendingChiefApproval',
        role: 'Chief of EOD',
        isAdmin: false,
        canIssueOrEvaluate: false,
      })
    ).toEqual({
      label: 'Review Issuance (Chief)',
      canAct: true,
      mode: 'chief_review',
    });

    // 3. While PendingRdApproval: Chief waits, RD approves
    expect(
      resolveIssuanceAction({
        requireChain: true,
        stage: 'PendingRdApproval',
        role: 'Chief of EOD',
        isAdmin: false,
        canIssueOrEvaluate: false,
      })
    ).toEqual({
      label: 'Awaiting RD Approval',
      canAct: false,
      mode: 'view_only',
    });

    expect(
      resolveIssuanceAction({
        requireChain: true,
        stage: 'PendingRdApproval',
        role: 'Regional Director',
        isAdmin: false,
        canIssueOrEvaluate: false,
      })
    ).toEqual({
      label: 'Review & Approve (RD)',
      canAct: true,
      mode: 'rd_review',
    });

    // 4. Once ApprovedForRelease: Evaluator prints & releases
    expect(
      resolveIssuanceAction({
        requireChain: true,
        stage: 'ApprovedForRelease',
        role: 'Evaluator',
        isAdmin: false,
        canIssueOrEvaluate: true,
      })
    ).toEqual({
      label: 'Print & Release Document',
      canAct: true,
      mode: 'final_release',
    });
  });

  it('maps stage badges and step indices cleanly', () => {
    expect(getIssuanceStageBadge('Draft').stepIndex).toBe(0);
    expect(getIssuanceStageBadge('PendingChiefApproval').stepIndex).toBe(1);
    expect(getIssuanceStageBadge('PendingRdApproval').stepIndex).toBe(2);
    expect(getIssuanceStageBadge('ApprovedForRelease').stepIndex).toBe(3);
    expect(getIssuanceStageBadge('Released').stepIndex).toBe(4);
  });
});
