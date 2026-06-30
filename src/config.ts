export type AppConfig = {
  haUrl: string;
  haToken: string;
  logLevel: string;
  allowedLightIds: string[];
  allowedLightNames: string[];
};

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function parseCsv(value: string | undefined): string[] {
  if (!value) {
    return [];
  }

  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function loadConfig(): AppConfig {
  return {
    haUrl: requireEnv('HA_URL').replace(/\/$/, ''),
    haToken: requireEnv('HA_TOKEN'),
    logLevel: process.env.LOG_LEVEL ?? 'info',
    allowedLightIds: parseCsv(process.env.ALLOWED_LIGHTS),
    allowedLightNames: parseCsv(process.env.ALLOWED_LIGHT_NAMES)
  };
}
