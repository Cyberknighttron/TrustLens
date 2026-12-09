import { describe, expect, it } from 'vitest';
import { isClaimDecompositionPlausible } from '../src/engine/claimDecompositionGuard';
import type { ClaimUnderstanding } from '../src/types/providers';

function understanding(...subclaims: string[]): ClaimUnderstanding {
  return { subclaims, language: 'en' };
}

describe('claim decomposition integrity heuristic', () => {
  it('accepts a faithful multi-claim decomposition', () => {
    expect(
      isClaimDecompositionPlausible(
        'The policy retains data for 30 days. Partners may share those records.',
        understanding(
          'The policy retains data for 30 days.',
          'Partners may share those records.'
        )
      )
    ).toBe(true);
  });

  it.each([
    [
      'generic company/business wording',
      'The company sells products.',
      understanding('The business sells products.'),
    ],
    [
      'capitalized generic company/business wording',
      'Company sells products.',
      understanding('Business sells products.'),
    ],
    [
      'ordinary sentence-initial capitalization',
      'Users can delete data.',
      understanding('People can delete data.'),
    ],
  ])('accepts %s as a paraphrase', (_label, original, modelOutput) => {
    expect(isClaimDecompositionPlausible(original, modelOutput)).toBe(true);
  });

  it.each([
    [
      'numbers',
      'The policy retains data for 30 days.',
      understanding('The policy retains data for 90 days.'),
    ],
    [
      'percentages',
      'The policy retains 50% of records.',
      understanding('The policy retains 50 of records.'),
    ],
    [
      'dates',
      'The policy took effect on May 5, 2024.',
      understanding('The policy took effect on June 5, 2024.'),
    ],
    [
      'named entities',
      'The report was published by Acme.',
      understanding('The report was published by Globex.'),
    ],
    [
      'single-word entities at the beginning of a claim',
      'Acme provides cloud storage.',
      understanding('Globex provides cloud storage.'),
    ],
    [
      'negation',
      'The app does not share location data.',
      understanding('The app shares location data.'),
    ],
    [
      'qualifiers',
      'Most users can delete their records.',
      understanding('All users can delete their records.'),
    ],
    [
      'unsupported additional assertions',
      'The product is free.',
      understanding('The product is free and tracks users.'),
    ],
    [
      'short assertion in a separate sentence',
      'The product is free.',
      understanding('The product is free. The product tracks users.'),
    ],
  ])('rejects suspicious changes to %s', (_label, original, modelOutput) => {
    expect(isClaimDecompositionPlausible(original, modelOutput)).toBe(false);
  });
});
