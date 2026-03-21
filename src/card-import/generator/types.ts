/**
 * Generator types — Path A: document → ST Card V2 generation.
 */

import type { EmotionDimension } from '../../types/index.js';
import type {
  STCardV2Wrapper,
  AlanCardV1,
  AlanCardWIEntry,
  ImportResult,
} from '../types.js';
import type { AlanConfig } from '../../types/actions.js';
import type { EmbeddingConfig } from '../../embedding/client.js';

/** LLM-extracted structured fields from free-form text. */
export interface ExtractedFields {
  name: string;
  tagline: string;
  description: string;
  personality: string;
  occupation: string;
  scenario: string;
  interests: string[];
  appearance_description: string;
  system_prompt: string;
  tags: string[];
  creator_notes: string;
  emotion_baseline: Partial<Record<EmotionDimension, number>>;
  detected_language: 'zh' | 'ja' | 'en';
}

/** A single LLM-generated World Info entry. */
export interface GeneratedWIEntry {
  keys: string[];
  secondary_keys?: string[];
  content: string;
  group?: string;
  selective_logic?: 'AND_ANY' | 'AND_ALL' | 'NOT_ANY' | 'NOT_ALL';
}

/** LLM-generated greetings and dialogue examples. */
export interface GeneratedGreetings {
  first_mes: string;
  alternate_greetings: string[];
  mes_example: string;
}

/** Soul writer result — SOUL.md + IMPULSE.md from source text. */
export interface SoulWriterResult {
  soul_md: string;
  impulse_md: string;
  emotion_baseline: Partial<Record<EmotionDimension, number>>;
  stats: LLMStats;
}

/** Input options for generateAlanCard(). */
export interface GenerateAlanOptions {
  /** Raw document text describing the character. */
  sourceText: string;
  /** Alan config (LLM endpoint info). */
  alanConfig: AlanConfig;
  /** Target workspace path for importAlanCard(). */
  workspacePath: string;
  /** Also write the generated AlanCardV1 JSON to workspace. */
  exportCard?: boolean;
  /** Embedding config for WI vectorization. */
  embeddingConfig?: EmbeddingConfig;
  /** Structured WI entries that should be preserved alongside generated WI. */
  explicitWiEntries?: AlanCardWIEntry[];
}

export interface GenerateAlanFromFieldsOptions {
  fields: ExtractedFields;
  sourceText: string;
  alanConfig: AlanConfig;
  workspacePath: string;
  exportCard?: boolean;
  embeddingConfig?: EmbeddingConfig;
  strict?: boolean;
  explicitWiEntries?: AlanCardWIEntry[];
}

/** Result of generateAlanCard(). */
export interface GenerateAlanResult {
  /** The final canonical AlanCardV1 exported back from workspace state. */
  card: AlanCardV1;
  /** Optional pre-import raw assembled card for debugging or comparisons. */
  raw_card?: AlanCardV1;
  /** Structured draft fields extracted before assembly. */
  extracted_fields: ExtractedFields;
  /** Result from importAlanCard(). */
  importResult: ImportResult;
  /** Exported JSON file path (if exportCard=true). */
  exportedPath?: string;
  /** LLM call statistics. */
  llmStats: LLMStats;
}

/** Input options for generateFromDocument(). */
export interface GenerateOptions {
  /** Raw document text describing the character. */
  sourceText: string;
  /** Alan config (LLM endpoint info). */
  alanConfig: AlanConfig;
  /** Target workspace path for importCard(). */
  workspacePath: string;
  /** Also write the generated ST Card V2 JSON to workspace. */
  exportCard?: boolean;
  /** Embedding config for WI vectorization. */
  embeddingConfig?: EmbeddingConfig;
}

/** LLM call statistics. */
export interface LLMStats {
  calls: number;
  total_input_tokens: number;
  total_output_tokens: number;
}

/** Result of generateFromDocument(). */
export interface GenerateResult {
  /** The generated ST Card V2 (in memory). */
  card: STCardV2Wrapper;
  /** Result from importCard(). */
  importResult: ImportResult;
  /** Structural validation result. */
  validation: ValidationResult;
  /** Exported JSON file path (if exportCard=true). */
  exportedPath?: string;
  /** LLM call statistics. */
  llmStats: LLMStats;
}

/** Structural validation result. */
export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

/** A single validation issue (error or warning). */
export interface ValidationIssue {
  field: string;
  code: string;
  message: string;
}
