export const UNCERTAINTY_DEFINITIONS = {
  CONFIRMED: {
    label: 'CONFIRMED',
    shortDesc: 'Directly supported by visible information or retrieved evidence.',
    detail:
      'Used when user-submitted text explicitly names a data field. Search snippets and keyword overlap do not independently confirm claims.',
  },
  INFERRED: {
    label: 'INFERRED',
    shortDesc: 'A possible conclusion based on available information and rules.',
    detail:
      'Used when aggregate risk levels, indirect data exposure, partial evidence relevance, or What-If consequences are deduced through transparent rule-based logic rather than explicitly stated.',
  },
  UNKNOWN: {
    label: 'UNKNOWN',
    shortDesc: 'Cannot be determined from the available information.',
    detail:
      'Used when no matching evidence exists or when a form or notice omits critical details such as retention duration, encryption, or consent withdrawal.',
  },
} as const;
