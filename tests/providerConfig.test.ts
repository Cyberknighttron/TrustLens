import { describe, expect, it } from 'vitest';
import { loadServerProviderConfiguration } from '../server/providers/config';

describe('server provider configuration', () => {
  it('disables providers independently when credentials are missing', () => {
    const config = loadServerProviderConfiguration({});

    expect(config).toEqual({
      gemini: { enabled: false, disabledReason: 'missing_credentials' },
      tavily: { enabled: false, disabledReason: 'missing_credentials' },
      googleFactCheck: {
        enabled: false,
        disabledReason: 'missing_credentials',
      },
    });
  });

  it('enables configured providers independently when credentials are partial', () => {
    const config = loadServerProviderConfiguration({
      GEMINI_API_KEY: 'test-gemini-key',
      GOOGLE_FACT_CHECK_API_KEY: 'test-fact-check-key',
    });

    expect(config.gemini).toEqual({
      enabled: true,
      apiKey: 'test-gemini-key',
    });
    expect(config.googleFactCheck).toEqual({
      enabled: true,
      apiKey: 'test-fact-check-key',
    });
    expect(config.tavily).toEqual({
      enabled: false,
      disabledReason: 'missing_credentials',
    });
  });

  it('treats whitespace-only credentials as missing for each provider', () => {
    const config = loadServerProviderConfiguration({
      GEMINI_API_KEY: '   ',
      TAVILY_API_KEY: '\t',
      GOOGLE_FACT_CHECK_API_KEY: '\n',
    });

    expect(config).toEqual({
      gemini: { enabled: false, disabledReason: 'missing_credentials' },
      tavily: { enabled: false, disabledReason: 'missing_credentials' },
      googleFactCheck: {
        enabled: false,
        disabledReason: 'missing_credentials',
      },
    });
  });
});
