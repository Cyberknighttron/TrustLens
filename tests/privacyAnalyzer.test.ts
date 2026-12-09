import { describe, expect, it } from 'vitest';
import { analyzePrivacyText } from '../src/engine/privacyAnalyzer';

describe('privacy category detection', () => {
  it('returns no detected categories for irrelevant text', () => {
    const result = analyzePrivacyText('The quick brown fox jumps over the lazy dog.');
    expect(result.detectedCategories).toHaveLength(0);
    expect(result.undetectedCategories).toHaveLength(7);
    expect(result.overallSensitivity).toBe('Low');
    expect(result.provenance).toBe('real_user');
  });

  it('assigns real provenance by default and retains benchmark provenance', () => {
    expect(analyzePrivacyText('A form asks for email').provenance).toBe('real_user');
    expect(analyzePrivacyText('Benchmark form asks for email', 'benchmark').provenance).toBe('benchmark');
  });

  it('detects each of the seven tracked categories via explicit keywords', () => {
    const cases: Array<[string, string]> = [
      ['name', 'Please enter your full name'],
      ['email', 'Provide your email address'],
      ['phone', 'Enter your mobile number'],
      ['address', 'Street address required'],
      ['government_id', 'Upload your passport or national id'],
      ['financial', 'Bank account details for payment'],
      ['location', 'Allow GPS access for precise location'],
    ];
    for (const [categoryId, text] of cases) {
      const result = analyzePrivacyText(text);
      expect(result.detectedCategories.some((c) => c.categoryId === categoryId)).toBe(true);
    }
  });

  it('marks explicit keyword hits as CONFIRMED', () => {
    const result = analyzePrivacyText('Your email address is required');
    const email = result.detectedCategories.find((c) => c.categoryId === 'email');
    expect(email?.uncertainty).toBe('CONFIRMED');
    expect(email?.matchedIndicators.length).toBeGreaterThan(0);
  });

  it('marks inferred keyword hits as INFERRED', () => {
    const result = analyzePrivacyText('We use your data for electronic correspondence');
    const email = result.detectedCategories.find((c) => c.categoryId === 'email');
    expect(email).toBeDefined();
    expect(email?.uncertainty).toBe('INFERRED');
  });

  it('does not flag "domain name" or "file name" as personal name', () => {
    const result = analyzePrivacyText('The domain name and file name must be unique.');
    expect(result.detectedCategories.some((c) => c.categoryId === 'name')).toBe(false);
  });

  it('does not flag "email address" or "ip address" as postal address', () => {
    const result = analyzePrivacyText('Provide your email address and note the ip address.');
    expect(result.detectedCategories.some((c) => c.categoryId === 'address')).toBe(false);
  });

  it('still detects a genuine home address keyword', () => {
    const result = analyzePrivacyText('Enter your home address for delivery.');
    expect(result.detectedCategories.some((c) => c.categoryId === 'address')).toBe(true);
  });

  it('does not detect the Government ID token inside unrelated words', () => {
    for (const word of ['marketing', 'hosting', 'listing']) {
      const result = analyzePrivacyText(`Our ${word} partners process service information.`);
      expect(result.detectedCategories.some((category) => category.categoryId === 'government_id')).toBe(false);
      expect(result.overallSensitivity).not.toBe('Critical');
    }
  });

  it('detects Government ID identifiers as whole terms and phrases', () => {
    for (const text of ['Provide your TIN.', 'Enter your SSN.', 'Upload your passport.']) {
      const result = analyzePrivacyText(text);
      expect(result.detectedCategories.some((category) => category.categoryId === 'government_id')).toBe(true);
    }
  });
});

describe('privacy risk scoring', () => {
  it('scores single low-sensitivity category as Low', () => {
    const result = analyzePrivacyText('Your full name');
    expect(result.overallSensitivity).toBe('Low');
    expect(result.riskScore).toBe(1);
  });

  it('aggregates moderate categories to Moderate', () => {
    const result = analyzePrivacyText('Email address and mobile number required.');
    expect(result.riskScore).toBe(4);
    expect(result.overallSensitivity).toBe('Moderate');
  });

  it('rates a single high category as High', () => {
    const result = analyzePrivacyText('Home address required for delivery.');
    expect(result.overallSensitivity).toBe('High');
  });

  it('rates government id plus financial as Critical regardless of count', () => {
    const result = analyzePrivacyText('Provide your passport and bank account details.');
    expect(result.overallSensitivity).toBe('Critical');
  });

  it('computes maxPossibleScore as 21 across all 7 categories', () => {
    const result = analyzePrivacyText('Nothing relevant here.');
    expect(result.maxPossibleScore).toBe(21);
    expect(result.riskScore).toBe(0);
  });

  it('reports rawCharCount of the trimmed input', () => {
    const result = analyzePrivacyText('  email  ');
    expect(result.rawCharCount).toBe(5);
  });
});

describe('redaction guardrail', () => {
  it('detects SSN-like patterns and displays an honest storage warning', () => {
    const ssn = '123-45-6789';
    const result = analyzePrivacyText(`SSN: ${ssn}`);
    expect(result.redactionTriggered).toBe(true);
    expect(result.redactionNotice).toMatch(/does not redact/i);
    expect(result.redactionNotice).toMatch(/active input is held in app memory/i);
    expect(result.redactionNotice).toMatch(/derived analysis results may be saved.*localStorage/i);
    expect(result.redactionNotice).toMatch(/TrustLens does not encrypt/i);
    expect(result.redactionNotice).toMatch(/privacy analysis runs locally/i);
    expect(result.redactionNotice).not.toContain(ssn);
  });

  it('triggers on card-like 13-16 digit sequences', () => {
    const result = analyzePrivacyText('Card: 4111 1111 1111 1111');
    expect(result.redactionTriggered).toBe(true);
  });

  it('triggers on long 9-12 digit ids', () => {
    const result = analyzePrivacyText('Aadhaar 123456789');
    expect(result.redactionTriggered).toBe(true);
  });

  it('does not trigger on ordinary text or short numbers', () => {
    const result = analyzePrivacyText('Enter your email and room 42 number for the seminar.');
    expect(result.redactionTriggered).toBe(false);
    expect(result.redactionNotice).toBeNull();
  });
});

describe('missing disclosure detection', () => {
  it('flags all four disclosure gaps for bare field labels', () => {
    const result = analyzePrivacyText('Full Name, Email Address, Phone Number');
    expect(result.missingDisclosures.length).toBe(4);
    const finding = result.findings.find((f) => f.id === 'PF-UNK-1');
    expect(finding?.uncertainty).toBe('UNKNOWN');
  });

  it('does not flag a disclosure that the text addresses', () => {
    const result = analyzePrivacyText(
      'We retain data for 30 days. We never sell data to third parties. You may withdraw consent or opt out anytime. Data is encrypted with TLS.'
    );
    expect(result.missingDisclosures).toHaveLength(0);
  });

  it('recognizes explicit statements that data is not shared with third parties', () => {
    const result = analyzePrivacyText('We do not share your data with third parties.');
    expect(result.missingDisclosures).not.toContain('Third-party sharing and partner transfer scope');
  });

  it('recognizes explicit positive third-party sharing disclosures', () => {
    const result = analyzePrivacyText('We may share usage data with advertising partners and data brokers.');
    expect(result.missingDisclosures).not.toContain('Third-party sharing and partner transfer scope');
  });

  it('keeps partner scope unknown when sharing language is ambiguous', () => {
    const result = analyzePrivacyText('We may share your information.');
    expect(result.missingDisclosures).toContain('Third-party sharing and partner transfer scope');
  });

  it('flags indefinite retention and unguaranteed deletion as an explained risk', () => {
    const result = analyzePrivacyText('We retain your information indefinitely. Deletion is not guaranteed.');
    const retentionFinding = result.findings.find((finding) => finding.id === 'PF-INF-RET');
    expect(retentionFinding?.uncertainty).toBe('INFERRED');
    expect(retentionFinding?.statement).toMatch(/retained indefinitely/i);
    expect(retentionFinding?.statement).toMatch(/deletion is not guaranteed/i);
    expect(retentionFinding?.statement).toMatch(/not a legal compliance determination/i);
  });

  it('always emits an INFERRED aggregate-risk finding when categories are detected', () => {
    const result = analyzePrivacyText('Email required');
    const aggregate = result.findings.find((f) => f.id === 'PF-INF-1');
    expect(aggregate?.uncertainty).toBe('INFERRED');
    expect(aggregate?.statement).toMatch(/aggregate privacy risk is rated/i);
  });

  it('handles empty input gracefully', () => {
    const result = analyzePrivacyText('   ');
    expect(result.detectedCategories).toHaveLength(0);
    expect(result.summary).toMatch(/no tracked personal data categories/i);
  });
});
