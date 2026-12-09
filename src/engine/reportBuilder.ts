import type {
  ClaimAnalysisResult,
  PrivacyAnalysisResult,
  DataProvenance,
  ReportFindingItem,
  UnifiedTrustLensReport,
  WhatIfScenarioOutcome,
} from '../types/trustlens';

import {
  claimAnalysisForReport,
  safeClaimReportTitle,
} from '../workspace/claimRetention';

let reportSequence = 0;

export function buildUnifiedReport(params: {
  title: string;
  isDemoScenario: boolean;
  provenance?: DataProvenance;
  claimAnalysis: ClaimAnalysisResult | null;
  privacyAnalysis: PrivacyAnalysisResult | null;
  whatIfOutcomes: WhatIfScenarioOutcome[];
  includeOriginalClaimText?: boolean;
}): UnifiedTrustLensReport {
  const {
    title,
    isDemoScenario,
    privacyAnalysis,
    whatIfOutcomes,
  } = params;

  const includeOriginalClaimText =
    params.includeOriginalClaimText === true;

  const claimAnalysis = params.claimAnalysis
    ? claimAnalysisForReport(
        params.claimAnalysis,
        includeOriginalClaimText
      )
    : null;

  const provenance =
    params.provenance ??
    (
      isDemoScenario ||
      claimAnalysis?.provenance === 'demo' ||
      privacyAnalysis?.provenance === 'demo'
        ? 'demo'
        : claimAnalysis?.provenance === 'benchmark' ||
            privacyAnalysis?.provenance === 'benchmark'
          ? 'benchmark'
          : 'real_user'
    );

  const confirmedFindings: ReportFindingItem[] = [];
  const inferredFindings: ReportFindingItem[] = [];
  const unknownFindings: ReportFindingItem[] = [];

  // Claim findings
  if (claimAnalysis) {
    if (claimAnalysis.subclaims.length > 0) {
      for (const sc of claimAnalysis.subclaims) {
        const sourceTag =
          claimAnalysis.sourceMode === 'Live Evidence Retrieval'
            ? 'Live Evidence Retrieval'
            : claimAnalysis.sourceMode === 'Live Evidence Retrieval Unavailable'
              ? 'Retrieval Unavailable'
              : 'DEMO DATA';

        const claimDescription = includeOriginalClaimText
          ? `("${sc.text}")`
          : '(original claim text not retained)';

        const statement =
          sc.verdict === 'Disputed'
            ? `Subclaim ${sc.id} ${claimDescription} has verdict Disputed (Evidence Match: ${sc.evidenceMatch} via ${sourceTag}).`
            : sc.verdict === 'Supported'
              ? `Subclaim ${sc.id} ${claimDescription} has verdict Supported (Evidence Match: ${sc.evidenceMatch} via ${sourceTag}).`
              : `Subclaim ${sc.id} ${claimDescription} is Inconclusive (Evidence Match: ${sc.evidenceMatch} via ${sourceTag}).`;

        const item: ReportFindingItem = {
          category: 'Claim',
          statement,
          uncertainty: sc.evidenceMatch,
        };

        if (sc.evidenceMatch === 'CONFIRMED') {
          confirmedFindings.push(item);
        } else if (sc.evidenceMatch === 'INFERRED') {
          inferredFindings.push(item);
        } else {
          unknownFindings.push(item);
        }
      }
    } else {
      const claimItem: ReportFindingItem = {
        category: 'Claim',
        statement: includeOriginalClaimText
          ? `Claim verdict is "${claimAnalysis.verdict}" (Evidence Match: ${claimAnalysis.evidenceMatchStatus}) — ${claimAnalysis.explanation}`
          : `Claim analysis verdict is "${claimAnalysis.verdict}" (Evidence Match: ${claimAnalysis.evidenceMatchStatus}). Original claim text was not retained.`,
        uncertainty: claimAnalysis.evidenceMatchStatus,
      };

      if (claimAnalysis.evidenceMatchStatus === 'CONFIRMED') {
        confirmedFindings.push(claimItem);
      } else if (claimAnalysis.evidenceMatchStatus === 'INFERRED') {
        inferredFindings.push(claimItem);
      } else {
        unknownFindings.push(claimItem);
      }
    }
  } else {
    unknownFindings.push({
      category: 'Claim',
      statement: 'No claim or URL has been analyzed yet.',
      uncertainty: 'UNKNOWN',
    });
  }

  // Privacy findings
  if (privacyAnalysis) {
    for (const cat of privacyAnalysis.detectedCategories) {
      const catItem: ReportFindingItem = {
        category: 'Privacy',
        statement: `${cat.label} (${cat.sensitivity} individual sensitivity) detected via indicators: ${cat.matchedIndicators.join(', ')}.`,
        uncertainty: cat.uncertainty,
      };

      if (cat.uncertainty === 'CONFIRMED') {
        confirmedFindings.push(catItem);
      } else if (cat.uncertainty === 'INFERRED') {
        inferredFindings.push(catItem);
      } else {
        unknownFindings.push(catItem);
      }
    }

    // Retention findings are rule-based inferences.
    privacyAnalysis.findings
      .filter((finding) => finding.id === 'PF-INF-RET')
      .forEach((finding) => {
        inferredFindings.push({
          category: 'Privacy',
          statement: finding.statement,
          uncertainty: finding.uncertainty,
        });
      });

    // Aggregate risk is an inferred assessment, not a confirmed fact.
    inferredFindings.push({
      category: 'Privacy',
      statement: `Aggregate privacy risk rated ${privacyAnalysis.overallSensitivity} (score ${privacyAnalysis.riskScore}/${privacyAnalysis.maxPossibleScore} across ${privacyAnalysis.detectedCategories.length} detected categories).`,
      uncertainty: 'INFERRED',
    });

    if (privacyAnalysis.missingDisclosures.length > 0) {
      unknownFindings.push({
        category: 'Privacy',
        statement: `Undisclosed privacy practices in submitted text: ${privacyAnalysis.missingDisclosures.join('; ')}.`,
        uncertainty: 'UNKNOWN',
      });
    }
  } else {
    unknownFindings.push({
      category: 'Privacy',
      statement: 'No form or privacy notice text has been analyzed yet.',
      uncertainty: 'UNKNOWN',
    });
  }

  // What-If scenario findings
  for (const scenario of whatIfOutcomes) {
    const item: ReportFindingItem = {
      category: 'Scenario',
      statement: `${scenario.title}: Reversibility is ${scenario.reversibility}. ${scenario.reversibilityRationale}`,
      uncertainty: scenario.uncertainty,
    };

    if (scenario.uncertainty === 'CONFIRMED') {
      confirmedFindings.push(item);
    } else if (scenario.uncertainty === 'INFERRED') {
      inferredFindings.push(item);
    } else {
      unknownFindings.push(item);
    }
  }

  // Recommendations
  const recommendations: string[] = [];

  if (claimAnalysis?.verdict === 'Disputed') {
    recommendations.push(
      `Pause before trusting or submitting personal data: the analyzed claim conflicted with ${
        claimAnalysis.sourceMode === 'Live Evidence Retrieval'
          ? 'retrieved public evidence summaries'
          : claimAnalysis.sourceMode === 'Live Evidence Retrieval Unavailable'
            ? 'unavailable evidence retrieval'
            : 'historical DEMO DATA evidence entries'
      }.`
    );
  } else if (
    !claimAnalysis ||
    claimAnalysis.verdict === 'Inconclusive'
  ) {
    recommendations.push(
      'Independently verify the organization through official institutional directories before trusting unverified claims.'
    );
  }

  if (
    privacyAnalysis?.detectedCategories.some(
      (category) => category.categoryId === 'government_id'
    )
  ) {
    recommendations.push(
      'Do not upload or enter Government ID numbers on unverified web forms; request an accredited institutional verification alternative.'
    );
  }

  if (
    privacyAnalysis?.detectedCategories.some(
      (category) => category.categoryId === 'financial'
    )
  ) {
    recommendations.push(
      'Withhold bank account, routing, or payment card information during initial eligibility screening.'
    );
  }

  if (
    privacyAnalysis &&
    privacyAnalysis.missingDisclosures.length > 0
  ) {
    recommendations.push(
      'Look for explicit retention limits, third-party sharing restrictions, and a consent-withdrawal contact before proceeding.'
    );
  }

  if (
    privacyAnalysis?.detectedCategories.some(
      (category) =>
        category.categoryId === 'email' ||
        category.categoryId === 'phone'
    )
  ) {
    recommendations.push(
      'Use a dedicated secondary or alias email address to limit cross-service tracking and spam exposure.'
    );
  }

  if (recommendations.length === 0) {
    recommendations.push(
      'Complete both Claim Verification and Privacy Risk Assessment to receive tailored risk-mitigation steps.'
    );
  }

  return {
    id: `RPT-${Date.now().toString(36).toUpperCase()}-${(++reportSequence).toString(36).toUpperCase()}`,
    title: safeClaimReportTitle(
      title,
      params.claimAnalysis,
      includeOriginalClaimText
    ),
    generatedAt: new Date().toISOString(),
    provenance,
    isDemoScenario: provenance === 'demo',
    claimAnalysis,
    privacyAnalysis,
    whatIfOutcomes,
    confirmedFindings,
    inferredFindings,
    unknownFindings,
    recommendations,
  };
}