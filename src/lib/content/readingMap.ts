// src/lib/content/readingMap.ts — Part V Curated Primary-Source External Syllabus
// Strictly canonical primary sources (CP-Algorithms, CMU 15-445, OSTEP, Use The Index Luke,
// PostgreSQL 16 Docs, Beej's Guide, DDIA, MIT 6.824). Max 2 links per skill node.

export interface PrimarySourceRef {
  authority: string;
  citation: string;
  url: string;
  minutes: number;
  lastVerifiedIso: string;
}

const READING_RULES: Array<{
  match: RegExp;
  refs: PrimarySourceRef[];
}> = [
  {
    match: /(union|dsu|mst|kruskal|prim)/i,
    refs: [
      {
        authority: "CP-Algorithms",
        citation: "Disjoint Set Union & Kruskal MST",
        url: "https://cp-algorithms.com/data_structures/disjoint_set_union.html",
        minutes: 10,
        lastVerifiedIso: "2026-12-20",
      },
    ],
  },
  {
    match: /(dijkstra|bellman|shortest|graph|bfs|dfs|topological|topo)/i,
    refs: [
      {
        authority: "CP-Algorithms",
        citation: "Dijkstra on Sparse Graphs & Topological Sort",
        url: "https://cp-algorithms.com/graph/topological-sort.html",
        minutes: 10,
        lastVerifiedIso: "2026-12-20",
      },
    ],
  },
  {
    match: /(segment|fenwick|bit|tarjan|bridge|kmp|rolling)/i,
    refs: [
      {
        authority: "CP-Algorithms",
        citation: "Segment Tree, Bridges & Prefix Function (KMP)",
        url: "https://cp-algorithms.com/data_structures/segment_tree.html",
        minutes: 14,
        lastVerifiedIso: "2026-12-20",
      },
    ],
  },
  {
    match: /(window|rank|lag|lead|frame|gaps)/i,
    refs: [
      {
        authority: "PostgreSQL 16 Docs",
        citation: "Sec. 3.5 & 4.2.8 Window Functions",
        url: "https://www.postgresql.org/docs/16/tutorial-window.html",
        minutes: 8,
        lastVerifiedIso: "2026-12-20",
      },
    ],
  },
  {
    match: /(recursive|cte)/i,
    refs: [
      {
        authority: "PostgreSQL 16 Docs",
        citation: "Sec. 7.8.2 WITH Recursive Queries",
        url: "https://www.postgresql.org/docs/16/queries-with.html",
        minutes: 10,
        lastVerifiedIso: "2026-12-20",
      },
    ],
  },
  {
    match: /(index|plan|btree|lsm)/i,
    refs: [
      {
        authority: "Use The Index, Luke",
        citation: "Ch. 1 Anatomy + Ch. 2 WHERE Clause",
        url: "https://use-the-index-luke.com/",
        minutes: 12,
        lastVerifiedIso: "2026-12-20",
      },
      {
        authority: "CMU 15-445",
        citation: "Lectures 7–10: B+ Trees & Buffer Pools",
        url: "https://15445.courses.cs.cmu.edu/",
        minutes: 15,
        lastVerifiedIso: "2026-12-20",
      },
    ],
  },
  {
    match: /(mvcc|wal|vacuum|acid|isolation)/i,
    refs: [
      {
        authority: "CMU 15-445",
        citation: "Lectures 16–18: MVCC, Concurrency & WAL",
        url: "https://15445.courses.cs.cmu.edu/",
        minutes: 14,
        lastVerifiedIso: "2026-12-20",
      },
      {
        authority: "DDIA (Kleppmann)",
        citation: "Ch. 7 Transactions (Snapshot Isolation & Write Skew)",
        url: "https://dataintensive.net/",
        minutes: 15,
        lastVerifiedIso: "2026-12-20",
      },
    ],
  },
  {
    match: /(process|thread|sched|mutex|semaphore|deadlock|virtual_memory|paging)/i,
    refs: [
      {
        authority: "OSTEP",
        citation: "Ch. 18–32: Virtual Memory, Locks & Deadlocks",
        url: "https://pages.cs.wisc.edu/~remzi/OSTEP/",
        minutes: 12,
        lastVerifiedIso: "2026-12-20",
      },
    ],
  },
  {
    match: /(tcp|http|dns|epoll|socket|load_bal)/i,
    refs: [
      {
        authority: "Beej's Guide",
        citation: "Ch. 5–7: Sockets, Non-Blocking I/O & poll/epoll",
        url: "https://beej.us/guide/bgnet/",
        minutes: 12,
        lastVerifiedIso: "2026-12-20",
      },
    ],
  },
  {
    match: /(cap|replication|sharding|caching|queue|kafka|consensus|raft|rate_limit)/i,
    refs: [
      {
        authority: "DDIA (Kleppmann)",
        citation: "Ch. 5–9: Replication, Partitioning & Consensus",
        url: "https://dataintensive.net/",
        minutes: 15,
        lastVerifiedIso: "2026-12-20",
      },
      {
        authority: "MIT 6.824",
        citation: "Raft Paper & Linearizable Distributed Systems",
        url: "https://pdos.csail.mit.edu/6.824/",
        minutes: 18,
        lastVerifiedIso: "2026-12-20",
      },
    ],
  },
];

const DOMAIN_FALLBACKS: Record<"dsa" | "sql" | "core_cs", PrimarySourceRef[]> = {
  dsa: [
    {
      authority: "CP-Algorithms",
      citation: "Algorithmic Invariants & Complexity Proofs",
      url: "https://cp-algorithms.com/",
      minutes: 10,
      lastVerifiedIso: "2026-12-20",
    },
  ],
  sql: [
    {
      authority: "PostgreSQL 16 Docs",
      citation: "Official SQL Language Reference",
      url: "https://www.postgresql.org/docs/16/sql.html",
      minutes: 8,
      lastVerifiedIso: "2026-12-20",
    },
  ],
  core_cs: [
    {
      authority: "OSTEP",
      citation: "Operating Systems: Three Easy Pieces",
      url: "https://pages.cs.wisc.edu/~remzi/OSTEP/",
      minutes: 12,
      lastVerifiedIso: "2026-12-20",
    },
  ],
};

export function getPrimarySourcesForSkill(
  skillId: string,
  domain: "dsa" | "sql" | "core_cs" = "dsa",
): PrimarySourceRef[] {
  for (const rule of READING_RULES) {
    if (rule.match.test(skillId)) {
      return rule.refs.slice(0, 2);
    }
  }
  return DOMAIN_FALLBACKS[domain].slice(0, 2);
}
