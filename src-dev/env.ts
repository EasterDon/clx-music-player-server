import path from 'path';
import { colorize } from '#utils/colors.js';

const REQUIRED_KEYS = [
  'DATABASE_URL',
  'PUBLIC_BASE_URL',
  'ASSETS_PATH',
] as const;

export type EnvConfig = {
  database_url: string;
  public_base_url: string;
  assets_path: string;
};

export function missingRequiredEnvKeys(): string[] {
  return REQUIRED_KEYS.filter((key) => !process.env[key]?.trim());
}

export function buildEnvConfig(): EnvConfig {
  return {
    database_url: process.env.DATABASE_URL!.trim(),
    public_base_url: process.env.PUBLIC_BASE_URL!.trim().replace(/\/$/, ''),
    assets_path: path.resolve(process.env.ASSETS_PATH!.trim()),
  };
}

export function validateEnv(): EnvConfig {
  const missing = missingRequiredEnvKeys();

  if (missing.length > 0) {
    console.error(
      `${colorize.red('❌')} 缺少环境变量: ${missing.join(', ')}\n`,
    );
    process.exit(1);
  }

  return buildEnvConfig();
}
