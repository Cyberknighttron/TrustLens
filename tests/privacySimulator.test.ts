import { describe, it, expect } from 'vitest';
import {
  calculatePrivacyExposureScore,
  analyzeActionToRisk,
  applyMitigation,
  removeMitigation,
  getAvailableMitigations,
  getRiskVectorDefinitions,
  getActionProfiles,
  getReversibilityLevel,
  MitigationAction,
  RiskVector,
  DataCategoryId,
} from '../src/engine/privacySimulator';

describe('privacySimulator', () => {
  describe('calculatePrivacyExposureScore', () => {
    it('should return baseline score for government_id and financial categories', () => {
      const categories: DataCategoryId[] = ['government_id', 'financial'];
      const score = calculatePrivacyExposureScore(categories, []);

      expect(score.overallScore).toBeGreaterThan(30);
      expect(score.riskLevel).toBe('Critical');
      expect(score.categoryScores.government_id).toBe(5);
      expect(score.categoryScores.financial).toBe(5);
    });

    it('should return lower score for name and email only', () => {
      const categories: DataCategoryId[] = ['name', 'email'];
      const score = calculatePrivacyExposureScore(categories, []);

      expect(score.overallScore).toBeLessThan(15);
      expect(score.riskLevel).toBe('Low');
      expect(score.categoryScores.name).toBe(1);
      expect(score.categoryScores.email).toBe(2);
    });

    it('should reduce score when mitigations are applied', () => {
      const categories: DataCategoryId[] = ['government_id', 'financial', 'name'];
      const baselineScore = calculatePrivacyExposureScore(categories, []);
      const mitigatedScore = calculatePrivacyExposureScore(categories, ['masked_id', 'redact_document']);

      expect(mitigatedScore.overallScore).toBeLessThan(baselineScore.overallScore);
      expect(mitigatedScore.appliedMitigations).toContain('masked_id');
      expect(mitigatedScore.appliedMitigations).toContain('redact_document');
    });

    it('should generate what-if scenarios for available mitigations', () => {
      const categories: DataCategoryId[] = ['government_id', 'email'];
      const score = calculatePrivacyExposureScore(categories, []);

      expect(score.whatIfScenarios.length).toBeGreaterThan(0);
      score.whatIfScenarios.forEach(scenario => {
        expect(scenario.id).toBeDefined();
        expect(scenario.name).toBeDefined();
        expect(scenario.appliedMitigations.length).toBe(1);
        expect(typeof scenario.riskScoreDelta).toBe('number');
      });
    });

    it('should handle empty categories array', () => {
      const score = calculatePrivacyExposureScore([], []);

      expect(score.overallScore).toBe(0);
      expect(score.riskLevel).toBe('Minimal');
      expect(Object.keys(score.categoryScores)).toHaveLength(0);
    });

    it('should calculate vector scores for relevant risk vectors', () => {
      const categories: DataCategoryId[] = ['government_id', 'financial'];
      const score = calculatePrivacyExposureScore(categories, []);

      const relevantVectors = Object.entries(score.vectorScores)
        .filter(([_, value]) => value > 0)
        .map(([key]) => key);

      expect(relevantVectors).toContain('identity_theft');
      expect(relevantVectors).toContain('biometric_correlation');
      expect(relevantVectors).toContain('pii_leakage');
    });
  });

  describe('analyzeActionToRisk', () => {
    it('should map identity verification action to correct risk profile', () => {
      const action = 'Uploading my Aadhaar and PAN to a third-party loan app';
      const categories: DataCategoryId[] = ['government_id', 'financial', 'name'];
      const result = analyzeActionToRisk(action, categories);

      expect(result.action).toBe(action);
      expect(result.category).toBe('identity_verification');
      expect(result.detectedCategories).toContain('government_id');
      expect(result.detectedCategories).toContain('financial');
      expect(result.baseExposureScore.overallScore).toBeGreaterThan(30);
    });

    it('should map financial transaction action correctly', () => {
      const action = 'Providing bank account details for direct payout';
      const categories: DataCategoryId[] = ['financial', 'name'];
      const result = analyzeActionToRisk(action, categories);

      expect(result.category).toBe('financial_transaction');
      expect(result.detectedCategories).toContain('financial');
      expect(result.baseExposureScore.riskLevel).toBe('Critical');
    });

    it('should map location sharing action correctly', () => {
      const action = 'Sharing live GPS location on Instagram';
      const categories: DataCategoryId[] = ['location'];
      const result = analyzeActionToRisk(action, categories);

      expect(result.category).toBe('location_sharing');
      expect(result.baseExposureScore.riskLevel).toBe('High');
    });

    it('should build what-if tree with mitigation nodes', () => {
      const action = 'Uploading government ID to loan app';
      const categories: DataCategoryId[] = ['government_id', 'name'];
      const result = analyzeActionToRisk(action, categories);

      expect(result.whatIfTree.length).toBe(1);
      expect(result.whatIfTree[0].id).toBe('root');
      expect(result.whatIfTree[0].children.length).toBeGreaterThan(0);
      result.whatIfTree[0].children.forEach(child => {
        expect(child.mitigation).toBeDefined();
        expect(child.exposureScore).toBeDefined();
      });
    });
  });

  describe('applyMitigation', () => {
    it('should apply mitigation and recalculate score', () => {
      const categories: DataCategoryId[] = ['government_id', 'email'];
      const baseScore = calculatePrivacyExposureScore(categories, []);
      const newScore = applyMitigation(baseScore, 'masked_id');

      expect(newScore.appliedMitigations).toContain('masked_id');
      expect(newScore.overallScore).toBeLessThanOrEqual(baseScore.overallScore);
    });

    it('should not duplicate mitigation if already applied', () => {
      const categories: DataCategoryId[] = ['government_id'];
      const baseScore = calculatePrivacyExposureScore(categories, ['masked_id']);
      const newScore = applyMitigation(baseScore, 'masked_id');

      expect(newScore.appliedMitigations.filter(m => m === 'masked_id')).toHaveLength(1);
    });
  });

  describe('removeMitigation', () => {
    it('should remove mitigation and recalculate score', () => {
      const categories: DataCategoryId[] = ['government_id', 'email'];
      const baseScore = calculatePrivacyExposureScore(categories, ['masked_id', 'use_alias_email']);
      const newScore = removeMitigation(baseScore, 'masked_id');

      expect(newScore.appliedMitigations).not.toContain('masked_id');
      expect(newScore.appliedMitigations).toContain('use_alias_email');
      expect(newScore.overallScore).toBeGreaterThanOrEqual(baseScore.overallScore);
    });
  });

  describe('getAvailableMitigations', () => {
    it('should return all defined mitigations', () => {
      const mitigations = getAvailableMitigations();

      expect(mitigations.length).toBeGreaterThan(10);
      expect(mitigations.some(m => m.id === 'masked_id')).toBe(true);
      expect(mitigations.some(m => m.id === 'strip_exif')).toBe(true);
      expect(mitigations.some(m => m.id === 'use_alias_email')).toBe(true);
      expect(mitigations.some(m => m.id === 'verify_recipient')).toBe(true);
    });

    it('should have required properties for each mitigation', () => {
      const mitigations = getAvailableMitigations();

      mitigations.forEach(m => {
        expect(m.id).toBeDefined();
        expect(m.label).toBeDefined();
        expect(m.description).toBeDefined();
        expect(m.reducesVectors.length).toBeGreaterThan(0);
        expect(m.reductionFactor).toBeGreaterThan(0);
        expect(m.reductionFactor).toBeLessThanOrEqual(1);
        expect(['Low', 'Medium', 'High']).toContain(m.effortLevel);
      });
    });
  });

  describe('getRiskVectorDefinitions', () => {
    it('should return all defined risk vectors', () => {
      const vectors = getRiskVectorDefinitions();

      expect(vectors.length).toBe(10);
      expect(vectors.some(v => v.id === 'pii_leakage')).toBe(true);
      expect(vectors.some(v => v.id === 'identity_theft')).toBe(true);
      expect(vectors.some(v => v.id === 'biometric_correlation')).toBe(true);
      expect(vectors.some(v => v.id === 'data_broker_resale')).toBe(true);
    });

    it('should have required properties for each vector', () => {
      const vectors = getRiskVectorDefinitions();

      vectors.forEach(v => {
        expect(v.id).toBeDefined();
        expect(v.label).toBeDefined();
        expect(v.description).toBeDefined();
        expect(v.baseSeverity).toBeGreaterThan(0);
        expect(v.affectedCategories.length).toBeGreaterThan(0);
      });
    });
  });

  describe('getActionProfiles', () => {
    it('should return all defined action profiles', () => {
      const profiles = getActionProfiles();

      expect(profiles.length).toBe(8);
      expect(profiles.some(p => p.actionCategory === 'identity_verification')).toBe(true);
      expect(profiles.some(p => p.actionCategory === 'financial_transaction')).toBe(true);
      expect(profiles.some(p => p.actionCategory === 'location_sharing')).toBe(true);
      expect(profiles.some(p => p.actionCategory === 'social_media_posting')).toBe(true);
    });
  });

  describe('getReversibilityLevel', () => {
    it('should return Very Low for critical categories without deletion policy', () => {
      const level = getReversibilityLevel(['government_id', 'financial'], false, []);
      expect(level).toBe('Very Low');
    });

    it('should return Low for critical categories with deletion policy', () => {
      const level = getReversibilityLevel(['government_id', 'financial'], true, []);
      expect(level).toBe('Low');
    });

    it('should improve with masked_id mitigation', () => {
      const levelWithout = getReversibilityLevel(['government_id'], false, []);
      const levelWith = getReversibilityLevel(['government_id'], false, ['masked_id']);
      expect(['Low', 'Moderate', 'High']).toContain(levelWith);
    });

    it('should return High for minimal categories with deletion policy', () => {
      const level = getReversibilityLevel(['name', 'email'], true, []);
      expect(level).toBe('High');
    });
  });

  describe('Mitigation reduction factors', () => {
    it('should have reasonable reduction factors', () => {
      const mitigations = getAvailableMitigations();

      mitigations.forEach(m => {
        expect(m.reductionFactor).toBeGreaterThan(0.2);
        expect(m.reductionFactor).toBeLessThanOrEqual(0.8);
      });
    });

    it('verify_recipient should have highest reduction factor', () => {
      const mitigations = getAvailableMitigations();
      const verifyRecipient = mitigations.find(m => m.id === 'verify_recipient');
      const maskedId = mitigations.find(m => m.id === 'masked_id');

      expect(verifyRecipient?.reductionFactor).toBeGreaterThan(maskedId?.reductionFactor || 0);
    });
  });

  describe('End-to-end what-if simulation', () => {
    it('should simulate complete what-if flow for government ID upload', () => {
      const action = 'Uploading Aadhaar to loan app';
      const categories: DataCategoryId[] = ['government_id', 'name', 'address'];
      const result = analyzeActionToRisk(action, categories);

      expect(result.baseExposureScore.riskLevel).toBe('Critical');

      const afterMaskedId = applyMitigation(result.baseExposureScore, 'masked_id');
      expect(afterMaskedId.overallScore).toBeLessThan(result.baseExposureScore.overallScore);

      const afterRedact = applyMitigation(afterMaskedId, 'redact_document');
      expect(afterRedact.overallScore).toBeLessThan(afterMaskedId.overallScore);

      const afterVerify = applyMitigation(afterRedact, 'verify_recipient');
      expect(afterVerify.overallScore).toBeLessThan(afterRedact.overallScore);

      const finalReversibility = getReversibilityLevel(categories, true, afterVerify.appliedMitigations);
      expect(['Moderate', 'High']).toContain(finalReversibility);
    });

    it('should simulate what-if flow for location sharing', () => {
      const action = 'Sharing live location on social media';
      const categories: DataCategoryId[] = ['location'];
      const result = analyzeActionToRisk(action, categories);

      expect(result.baseExposureScore.riskLevel).toBe('High');

      const afterStripExif = applyMitigation(result.baseExposureScore, 'strip_exif');
      const afterDisable = applyMitigation(afterStripExif, 'disable_location');
      const afterVpn = applyMitigation(afterDisable, 'use_vpn');

      expect(afterVpn.overallScore).toBeLessThan(result.baseExposureScore.overallScore);
      expect(afterVpn.riskLevel).toBe('Low');
    });
  });
});