import type { TrackSeed, SeedItem } from './types.js';

const b = (title: string): SeedItem => ({ title, difficulty: 'basic' });
const c = (title: string): SeedItem => ({ title, difficulty: 'core' });
const p = (title: string): SeedItem => ({ title, difficulty: 'pro' });

export const dbms: TrackSeed = {
  track: {
    key: 'dbms',
    name: 'DBMS Interview Prep',
    subtitle: 'Interview question bank · 51 questions',
    kind: 'theory',
    group: 'CS Fundamentals',
    icon: 'Server',
    accent: 'text-emerald-400',
    order: 3,
    sourceUrl: 'https://takeuforward.org/prep-hub/dbms',
    description:
      'Commonly asked DBMS interview questions: architecture, keys, SQL, normalization, transactions, concurrency, indexing, joins, ER modelling and storage.',
  },
  itemKind: 'theory-question',
  topics: [
    {
      name: 'Introduction & Architecture',
      items: [
        b('What is DBMS vs RDBMS?'),
        b('What are the advantages of a DBMS over a traditional file system?'),
        c('Explain the three-schema architecture (external, conceptual, internal levels)'),
        c('What is data independence? Logical vs physical data independence'),
        p('Explain 2-tier vs 3-tier DBMS architecture with examples'),
      ],
    },
    {
      name: 'Keys & Constraints',
      items: [
        b('What is a foreign key constraint?'),
        b('Primary key vs unique key'),
        b('What are super key, candidate key and alternate key?'),
        c('What is a composite key? Give an example'),
        c('What are integrity constraints (entity, referential, domain)?'),
      ],
    },
    {
      name: 'SQL & Queries',
      items: [
        b('TRUNCATE vs DELETE vs DROP'),
        b('DDL vs DML vs DCL vs TCL commands'),
        b('WHERE vs HAVING clause'),
        c('What is a view? Can you update a view?'),
        c('Write a query to find the second highest salary'),
        p('Correlated vs non-correlated subqueries'),
      ],
    },
    {
      name: 'Normalization (1NF→BCNF)',
      items: [
        b('What is normalization and why is it needed?'),
        c('Explain 1NF, 2NF, 3NF and BCNF with examples'),
        c('What is a functional dependency?'),
        c('What are insertion, update and deletion anomalies?'),
        p('What is denormalization and when would you use it?'),
        p('What are multivalued dependencies and 4NF?'),
      ],
    },
    {
      name: 'Transactions & ACID',
      items: [
        b('What are ACID properties?'),
        b('What is a transaction? Explain the states of a transaction'),
        c('What is a schedule? Serial vs serializable schedules'),
        c('Conflict serializability vs view serializability'),
        p('How are atomicity and durability implemented (log-based recovery, shadow paging)?'),
      ],
    },
    {
      name: 'Concurrency Control & Locks',
      items: [
        b('Shared vs exclusive locks'),
        c('Deadlock vs livelock; how does a DBMS detect deadlock?'),
        c('Explain Two-Phase Locking (2PL) and strict 2PL'),
        c('What are dirty read, non-repeatable read and phantom read?'),
        p('Explain the SQL transaction isolation levels'),
        p('Timestamp ordering vs optimistic concurrency control and MVCC'),
      ],
    },
    {
      name: 'Indexing',
      items: [
        b('What is an index and why is it used?'),
        b('What are the disadvantages of having too many indexes?'),
        c('Clustered vs non-clustered index'),
        c('Why are B+ trees preferred over B trees for database indexing?'),
        p('Dense vs sparse index; primary vs secondary index'),
      ],
    },
    {
      name: 'Joins & Set Operations',
      items: [
        b('What are the different types of joins in SQL?'),
        b('UNION vs UNION ALL'),
        c('What is a self join? Give a use case'),
        c('Inner join vs outer join with examples'),
      ],
    },
    {
      name: 'ER Model & Relational Algebra',
      items: [
        b('What is an ER diagram? Explain entities, attributes and relationships'),
        b('Strong entity vs weak entity'),
        c('Explain cardinality (1:1, 1:N, M:N) and participation constraints'),
        c('What are the basic operations of relational algebra?'),
        p('Relational algebra vs relational calculus'),
      ],
    },
    {
      name: 'Files, Blocks & Storage',
      items: [
        b('What is RAID? Explain the common RAID levels'),
        c('How are records organized in files (heap, sequential, hashed)?'),
        c('What is a buffer manager and how does buffer replacement work?'),
        p('Static hashing vs dynamic (extendible) hashing'),
      ],
    },
  ],
};
