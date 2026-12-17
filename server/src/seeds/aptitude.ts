import type { TrackSeed, SeedItem } from './types.js';

const topics = (...titles: string[]): SeedItem[] => titles.map((title) => ({ title, difficulty: null, targetCount: 20 }));

export const aptQuant: TrackSeed = {
  track: {
    key: 'apt-quant',
    name: 'Aptitude — Quantitative',
    subtitle: '25 topics · practice-count',
    kind: 'aptitude',
    group: 'Aptitude',
    icon: 'Calculator',
    accent: 'text-orange-400',
    order: 7,
    sourceUrl: 'https://takeuforward.org/practice/quantitative',
    description: 'Quantitative aptitude tracked per topic: log practice problems until you hit the target, then revise on the 3/7/30 cycle.',
  },
  itemKind: 'aptitude-topic',
  topics: [
    {
      name: 'Quantitative Aptitude',
      items: topics(
        'Speed, Time and Distance',
        'Number system',
        'HCF and LCM',
        'Time and Work',
        'Pipes and Cisterns',
        'Trains, Boats and Streams',
        'Permutation and Combinations',
        'Probability',
        'Geometry',
        'Mixtures and Alligations',
        'Algebra',
        'Trigonometry & Height and Distance',
        'Progressions',
        'Ages',
        'Profit and Loss',
        'Simplification',
        'Simple Interest',
        'Compound Interest',
        'Averages',
        'Ratio and Proportion',
        'Mensuration',
        'Partnership',
        'Logarithms',
        'Percentage',
        'Statistics',
      ),
    },
  ],
};

export const aptLogical: TrackSeed = {
  track: {
    key: 'apt-logical',
    name: 'Aptitude — Logical Reasoning',
    subtitle: '14 topics · practice-count',
    kind: 'aptitude',
    group: 'Aptitude',
    icon: 'Brain',
    accent: 'text-fuchsia-400',
    order: 8,
    sourceUrl: 'https://takeuforward.org/practice/logical',
    description: 'Logical reasoning tracked per topic: log practice problems until you hit the target, then revise on the 3/7/30 cycle.',
  },
  itemKind: 'aptitude-topic',
  topics: [
    {
      name: 'Logical Reasoning',
      items: topics(
        'Clocks',
        'Calendar',
        'Blood Relation',
        'Analogy',
        'Coding Decoding',
        'Puzzles',
        'Dices',
        'Series Completion (incl. Alphanumeric)',
        'Syllogism',
        'Data Sufficiency',
        'Assumptions and Conclusions / Courses of Action',
        'Cube and Cuboid',
        'Direction Sense',
        'Seating Arrangement',
      ),
    },
  ],
};

export const aptVerbal: TrackSeed = {
  track: {
    key: 'apt-verbal',
    name: 'Aptitude — Verbal Ability',
    subtitle: '8 topics · practice-count',
    kind: 'aptitude',
    group: 'Aptitude',
    icon: 'BookOpen',
    accent: 'text-lime-400',
    order: 9,
    sourceUrl: 'https://takeuforward.org/practice/verbal',
    description: 'Verbal ability tracked per topic: log practice problems until you hit the target, then revise on the 3/7/30 cycle.',
  },
  itemKind: 'aptitude-topic',
  topics: [
    {
      name: 'Verbal Ability',
      items: topics(
        'Ordering of Words',
        'Ordering of Sentences',
        'Spotting Errors',
        'One Word Substitutes',
        'Sentence Correction',
        'Synonyms and Antonyms',
        'Fill in the Blanks',
        'Idioms and Phrases',
      ),
    },
  ],
};
