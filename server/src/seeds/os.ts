import type { TrackSeed, SeedItem } from './types.js';

const b = (title: string): SeedItem => ({ title, difficulty: 'basic' });
const c = (title: string): SeedItem => ({ title, difficulty: 'core' });
const p = (title: string): SeedItem => ({ title, difficulty: 'pro' });

export const os: TrackSeed = {
  track: {
    key: 'os',
    name: 'Operating Systems Interview Prep',
    subtitle: 'Interview question bank · 52 questions',
    kind: 'theory',
    group: 'CS Fundamentals',
    icon: 'Cpu',
    accent: 'text-rose-400',
    order: 5,
    sourceUrl: null,
    description:
      'Commonly asked operating systems interview questions: processes and threads, scheduling, synchronization, deadlocks, memory, virtual memory and file systems.',
  },
  itemKind: 'theory-question',
  topics: [
    {
      name: 'Process & Thread Management',
      items: [
        b('What is a process? Explain the process states'),
        b('Process vs thread vs coroutine'),
        b('What is a Process Control Block (PCB)?'),
        c('What is context switching and what is its overhead?'),
        c('User-level threads vs kernel-level threads'),
        c('What are zombie and orphan processes?'),
        p('Explain inter-process communication mechanisms (pipes, shared memory, message queues)'),
      ],
    },
    {
      name: 'CPU Scheduling',
      items: [
        b('What is CPU scheduling? Preemptive vs non-preemptive scheduling'),
        b('Define throughput, turnaround time, waiting time and response time'),
        c('Explain SJF, Round Robin, Priority scheduling with examples'),
        c('What is starvation and how does aging solve it?'),
        c('FCFS scheduling and the convoy effect'),
        p('Explain multilevel feedback queue scheduling'),
      ],
    },
    {
      name: 'Process Synchronization',
      items: [
        b('What is the critical section problem?'),
        b('What is a race condition?'),
        c('Semaphore vs mutex'),
        c('Binary semaphore vs counting semaphore'),
        c('Explain the Producer–Consumer (bounded buffer) problem and its solution'),
        p('Explain the Dining Philosophers problem and how to avoid deadlock in it'),
        p("Explain Peterson's solution"),
      ],
    },
    {
      name: 'Deadlocks',
      items: [
        b('What is a deadlock?'),
        b('What are the four necessary conditions for deadlock (Coffman conditions)?'),
        b('How can a system recover from deadlock?'),
        c('Deadlock prevention vs avoidance vs detection'),
        c("Banker's algorithm"),
        p('Resource allocation graph and deadlock detection'),
      ],
    },
    {
      name: 'Memory Management',
      items: [
        b('Logical address vs physical address'),
        b('Internal vs external fragmentation'),
        b('What is swapping?'),
        c('First fit vs best fit vs worst fit memory allocation'),
        c('What are the roles of the MMU and the TLB?'),
        c('Stack memory vs heap memory'),
      ],
    },
    {
      name: 'Paging & Virtual Memory',
      items: [
        b('What is virtual memory?'),
        b('What is paging?'),
        c('Paging vs segmentation'),
        c('What is a page fault and how is it handled?'),
        c('What is demand paging?'),
        c('Page replacement: LRU vs FIFO vs Optimal'),
        p("Belady's anomaly"),
        p('Thrashing and working set'),
        p('Copy-on-write'),
      ],
    },
    {
      name: 'File Systems & Disk',
      items: [
        b('What is a file system? Explain file allocation methods (contiguous, linked, indexed)'),
        b('What is RAID and why is it used?'),
        c('Disk scheduling: FCFS, SSTF, SCAN, C-SCAN and LOOK'),
        c('What is an inode?'),
        c('Hard link vs soft (symbolic) link'),
      ],
    },
    {
      name: 'Misc (interrupts, system calls, shell)',
      items: [
        b('What is a system call? Give examples'),
        b('What is an interrupt? Hardware vs software interrupts'),
        b('Kernel vs shell'),
        c('Monolithic kernel vs microkernel'),
        c('User mode vs kernel mode'),
        p('What happens when you run a program — fork(), exec() and wait()?'),
      ],
    },
  ],
};
