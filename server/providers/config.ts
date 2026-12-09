import 'dotenv/config';

export interface ProviderEnvironment {
  GEMINI_API_KEY?: string;
  TAVILY_API_KEY?: string;
  GOOGLE_FACT_CHECK_API_KEY?: string;
}

export interface ServerProviderCredential {
  enabled: boolean;
  apiKey?: string;
  disabledReason?: 'missing_credentials';
}

export interface ServerProviderConfiguration {
  gemini: ServerProviderCredential;
  tavily: ServerProviderCredential;
  googleFactCheck: ServerProviderCredential;
}

function configureProvider(apiKey: string | undefined): ServerProviderCredential {
  const normalizedKey = apiKey?.trim();
  return normalizedKey
    ? { enabled: true, apiKey: normalizedKey }
    : { enabled: false, disabledReason: 'missing_credentials' };
}

export function loadServerProviderConfiguration(
  environment: ProviderEnvironment = process.env
): ServerProviderConfiguration {
  return {
    gemini: configureProvider(environment.GEMINI_API_KEY),
    tavily: configureProvider(environment.TAVILY_API_KEY),
    googleFactCheck: configureProvider(environment.GOOGLE_FACT_CHECK_API_KEY),
  };
}
