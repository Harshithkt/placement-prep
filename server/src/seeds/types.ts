/** Seed data contracts. Each track file exports a `TrackSeed` (or an array of them). */

export type SeedDifficulty = 'basic' | 'core' | 'pro' | null;
export type SeedPlatform = 'leetcode' | 'gfg' | 'tuf' | 'naukri' | 'hackerrank' | 'custom' | null;

export interface SeedItem {
  title: string;
  difficulty: SeedDifficulty;
  /** Optional approach-based subsection within the topic (e.g. DSA A2Z). */
  subtopic?: string | null;
  /** Only set when the link is verified. Otherwise omit / null. */
  url?: string | null;
  platform?: SeedPlatform;
  /** Aptitude topics only; defaults to 20. */
  targetCount?: number;
}

export interface SeedTopic {
  name: string;
  /** Items this module should have per the official sheet (A2Z). Defaults to items.length. */
  officialCount?: number;
  items: SeedItem[];
}

export interface TrackSeed {
  track: {
    key: string;
    name: string;
    subtitle: string;
    kind: 'dsa' | 'sql' | 'theory' | 'aptitude';
    group: 'Core Sheets' | 'CS Fundamentals' | 'Aptitude';
    icon: string; // lucide-react icon name
    accent: string; // tailwind text color class
    order: number;
    sourceUrl: string | null;
    description: string;
  };
  itemKind: 'problem' | 'theory-question' | 'aptitude-topic';
  topics: SeedTopic[];
}
