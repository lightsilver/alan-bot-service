export interface FactMemory {
  id: number;
  key: string;
  value: string;
  confidence: number;
  source: string | null;
  updated_at: string;
  expires_at: string | null;
}

export interface EpisodeMemory {
  id: number;
  summary: string;
  salience: number;
  tags: string[];
  created_at: string;
  last_recalled_at: string | null;
  source: string | null;
}

export interface AffectiveTraceMemory {
  id: number;
  emotion: string;
  valence: number;
  intensity: number;
  summary: string;
  created_at: string;
  source: string | null;
}

export interface CommitmentMemory {
  id: number;
  content: string;
  due_at: string | null;
  status: 'open' | 'done' | 'cancelled';
  created_at: string;
  completed_at: string | null;
  source: string | null;
  last_reminded_at: string | null;
}

export interface PromptMemoryContextOptions {
  factLimit?: number;
  episodeLimit?: number;
  affectiveLimit?: number;
  commitmentLimit?: number;
}

export interface StructuredMemorySnapshot {
  facts: FactMemory[];
  episodes: EpisodeMemory[];
  affective: AffectiveTraceMemory[];
  commitments: CommitmentMemory[];
}

export interface MemoryRegexRule {
  pattern: string;
  flags?: string;
  key?: string;
  valueGroup?: number;
  emotion?: string;
  intensity?: number;
  valence?: number;
  priority?: number;
  ttlHours?: number;
  salience?: number;
  tags?: string[];
}

export interface MemoryExtractionProfile {
  facts?: MemoryRegexRule[];
  episodes?: MemoryRegexRule[];
  commitments?: MemoryRegexRule[];
  affective?: MemoryRegexRule[];
}
