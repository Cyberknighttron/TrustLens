import { DataCategoryId, SensitivityLevel, ReversibilityLevel } from '../types/trustlens';

export type { DataCategoryId, SensitivityLevel, ReversibilityLevel } from '../types/trustlens';

export type ActionCategory =
  | 'identity_verification'
  | 'financial_transaction'
  | 'location_sharing'
  | 'social_media_posting'
  | 'form_submission'
  | 'app_permission_grant'
  | 'data_upload'
  | 'account_creation';

export type RiskVector =
  | 'pii_leakage'
  | 'data_broker_resale'
  | 'biometric_correlation'
  | 'identity_theft'
  | 'inference_attacks'
  | 'profiling'
  | 'surveillance'
  | 'unauthorized_access'
  | 'credential_stuffing'
  | 'sim_swap';

export type MitigationAction =
  | 'masked_id'
  | 'strip_exif'
  | 'use_alias_email'
  | 'disable_location'
  | 'limit_permissions'
  | 'encrypted_transfer'
  | 'verify_recipient'
  | 'use_vpn'
  | 'temporary_phone'
  | 'redact_document'
  | 'request_deletion'
  | 'opt_out_sharing';

export interface RiskVectorDefinition {
  id: RiskVector;
  label: string;
  description: string;
  baseSeverity: number;
  affectedCategories: DataCategoryId[];
}

export interface MitigationDefinition {
  id: MitigationAction;
  label: string;
  description: string;
  reducesVectors: RiskVector[];
  reductionFactor: number;
  effortLevel: 'Low' | 'Medium' | 'High';
}

export interface ActionRiskProfile {
  actionCategory: ActionCategory;
  description: string;
  baseRiskVectors: RiskVector[];
  baseRiskScore: number;
  baseSensitivity: SensitivityLevel;
  requiredCategories: DataCategoryId[];
}

export interface WhatIfScenario {
  id: string;
  name: string;
  description: string;
  appliedMitigations: MitigationAction[];
  riskScoreDelta: number;
  sensitivityDelta: SensitivityLevel;
  affectedVectors: RiskVector[];
}

export interface PrivacyExposureScore {
  overallScore: number;
  maxPossibleScore: number;
  riskLevel: 'Minimal' | 'Low' | 'Moderate' | 'High' | 'Critical';
  vectorScores: Record<RiskVector, number>;
  categoryScores: Record<DataCategoryId, number>;
  appliedMitigations: MitigationAction[];
  whatIfScenarios: WhatIfScenario[];
}

export interface ActionToRiskMapping {
  action: string;
  category: ActionCategory;
  detectedCategories: DataCategoryId[];
  riskVectors: RiskVector[];
  baseExposureScore: PrivacyExposureScore;
  availableMitigations: MitigationAction[];
  whatIfTree: WhatIfNode[];
}

export interface WhatIfNode {
  id: string;
  label: string;
  mitigation: MitigationAction | null;
  children: WhatIfNode[];
  exposureScore: PrivacyExposureScore;
  isApplied: boolean;
  parentId: string | null;
}

const RISK_VECTORS: RiskVectorDefinition[] = [
  {
    id: 'pii_leakage',
    label: 'PII Leakage',
    description: 'Direct exposure of personally identifiable information to unauthorized parties',
    baseSeverity: 5,
    affectedCategories: ['name', 'email', 'phone', 'address', 'government_id'],
  },
  {
    id: 'data_broker_resale',
    label: 'Data Broker Resale',
    description: 'Collected data sold or shared with third-party data brokers for profiling',
    baseSeverity: 4,
    affectedCategories: ['email', 'phone', 'location', 'financial'],
  },
  {
    id: 'biometric_correlation',
    label: 'Biometric/Identity Correlation',
    description: 'Linking biometric or government ID data across databases for tracking',
    baseSeverity: 5,
    affectedCategories: ['government_id', 'financial'],
  },
  {
    id: 'identity_theft',
    label: 'Identity Theft',
    description: 'Risk of stolen identity credentials being used for fraud',
    baseSeverity: 5,
    affectedCategories: ['government_id', 'financial', 'name', 'address'],
  },
  {
    id: 'inference_attacks',
    label: 'Inference Attacks',
    description: 'Deriving sensitive information from seemingly innocuous data points',
    baseSeverity: 3,
    affectedCategories: ['location', 'email', 'phone'],
  },
  {
    id: 'profiling',
    label: 'Behavioral Profiling',
    description: 'Building detailed behavioral profiles for targeting or discrimination',
    baseSeverity: 4,
    affectedCategories: ['location', 'financial', 'email'],
  },
  {
    id: 'surveillance',
    label: 'Surveillance/Tracking',
    description: 'Continuous monitoring of movements, activities, or communications',
    baseSeverity: 4,
    affectedCategories: ['location'],
  },
  {
    id: 'unauthorized_access',
    label: 'Unauthorized Access',
    description: 'Data accessed by unauthorized parties due to breaches or misconfiguration',
    baseSeverity: 4,
    affectedCategories: ['financial', 'government_id', 'email', 'phone'],
  },
  {
    id: 'credential_stuffing',
    label: 'Credential Stuffing',
    description: 'Using leaked credentials to access other accounts',
    baseSeverity: 4,
    affectedCategories: ['email', 'phone'],
  },
  {
    id: 'sim_swap',
    label: 'SIM Swap Attack',
    description: 'Attacker takes over phone number to bypass 2FA',
    baseSeverity: 4,
    affectedCategories: ['phone'],
  },
];

const MITIGATIONS: MitigationDefinition[] = [
  {
    id: 'masked_id',
    label: 'Use Masked/Tokenized ID',
    description: 'Replace government ID with a tokenized or masked identifier',
    reducesVectors: ['biometric_correlation', 'identity_theft', 'pii_leakage'],
    reductionFactor: 0.7,
    effortLevel: 'Medium',
  },
  {
    id: 'strip_exif',
    label: 'Strip EXIF Metadata',
    description: 'Remove location, device, and timestamp metadata from images/files',
    reducesVectors: ['surveillance', 'inference_attacks', 'profiling'],
    reductionFactor: 0.6,
    effortLevel: 'Low',
  },
  {
    id: 'use_alias_email',
    label: 'Use Alias/Disposable Email',
    description: 'Use a forwarding alias or temporary email instead of primary address',
    reducesVectors: ['data_broker_resale', 'credential_stuffing', 'pii_leakage', 'profiling'],
    reductionFactor: 0.5,
    effortLevel: 'Low',
  },
  {
    id: 'disable_location',
    label: 'Disable Precise Location',
    description: 'Turn off GPS/precise location; use approximate city-level only',
    reducesVectors: ['surveillance', 'inference_attacks', 'profiling', 'pii_leakage'],
    reductionFactor: 0.7,
    effortLevel: 'Low',
  },
  {
    id: 'limit_permissions',
    label: 'Limit App Permissions',
    description: 'Grant only minimum necessary permissions; revoke after use',
    reducesVectors: ['unauthorized_access', 'surveillance', 'profiling', 'data_broker_resale'],
    reductionFactor: 0.5,
    effortLevel: 'Medium',
  },
  {
    id: 'encrypted_transfer',
    label: 'Use Encrypted Transfer',
    description: 'Ensure end-to-end encryption for data in transit (TLS 1.3, Signal, etc.)',
    reducesVectors: ['unauthorized_access', 'pii_leakage', 'credential_stuffing'],
    reductionFactor: 0.4,
    effortLevel: 'Low',
  },
  {
    id: 'verify_recipient',
    label: 'Verify Recipient Legitimacy',
    description: 'Independently verify organization through official channels before sharing',
    reducesVectors: ['identity_theft', 'unauthorized_access', 'data_broker_resale', 'pii_leakage'],
    reductionFactor: 0.8,
    effortLevel: 'High',
  },
  {
    id: 'use_vpn',
    label: 'Use VPN/Private Network',
    description: 'Mask IP address and encrypt network traffic',
    reducesVectors: ['surveillance', 'inference_attacks', 'profiling'],
    reductionFactor: 0.3,
    effortLevel: 'Low',
  },
  {
    id: 'temporary_phone',
    label: 'Use Temporary/VoIP Phone',
    description: 'Use a burner number or VoIP service for verification',
    reducesVectors: ['sim_swap', 'credential_stuffing', 'pii_leakage', 'data_broker_resale'],
    reductionFactor: 0.6,
    effortLevel: 'Medium',
  },
  {
    id: 'redact_document',
    label: 'Redact Sensitive Fields',
    description: 'Black out or remove unnecessary sensitive fields from documents',
    reducesVectors: ['pii_leakage', 'identity_theft', 'biometric_correlation'],
    reductionFactor: 0.7,
    effortLevel: 'Medium',
  },
  {
    id: 'request_deletion',
    label: 'Request Data Deletion',
    description: 'Exercise right to erasure under GDPR/CCPA/PDPA after purpose fulfilled',
    reducesVectors: ['data_broker_resale', 'profiling', 'unauthorized_access', 'pii_leakage'],
    reductionFactor: 0.5,
    effortLevel: 'High',
  },
  {
    id: 'opt_out_sharing',
    label: 'Opt Out of Data Sharing',
    description: 'Explicitly opt out of third-party sharing and marketing',
    reducesVectors: ['data_broker_resale', 'profiling', 'unauthorized_access'],
    reductionFactor: 0.4,
    effortLevel: 'Medium',
  },
];

const ACTION_PROFILES: ActionRiskProfile[] = [
  {
    actionCategory: 'identity_verification',
    description: 'Uploading government ID (Aadhaar, PAN, Passport, Driver License) to a third-party service',
    baseRiskVectors: ['pii_leakage', 'biometric_correlation', 'identity_theft', 'data_broker_resale', 'unauthorized_access'],
    baseRiskScore: 42,
    baseSensitivity: 'Critical',
    requiredCategories: ['government_id', 'name', 'address'],
  },
  {
    actionCategory: 'financial_transaction',
    description: 'Providing bank account, routing number, or payment card details for payouts or verification',
    baseRiskVectors: ['pii_leakage', 'identity_theft', 'unauthorized_access', 'credential_stuffing', 'data_broker_resale'],
    baseRiskScore: 40,
    baseSensitivity: 'Critical',
    requiredCategories: ['financial', 'name'],
  },
  {
    actionCategory: 'location_sharing',
    description: 'Sharing precise GPS location or enabling continuous location tracking on social media or apps',
    baseRiskVectors: ['surveillance', 'inference_attacks', 'profiling', 'pii_leakage', 'data_broker_resale'],
    baseRiskScore: 28,
    baseSensitivity: 'High',
    requiredCategories: ['location'],
  },
  {
    actionCategory: 'social_media_posting',
    description: 'Posting personal photos, life updates, or location check-ins on public social media',
    baseRiskVectors: ['pii_leakage', 'inference_attacks', 'profiling', 'data_broker_resale', 'surveillance'],
    baseRiskScore: 22,
    baseSensitivity: 'Moderate',
    requiredCategories: ['name', 'location', 'email'],
  },
  {
    actionCategory: 'form_submission',
    description: 'Filling out online forms with personal details (name, email, phone, address) for applications',
    baseRiskVectors: ['pii_leakage', 'data_broker_resale', 'credential_stuffing', 'unauthorized_access'],
    baseRiskScore: 20,
    baseSensitivity: 'Moderate',
    requiredCategories: ['name', 'email', 'phone', 'address'],
  },
  {
    actionCategory: 'app_permission_grant',
    description: 'Granting app permissions for contacts, camera, microphone, location, or storage',
    baseRiskVectors: ['unauthorized_access', 'surveillance', 'pii_leakage', 'data_broker_resale', 'profiling'],
    baseRiskScore: 25,
    baseSensitivity: 'High',
    requiredCategories: ['location', 'email', 'phone'],
  },
  {
    actionCategory: 'data_upload',
    description: 'Uploading documents, photos, or files containing personal information to cloud services',
    baseRiskVectors: ['pii_leakage', 'unauthorized_access', 'inference_attacks', 'data_broker_resale', 'biometric_correlation'],
    baseRiskScore: 30,
    baseSensitivity: 'High',
    requiredCategories: ['government_id', 'financial', 'address', 'name'],
  },
  {
    actionCategory: 'account_creation',
    description: 'Creating accounts with personal details on websites or services',
    baseRiskVectors: ['pii_leakage', 'credential_stuffing', 'data_broker_resale', 'unauthorized_access'],
    baseRiskScore: 18,
    baseSensitivity: 'Moderate',
    requiredCategories: ['name', 'email', 'phone'],
  },
];

function getRiskVector(vectorId: RiskVector): RiskVectorDefinition {
  return RISK_VECTORS.find(v => v.id === vectorId)!;
}

function getMitigation(mitigationId: MitigationAction): MitigationDefinition {
  return MITIGATIONS.find(m => m.id === mitigationId)!;
}

function getActionProfile(category: ActionCategory): ActionRiskProfile {
  return ACTION_PROFILES.find(p => p.actionCategory === category)!;
}

function calculateVectorScore(
  vector: RiskVector,
  categories: DataCategoryId[],
  appliedMitigations: MitigationAction[]
): number {
  const definition = getRiskVector(vector);
  let score = definition.baseSeverity;

  const hasAffectedCategory = definition.affectedCategories.some(c => categories.includes(c));
  if (!hasAffectedCategory) return 0;

  for (const mitigationId of appliedMitigations) {
    const mitigation = getMitigation(mitigationId);
    if (mitigation.reducesVectors.includes(vector)) {
      score *= (1 - mitigation.reductionFactor);
    }
  }

  return Math.max(0, Math.round(score * 10) / 10);
}

function calculateCategoryScore(
  category: DataCategoryId,
  appliedMitigations: MitigationAction[]
): number {
  const weights: Record<DataCategoryId, number> = {
    name: 1,
    email: 2,
    phone: 2,
    address: 3,
    government_id: 5,
    financial: 5,
    location: 3,
  };

  let score = weights[category];

  for (const mitigationId of appliedMitigations) {
    const mitigation = getMitigation(mitigationId);
    const affectsCategory = mitigation.reducesVectors.some(v =>
      getRiskVector(v).affectedCategories.includes(category)
    );
    if (affectsCategory) {
      score *= (1 - mitigation.reductionFactor * 0.5);
    }
  }

  return Math.max(0, Math.round(score * 10) / 10);
}

function determineRiskLevel(score: number, maxScore: number): 'Minimal' | 'Low' | 'Moderate' | 'High' | 'Critical' {
  const ratio = score / maxScore;
  if (ratio >= 0.8) return 'Critical';
  if (ratio >= 0.6) return 'High';
  if (ratio >= 0.4) return 'Moderate';
  if (ratio >= 0.2) return 'Low';
  return 'Minimal';
}

function determineSensitivity(score: number): SensitivityLevel {
  if (score >= 35) return 'Critical';
  if (score >= 25) return 'High';
  if (score >= 15) return 'Moderate';
  return 'Low';
}

export function calculatePrivacyExposureScore(
  categories: DataCategoryId[],
  appliedMitigations: MitigationAction[] = []
): PrivacyExposureScore {
  const vectorScores: Record<RiskVector, number> = {} as Record<RiskVector, number>;
  for (const vector of RISK_VECTORS.map(v => v.id)) {
    vectorScores[vector] = calculateVectorScore(vector, categories, appliedMitigations);
  }

  const categoryScores: Record<DataCategoryId, number> = {} as Record<DataCategoryId, number>;
  for (const category of categories) {
    categoryScores[category] = calculateCategoryScore(category, appliedMitigations);
  }

  const overallScore = Object.values(vectorScores).reduce((sum, s) => sum + s, 0);
  const maxPossibleScore = RISK_VECTORS.reduce((sum, v) => sum + v.baseSeverity, 0);
  const riskLevel = determineRiskLevel(overallScore, maxPossibleScore);
  const sensitivity = determineSensitivity(overallScore);

  const availableMitigations = MITIGATIONS.filter(m =>
    m.reducesVectors.some(v => vectorScores[v] > 0) &&
    !appliedMitigations.includes(m.id)
  );

  const whatIfScenarios: WhatIfScenario[] = availableMitigations.map(mitigation => {
    const newMitigations = [...appliedMitigations, mitigation.id];
    const newScore = calculatePrivacyExposureScore(categories, newMitigations);
    return {
      id: `whatif-${mitigation.id}`,
      name: mitigation.label,
      description: mitigation.description,
      appliedMitigations: newMitigations,
      riskScoreDelta: newScore.overallScore - overallScore,
      sensitivityDelta: newScore.riskLevel !== riskLevel ? newScore.riskLevel as SensitivityLevel : sensitivity,
      affectedVectors: mitigation.reducesVectors,
    };
  });

  return {
    overallScore,
    maxPossibleScore,
    riskLevel,
    vectorScores,
    categoryScores,
    appliedMitigations,
    whatIfScenarios,
  };
}

export function analyzeActionToRisk(
  actionDescription: string,
  detectedCategories: DataCategoryId[]
): ActionToRiskMapping {
  const actionLower = actionDescription.toLowerCase();

  let bestMatch: ActionRiskProfile = ACTION_PROFILES[0];
  let bestScore = 0;

  for (const profile of ACTION_PROFILES) {
    let score = 0;
    for (const keyword of profile.description.toLowerCase().split(' ')) {
      if (keyword.length > 3 && actionLower.includes(keyword)) score++;
    }
    for (const cat of profile.requiredCategories) {
      if (detectedCategories.includes(cat)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = profile;
    }
  }

  const baseExposureScore = calculatePrivacyExposureScore(bestMatch.requiredCategories, []);
  const availableMitigations = MITIGATIONS.filter(m =>
    m.reducesVectors.some(v => baseExposureScore.vectorScores[v] > 0)
  ).map(m => m.id);

  const whatIfTree = buildWhatIfTree(baseExposureScore, availableMitigations);

  return {
    action: actionDescription,
    category: bestMatch.actionCategory,
    detectedCategories: bestMatch.requiredCategories,
    riskVectors: bestMatch.baseRiskVectors,
    baseExposureScore,
    availableMitigations,
    whatIfTree,
  };
}

function buildWhatIfTree(
  baseScore: PrivacyExposureScore,
  availableMitigations: MitigationAction[]
): WhatIfNode[] {
  const root: WhatIfNode = {
    id: 'root',
    label: 'Base Scenario',
    mitigation: null,
    children: [],
    exposureScore: baseScore,
    isApplied: false,
    parentId: null,
  };

  for (const mitigationId of availableMitigations) {
    const mitigation = getMitigation(mitigationId);
    const newScore = calculatePrivacyExposureScore(
      Object.keys(baseScore.categoryScores) as DataCategoryId[],
      [...baseScore.appliedMitigations, mitigationId]
    );

    const node: WhatIfNode = {
      id: `node-${mitigationId}`,
      label: mitigation.label,
      mitigation: mitigationId,
      children: [],
      exposureScore: newScore,
      isApplied: false,
      parentId: 'root',
    };

    const secondLevelMitigations = availableMitigations.filter(m => m !== mitigationId);
    for (const secondMitigationId of secondLevelMitigations) {
      const secondMitigation = getMitigation(secondMitigationId);
      const secondScore = calculatePrivacyExposureScore(
        Object.keys(baseScore.categoryScores) as DataCategoryId[],
        [...baseScore.appliedMitigations, mitigationId, secondMitigationId]
      );

      node.children.push({
        id: `node-${mitigationId}-${secondMitigationId}`,
        label: `${mitigation.label} + ${secondMitigation.label}`,
        mitigation: secondMitigationId,
        children: [],
        exposureScore: secondScore,
        isApplied: false,
        parentId: node.id,
      });
    }

    root.children.push(node);
  }

  return [root];
}

export function getAvailableMitigations(): MitigationDefinition[] {
  return MITIGATIONS;
}

export function getRiskVectorDefinitions(): RiskVectorDefinition[] {
  return RISK_VECTORS;
}

export function getActionProfiles(): ActionRiskProfile[] {
  return ACTION_PROFILES;
}

export function applyMitigation(
  currentScore: PrivacyExposureScore,
  mitigationId: MitigationAction
): PrivacyExposureScore {
  const categories = Object.keys(currentScore.categoryScores) as DataCategoryId[];
  const newMitigations = [...currentScore.appliedMitigations, mitigationId];
  return calculatePrivacyExposureScore(categories, newMitigations);
}

export function removeMitigation(
  currentScore: PrivacyExposureScore,
  mitigationId: MitigationAction
): PrivacyExposureScore {
  const categories = Object.keys(currentScore.categoryScores) as DataCategoryId[];
  const newMitigations = currentScore.appliedMitigations.filter(m => m !== mitigationId);
  return calculatePrivacyExposureScore(categories, newMitigations);
}

export function getReversibilityLevel(
  categories: DataCategoryId[],
  hasDeletionPolicy: boolean,
  appliedMitigations: MitigationAction[]
): ReversibilityLevel {
  const hasCritical = categories.includes('government_id') || categories.includes('financial');
  const hasHigh = categories.includes('address') || categories.includes('location');

  if (hasCritical) {
    if (appliedMitigations.includes('masked_id') || appliedMitigations.includes('redact_document')) {
      return hasDeletionPolicy ? 'Moderate' : 'Low';
    }
    return hasDeletionPolicy ? 'Low' : 'Very Low';
  }

  if (hasHigh) {
    if (appliedMitigations.includes('strip_exif') || appliedMitigations.includes('disable_location')) {
      return hasDeletionPolicy ? 'High' : 'Moderate';
    }
    return hasDeletionPolicy ? 'Moderate' : 'Low';
  }

  return hasDeletionPolicy ? 'High' : 'Moderate';
}