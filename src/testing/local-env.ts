import fs from 'node:fs';
import path from 'node:path';

export interface RepoLocalEnvOptions {
  repoRoot?: string;
  startDir?: string;
  env?: NodeJS.ProcessEnv;
  envFileName?: string;
  override?: boolean;
  required?: boolean;
}

export interface RepoLocalEnvState {
  repoRoot: string;
  envFilePath: string | null;
  envFileValues: Record<string, string>;
}

export interface AppliedRepoLocalEnvState extends RepoLocalEnvState {
  appliedKeys: string[];
}

export function findRepoRoot(startDir: string): string {
  let current = path.resolve(startDir);
  while (true) {
    if (fs.existsSync(path.join(current, 'package.json'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve(startDir);
    }
    current = parent;
  }
}

function parseEnvValue(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
    || (trimmed.startsWith('\'') && trimmed.endsWith('\''))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function loadSimpleEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) {
    return {};
  }

  const raw = fs.readFileSync(filePath, 'utf-8');
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const normalized = trimmed.startsWith('export ')
      ? trimmed.slice('export '.length).trimStart()
      : trimmed;
    const separator = normalized.indexOf('=');
    if (separator === -1) continue;

    const key = normalized.slice(0, separator).trim();
    if (!key) continue;

    const value = parseEnvValue(normalized.slice(separator + 1));
    result[key] = value;
  }

  return result;
}

export function readRepoLocalEnv(
  options: RepoLocalEnvOptions = {},
): RepoLocalEnvState {
  const repoRoot = options.repoRoot ?? findRepoRoot(options.startDir ?? process.cwd());
  const envFilePath = path.join(repoRoot, options.envFileName ?? '.env.local');
  const envFileExists = fs.existsSync(envFilePath);

  if (options.required && !envFileExists) {
    throw new Error(`Missing required .env.local at ${envFilePath}`);
  }

  return {
    repoRoot,
    envFilePath: envFileExists ? envFilePath : null,
    envFileValues: envFileExists ? loadSimpleEnvFile(envFilePath) : {},
  };
}

export function applyRepoLocalEnv(
  options: RepoLocalEnvOptions = {},
): AppliedRepoLocalEnvState {
  const env = options.env ?? process.env;
  const loaded = readRepoLocalEnv(options);
  const appliedKeys: string[] = [];

  for (const [key, value] of Object.entries(loaded.envFileValues)) {
    if (options.override || env[key] == null || env[key] === '') {
      env[key] = value;
      appliedKeys.push(key);
    }
  }

  return {
    ...loaded,
    appliedKeys,
  };
}
