/**
 * Generator types — Path A: document → ST Card V2 generation.
 */

import type { EmotionDimension } from '../../types/index.js';
import type { STCardV2Wrapper, ImportResult } from '../types.js';
import type { AlanConfig } from '../../types/actions.js';
import type { EmbeddingConfig } from '../../embedding/client.js';

/** LLM-extracted structured fields from free-form text. */
export interface ExtractedFields {
  name: string;
  description: string;
  personality: string;
  scenario: string;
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
