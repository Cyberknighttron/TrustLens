import type { ClaimUnderstanding } from '../types/providers';

const NON_ENTITY_CAPITALIZED_WORDS = new Set([
  'a',
  'after',
  'all',
  'additionally',
  'an',
  'and',
  'as',
  'at',
  'before',
  'but',
  'business',
  'by',
  'company',
  'consequently',
  'customer',
  'customers',
  'during',
  'finally',
  'first',
  'furthermore',
  'for',
  'from',
  'however',
  'if',
  'in',
  'into',
  'is',
  'it',
  'its',
  'meanwhile',
  'moreover',
  'notably',
  'no',
  'not',
  'of',
  'on',
  'or',
  'overall',
  'people',
  'person',
  'persons',
  'platform',
  'policy',
  'product',
  'products',
  'service',
  'services',
  'second',
  'specifically',
  'system',
  'systems',
  'the',
  'then',
  'these',
  'this',
  'those',
  'to',
  'therefore',
  'user',
  'users',
  'when',
  'while',
  'with',
]);

const MONTHS = new Set([
  'jan', 'january', 'feb', 'february', 'mar', 'march', 'apr', 'april',
  'may', 'jun', 'june', 'jul', 'july', 'aug', 'august', 'sep', 'sept',
  'september', 'oct', 'october', 'nov', 'november', 'dec', 'december',
]);

const IMPORTANT_QUALIFIERS = new Set([
  'all', 'always', 'almost', 'approximately', 'around', 'at least', 'before',
  'between', 'can', 'could', 'day', 'days', 'decade', 'decades', 'during',
  'each', 'entirely', 'every', 'exactly', 'few', 'hour', 'hours', 'less than',
  'likely', 'may', 'might', 'more than', 'month', 'months', 'most', 'must',
  'never', 'no', 'none', 'not', 'only', 'or less', 'or more', 'partially',
  'per', 'primarily', 'possibly', 'roughly', 'should', 'since', 'some',
  'solely', 'until', 'up to', 'week', 'weeks', 'will', 'without', 'year',
  'years',
]);

const NEGATIONS = new Set([
  'cannot', "can't", 'never', 'neither', 'no', 'nor', 'not', 'none',
  "don't", "doesn't", "didn't", "isn't", "aren't", "wasn't", "weren't",
  "won't", "wouldn't", "shouldn't", "couldn't", "mustn't", 'without',
]);

const CONTENT_STOPWORDS = new Set([
  'about', 'after', 'again', 'also', 'although', 'among', 'and', 'any',
  'are', 'because', 'been', 'before', 'being', 'between', 'both', 'but',
  'can', 'could', 'did', 'does', 'during', 'each', 'for', 'from', 'had',
  'has', 'have', 'her', 'here', 'him', 'his', 'how', 'into', 'its', 'may',
  'might', 'more', 'most', 'not', 'only', 'our', 'over', 'same', 'some',
  'such', 'than', 'that', 'the', 'their', 'them', 'then', 'there', 'these',
  'they', 'this', 'those', 'through', 'under', 'very', 'was', 'were', 'what',
  'when', 'where', 'which', 'while', 'who', 'will', 'with', 'would', 'you',
  'your',
]);

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?|\d+(?:[.,]\d+)*(?:%|st|nd|rd|th)?/g) ?? [];
}

function numberMarkers(text: string): Set<string> {
  return new Set(
    Array.from(
      text.matchAll(
        /(?:^|[^a-z0-9])([-+]?\d+(?:[.,]\d+)*(?:%|(?:st|nd|rd|th)\b)?)(?![a-z0-9])/gi
      ),
      (match) => match[1].toLowerCase().replace(/,/g, '')
    )
  );
}

function monthMarkers(text: string): Set<string> {
  return new Set(words(text).filter((word) => MONTHS.has(word)));
}

function namedEntityWords(text: string): Set<string> {
  const capitalized = Array.from(
    text.matchAll(/\b(?:[A-Z]{2,}|[A-Z][a-z]+(?:['’][A-Za-z]+)?)\b/g)
  );
  const entities = new Set<string>();

  for (let index = 0; index < capitalized.length;) {
    const group = [capitalized[index]];
    let nextIndex = index + 1;

    while (
      nextIndex < capitalized.length &&
      /^\s+$/.test(
        text.slice(
          (group[group.length - 1].index ?? 0) +
            group[group.length - 1][0].length,
          capitalized[nextIndex].index ?? 0
        )
      )
    ) {
      group.push(capitalized[nextIndex]);
      nextIndex += 1;
    }

    const meaningfulWords = group
      .map((match) => words(match[0])[0])
      .filter(
        (word) =>
          !NON_ENTITY_CAPITALIZED_WORDS.has(word) &&
          !MONTHS.has(word)
      );

    for (const match of group) {
      const word = words(match[0])[0];
      if (/^[A-Z]{2,}$/.test(match[0])) entities.add(word);
    }

    meaningfulWords.forEach((word) => entities.add(word));

    index = nextIndex;
  }

  return entities;
}

function qualifierMarkers(text: string): Set<string> {
  const normalized = ` ${words(text).join(' ')} `;
  return new Set(
    Array.from(IMPORTANT_QUALIFIERS).filter((qualifier) =>
      normalized.includes(` ${qualifier} `)
    )
  );
}

function contentWords(text: string): Set<string> {
  return new Set(
    words(text).filter(
      (word) =>
        word.length >= 3 &&
        !/^\d/.test(word) &&
        !CONTENT_STOPWORDS.has(word)
    )
  );
}

function sameSet(left: Set<string>, right: Set<string>): boolean {
  return left.size === right.size && Array.from(left).every((item) => right.has(item));
}

/**
 * This conservative heuristic catches common high-impact drift; it does not
 * prove semantic equivalence between the source claim and model output.
 */
export function isClaimDecompositionPlausible(
  originalClaim: string,
  understanding: ClaimUnderstanding
): boolean {
  if (understanding.subclaims.length === 0) return false;

  const generated = understanding.subclaims.join(' ');
  const originalWords = new Set(words(originalClaim));
  const generatedWords = new Set(words(generated));

  if (!sameSet(numberMarkers(originalClaim), numberMarkers(generated))) return false;
  if (!sameSet(monthMarkers(originalClaim), monthMarkers(generated))) return false;

  for (const entity of namedEntityWords(originalClaim)) {
    if (!generatedWords.has(entity)) return false;
  }
  for (const entity of namedEntityWords(generated)) {
    if (!originalWords.has(entity)) return false;
  }

  if (!sameSet(qualifierMarkers(originalClaim), qualifierMarkers(generated))) {
    return false;
  }

  const originalNegations = words(originalClaim).filter((word) =>
    NEGATIONS.has(word)
  );
  const generatedNegations = words(generated).filter((word) =>
    NEGATIONS.has(word)
  );
  if (
    originalNegations.length !== generatedNegations.length ||
    !sameSet(new Set(originalNegations), new Set(generatedNegations))
  ) {
    return false;
  }

  const sourceContent = contentWords(originalClaim);
  const generatedContent = contentWords(generated);
  const novelContent = Array.from(generatedContent).filter(
    (word) => !sourceContent.has(word)
  );

  for (const subclaim of understanding.subclaims) {
    const subclaimContent = contentWords(subclaim);
    const sharedCount = Array.from(subclaimContent).filter((word) =>
      sourceContent.has(word)
    ).length;
    const novelCount = Array.from(subclaimContent).filter(
      (word) => !sourceContent.has(word)
    ).length;

    if (subclaimContent.size >= 3 && sharedCount <= 1 && novelCount >= 2) {
      return false;
    }

    const clauses = subclaim.split(
      /[.!?;,:]|\b(?:and|but|also|while|whereas)\b/i
    );
    for (const clause of clauses) {
      const clauseContent = contentWords(clause);
      const clauseSharedCount = Array.from(clauseContent).filter((word) =>
        sourceContent.has(word)
      ).length;
      const clauseNovelCount = clauseContent.size - clauseSharedCount;
      if (clauseContent.size > 0 && clauseSharedCount === 0) {
        return false;
      }
      if (clauseNovelCount >= 2 && clauseSharedCount <= 1) {
        return false;
      }
    }
  }

  if (
    novelContent.length >= 3 &&
    generatedContent.size > 0 &&
    novelContent.length / generatedContent.size >= 0.4
  ) {
    return false;
  }

  return true;
}
