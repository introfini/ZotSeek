# Search Architecture

A comprehensive guide to how semantic and hybrid search works in ZotSeek.

---

## Table of Contents

1. [Overview](#overview)
2. [Search Modes](#search-modes)
3. [Hybrid Search with RRF](#hybrid-search-with-rrf)
   - [The Similarity Threshold](#the-similarity-threshold)
   - [Which Chunk Represents a Keyword Hit](#which-chunk-represents-a-keyword-hit)
4. [Multi-Query Search](#multi-query-search)
   - [AND/OR Combination](#andor-combination)
   - [AND Combination Formulas](#and-combination-formulas)
5. [Semantic Search Pipeline](#semantic-search-pipeline)
   - [MaxSim Aggregation](#maxsim-aggregation)
   - [Parent-Child Retrieval Pattern](#parent-child-retrieval-pattern)
6. [Related Passages in the Citation Dialog](#related-passages-in-the-citation-dialog)
   - [When It Runs](#when-it-runs)
   - [Relevance Floor](#relevance-floor)
   - [Choosing and Ordering Passages](#choosing-and-ordering-passages)
   - [Hooking the Dialog](#hooking-the-dialog)
7. [Chunking Strategy](#chunking-strategy)
   - [Trade-offs: Chunk Size Selection](#trade-offs-chunk-size-selection)
   - [Version-Aware Defaults](#version-aware-defaults)
   - [Paragraph-Based Chunking](#paragraph-based-chunking)
   - [Truncation Detection (Max Chunks per Paper)](#truncation-detection-max-chunks-per-paper)
   - [Token Estimation](#token-estimation)
   - [Chunk Overlap](#chunk-overlap)
   - [Note Text Chunking](#note-text-chunking)
   - [Note Backfill for Already-Indexed Items](#note-backfill-for-already-indexed-items)
   - [Partial Writes: Failed Chunks Never Count as Indexed](#partial-writes-failed-chunks-never-count-as-indexed)
   - [Index Repair (Verify and Repair Index)](#index-repair-verify-and-repair-index)
8. [Section-Aware Chunking](#section-aware-chunking)
   - [References Filtering](#references-filtering)
9. [Performance Optimizations](#performance-optimizations)
   - [Embedding Reuse on Re-Index](#embedding-reuse-on-re-index)
10. [Embedding Model Registry](#embedding-model-registry)
    - [Curated Model Set](#curated-model-set)
    - [Partitioned Search by Model](#partitioned-search-by-model)
    - [Switching Models](#switching-models)
    - [Server-Backed Embeddings](#server-backed-embeddings)
11. [Database Schema](#database-schema)
    - [Stable Identity (Schema v8)](#stable-identity-schema-v8)
    - [Per-Model Embeddings (Schema v9)](#per-model-embeddings-schema-v9)
    - [Note Identity (Schema v10)](#note-identity-schema-v10)
12. [Query Analysis](#query-analysis)
    - [Resolving Keyword Matches to Papers](#resolving-keyword-matches-to-papers)
    - [Keyword Scoring](#keyword-scoring)

---

## Overview

The plugin offers three search modes, each optimized for different use cases:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        SEARCH ARCHITECTURE OVERVIEW                          │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│                              USER QUERY                                      │
│                                  │                                           │
│                                  ▼                                           │
│                       ┌───────────────────┐                                  │
│                       │   Query Analyzer  │                                  │
│                       │   (Auto-weights)  │                                  │
│                       └─────────┬─────────┘                                  │
│                                 │                                            │
│              ┌──────────────────┼──────────────────┐                         │
│              │                  │                  │                         │
│              ▼                  ▼                  ▼                         │
│    ┌─────────────────┐ ┌───────────────┐ ┌─────────────────┐                │
│    │ 🧠 Semantic      │ │ 🔗 Hybrid     │ │ 🔤 Keyword      │                │
│    │ (Embeddings)    │ │ (RRF Fusion)  │ │ (Zotero Search) │                │
│    └────────┬────────┘ └───────┬───────┘ └────────┬────────┘                │
│             │                  │                  │                          │
│             │         ┌───────┴───────┐          │                          │
│             │         │               │          │                          │
│             ▼         ▼               ▼          ▼                          │
│    ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────┐             │
│    │ Cosine     │ │ Semantic   │ │ Keyword    │ │ Title/     │             │
│    │ Similarity │ │ Results    │ │ Results    │ │ Author/    │             │
│    └────────────┘ └─────┬──────┘ └─────┬──────┘ │ Year Match │             │
│                         │              │        └────────────┘             │
│                         └──────┬───────┘                                    │
│                                │                                            │
│                                ▼                                            │
│                    ┌───────────────────────┐                                │
│                    │  Reciprocal Rank      │                                │
│                    │  Fusion (RRF)         │                                │
│                    │                       │                                │
│                    │  score = Σ 1/(k+rank) │                                │
│                    └───────────┬───────────┘                                │
│                                │                                            │
│                                ▼                                            │
│                    ┌───────────────────────┐                                │
│                    │   RANKED RESULTS      │                                │
│                    │   with indicators:    │                                │
│                    │   🔗 Both sources     │                                │
│                    │   🧠 Semantic only    │                                │
│                    │   🔤 Keyword only     │                                │
│                    └───────────────────────┘                                │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Search Modes

### 🔗 Hybrid (Recommended)

Combines semantic understanding with exact keyword matching for best results.

| Query Type | Pure Semantic | Pure Keyword | Hybrid |
|------------|---------------|--------------|--------|
| "trust in AI" | ✅ Great | ❌ Poor | ✅ Great |
| "Smith 2023" | ❌ Poor | ✅ Great | ✅ Great |
| "RLHF" | ⚠️ Maybe | ✅ Exact only | ✅ Both |
| "automation bias healthcare" | ✅ Good | ⚠️ Partial | ✅ Best |

### 🧠 Semantic Only

Uses AI embeddings to find conceptually related papers, even with different wording.

**Best for:**
- Conceptual queries: "how does automation affect human decision making"
- Finding related work with different terminology
- Exploratory research

**Limitations:**
- Doesn't understand author names or years
- May miss exact technical terms

### 🔤 Keyword Only

Uses Zotero's built-in quick search, which covers titles, authors, years and
tags as well as the text of attached PDFs and of child notes. A match inside a
PDF or a note is credited to the paper the file or the note belongs to (see
[Resolving keyword matches to papers](#resolving-keyword-matches-to-papers)).

**Best for:**
- Author searches: "Smith 2023"
- Exact terms: "PRISMA 2020"
- Tag-based filtering
- Exact phrases you remember from a PDF or wrote in a note

**Limitations:**
- No semantic understanding
- Won't find synonyms or related concepts
- Full-text matching depends on Zotero having indexed the attachment

---

## Hybrid Search with RRF

### What is Reciprocal Rank Fusion?

RRF is a technique for combining ranked lists from different search systems without requiring score normalization or tuning.

```
                    RECIPROCAL RANK FUSION (RRF)
                    ════════════════════════════

    Formula:  RRF_score(doc) = Σ 1/(k + rank_i)

    Where:
    • k = constant (default: 60, from original RRF paper)
    • rank_i = document's rank in each result list

    ┌─────────────────────────────────────────────────────────────────┐
    │ EXAMPLE: Query "Smith automation bias healthcare"               │
    ├─────────────────────────────────────────────────────────────────┤
    │                                                                 │
    │ SEMANTIC SEARCH (by similarity):                                │
    │ ┌────┬──────────────────────────────────────────┬─────────┐    │
    │ │Rank│ Paper                                    │ Score   │    │
    │ ├────┼──────────────────────────────────────────┼─────────┤    │
    │ │ 1  │ Automation bias in clinical AI systems   │ 89%     │    │
    │ │ 2  │ Human-AI decision making in medicine     │ 85%     │    │
    │ │ 3  │ Trust calibration for automated systems  │ 82%     │    │
    │ └────┴──────────────────────────────────────────┴─────────┘    │
    │                                                                 │
    │ KEYWORD SEARCH (by relevance):                                  │
    │ ┌────┬──────────────────────────────────────────┬─────────┐    │
    │ │Rank│ Paper                                    │ Score   │    │
    │ ├────┼──────────────────────────────────────────┼─────────┤    │
    │ │ 1  │ Smith, J. - "Bias in ML systems"         │ 95%     │    │
    │ │ 2  │ Automation bias in clinical AI systems   │ 90%     │    │
    │ │ 3  │ Healthcare AI ethics review              │ 85%     │    │
    │ └────┴──────────────────────────────────────────┴─────────┘    │
    │                                                                 │
    │ RRF FUSION (k=60):                                              │
    │ ┌────────────────────────────────────────────────────────────┐ │
    │ │                                                            │ │
    │ │ "Automation bias in clinical AI systems"                   │ │
    │ │   Semantic: rank 1 → 1/(60+1) = 0.0164                    │ │
    │ │   Keyword:  rank 2 → 1/(60+2) = 0.0161                    │ │
    │ │   TOTAL: 0.0325  ← HIGHEST (appears in BOTH!)             │ │
    │ │                                                            │ │
    │ │ "Smith, J. - Bias in ML systems"                          │ │
    │ │   Semantic: not found → 0                                  │ │
    │ │   Keyword:  rank 1 → 1/(60+1) = 0.0164                    │ │
    │ │   TOTAL: 0.0164                                           │ │
    │ │                                                            │ │
    │ │ "Human-AI decision making in medicine"                     │ │
    │ │   Semantic: rank 2 → 1/(60+2) = 0.0161                    │ │
    │ │   Keyword:  not found → 0                                  │ │
    │ │   TOTAL: 0.0161                                           │ │
    │ │                                                            │ │
    │ └────────────────────────────────────────────────────────────┘ │
    │                                                                 │
    │ FINAL RANKING:                                                  │
    │ 1. 🔗 Automation bias in clinical AI   (0.0325) - BOTH        │
    │ 2. 🔤 Smith, J. - Bias in ML systems   (0.0164) - Keyword     │
    │ 3. 🧠 Human-AI decision making         (0.0161) - Semantic    │
    │                                                                 │
    └─────────────────────────────────────────────────────────────────┘
```

### Why RRF?

| Property | Benefit |
|----------|---------|
| **No score normalization** | Works on ranks, not raw scores |
| **No tuning required** | k=60 works well across domains |
| **Robust** | Top results from ANY source get boosted |
| **Production-proven** | Used by Elasticsearch, Vespa, Pinecone |

### Result Indicators

| Icon | Meaning | Interpretation |
|------|---------|----------------|
| 🔗 | Found by BOTH | High confidence - matches semantically AND by keywords |
| 🧠 | Semantic only | Conceptually related but may use different terminology |
| 🔤 | Keyword only | Exact match but not indexed for semantic search |

### The Similarity Threshold

The **Min similarity** preference (`zotseek.minSimilarityPercent`, and the `minSimilarity` option on the search APIs) is a floor on **cosine similarity to the query vector**. It is applied inside the semantic leg, before fusion: `SearchEngine.search()` drops every item whose best chunk scores below it, so nothing sub-threshold ever reaches RRF.

It is deliberately **not** applied to the fused result set, which means a keyword-only hit is never removed by it.

```
    QUERY: "RCIS 2025"

    SEMANTIC LEG                        KEYWORD LEG
    ┌──────────────────────────┐        ┌──────────────────────────┐
    │ cosine vs query vector   │        │ literal string present   │
    │ threshold applied HERE   │        │ in title/notes/PDF text  │
    │ (sub-threshold dropped)  │        │ no threshold applies     │
    └────────────┬─────────────┘        └────────────┬─────────────┘
                 │                                   │
                 └──────────────┬────────────────────┘
                                ▼
                        ┌───────────────┐
                        │  RRF FUSION   │   ← no second threshold pass
                        └───────┬───────┘
                                ▼
                     back-fill keyword-only hits
                     (score + citable chunk, for display)
```

**Why the two legs are judged differently.** A keyword hit exists because the query string is literally present in the item. The back-filled cosine attached to it measures something else entirely: how close the *meaning* of the item is to the query string. For a rare literal — a conference acronym, a grant number, a dataset name — that number is close to noise, and the paper containing the string can easily score 0.2 against it. Rejecting the hit on that basis throws away the strongest evidence in the result.

Measured on a 15,000-item library with the threshold at the user's 70%: `RCIS 2025` in hybrid mode returned **0 results**, while the same query at 0.3 returned 10, including the article whose note contains the string. Ordinary semantic queries were unaffected either way.

The back-fill introduced in 1.21.0 (issue #44) is still there, and keyword-only hits still arrive with a score and a citable chunk. What changed in 1.22.0 is that the score is **reported, not enforced**: it tells the reader how semantically related the hit also happens to be, and nothing is filtered on it.

The citation dialog applies a floor of its own on top of this one (see [Relevance Floor](#relevance-floor)); the search dialog, Find Similar and the MCP/REST endpoints do not.

### Which Chunk Represents a Keyword Hit

The back-fill also decides which passage the result shows, and cosine is the wrong judge of that for the same reason it is the wrong filter. Scoring the item's chunks against the query vector and taking the closest picked a passage that merely *read* like the query: for `RCIS 2025` it chose a Methods chunk at 0.456 and reported page 6, while the string lives only in a note. A result that points at a page the words are not on is worse than one that points nowhere.

Candidate chunks are therefore ranked by **how many distinct query terms the chunk text contains**, descending, with cosine breaking ties:

```
    keyword-only hit, item's chunks:

    chunk 12  Methods    terms: 0   cosine 0.456   ──┐
    chunk 31  Findings   terms: 0   cosine 0.441     │  ranked below
    chunk 44  Note       terms: 2   cosine 0.437   ──┴─▶ CHOSEN
```

- **Terms** are the same tokens the keyword relevance scorer uses (`keywordTerms()`: lowercased, split on whitespace, single characters dropped, each counted once), so a chunk repeating one word cannot outrank one carrying the whole phrase.
- **When no chunk contains any term** — a hit matched on a tag or a creator, say — every candidate sits at zero and the ranking collapses to plain MaxSim, which is the pre-1.22.0 behaviour. There is no separate fallback path.
- **Semantic hits are untouched.** Where the semantic leg found the item, its closest chunk *is* the reason it matched, so no term map is supplied and nothing changes.

The term counts come from `VectorStoreSQLite.getChunkTextsContaining()`, which reads only the chunks of the items on the current result page (`item_pk IN (...)`) that literally contain a term. The item scope is load-bearing, not an optimisation: a 15,000-item library holds over 200,000 chunks, and a `LIKE` across all of them takes seconds, while the scoped read measures 15-42 ms for 20 items. Every term is bound as a parameter with its `%` and `_` escaped, so a query containing SQL wildcards matches them literally instead of matching everything.

Consequences worth knowing:

| Mode | Effect of `minSimilarity` |
|------|---------------------------|
| `semantic` | Filters the whole result set — every result is a similarity |
| `hybrid` | Filters the semantic leg only; keyword matches always pass |
| `keyword` | No effect — nothing is compared against the query vector |

---

## Multi-Query Search

ZotSeek supports combining up to 4 search queries with AND/OR logic to find papers at the intersection of multiple topics.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                      MULTI-QUERY SEARCH ARCHITECTURE                        │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  USER INPUT:                                                                │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │ Query 1: "machine learning"                                           │ │
│  │ Query 2: "healthcare"                                                 │ │
│  │ Query 3: "ethics"                                                     │ │
│  │ Operator: AND (Minimum formula)                                       │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                               │                                           │
│                               ▼                                           │
│  PARALLEL EXECUTION:                                                       │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐            │
│  │ Search Q1       │  │ Search Q2       │  │ Search Q3       │            │
│  │ "machine        │  │ "healthcare"    │  │ "ethics"        │            │
│  │  learning"      │  │                 │  │                 │            │
│  └────────┬────────┘  └────────┬────────┘  └────────┬────────┘            │
│           │                    │                    │                      │
│           ▼                    ▼                    ▼                      │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │ Paper A: [0.85, 0.72, 0.68]  ← scores from each query                 │ │
│  │ Paper B: [0.91, 0.45, null]  ← missing Q3 = excluded by AND           │ │
│  │ Paper C: [0.78, 0.81, 0.75]  ← all queries match                      │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                               │                                           │
│                               ▼                                           │
│  SCORE COMBINATION (AND with Minimum formula):                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │ Paper A: min(0.85, 0.72, 0.68) = 0.68                                 │ │
│  │ Paper B: EXCLUDED (doesn't match all queries)                         │ │
│  │ Paper C: min(0.78, 0.81, 0.75) = 0.75  ← HIGHEST                      │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                               │                                           │
│                               ▼                                           │
│  FINAL RANKING:                                                            │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │ 1. Paper C: 75% (78|81|75)  ← combined score (per-query scores)       │ │
│  │ 2. Paper A: 68% (85|72|68)                                            │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

### AND/OR Combination

| Operator | Behavior | Result Set |
|----------|----------|------------|
| **AND** | Paper must match ALL queries | Intersection - stricter, fewer results |
| **OR** | Paper can match ANY query | Union - broader, more results |

**AND Mode:**
- Only papers appearing in ALL query results are included
- Combined score determined by the selected formula (see below)
- Best for finding papers at the intersection of multiple topics

**OR Mode:**
- Papers appearing in ANY query result are included
- Combined score = maximum score across all queries
- Best for broadening search with synonyms or related terms

### AND Combination Formulas

When using AND mode, three formulas are available for combining scores:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                     AND COMBINATION FORMULAS                                │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  Example: Paper scores for 3 queries = [0.85, 0.72, 0.68]                   │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │ MINIMUM (default)                                                     │ │
│  │ Formula: min(scores)                                                  │ │
│  │ Result:  min(0.85, 0.72, 0.68) = 0.68                                 │ │
│  │                                                                       │ │
│  │ Behavior: Score limited by weakest query match                        │ │
│  │ Use when: You want strict intersection - paper must be                │ │
│  │           strongly relevant to ALL queries                            │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │ PRODUCT (geometric mean)                                              │ │
│  │ Formula: (∏ scores)^(1/n) = nth root of product                       │ │
│  │ Result:  (0.85 × 0.72 × 0.68)^(1/3) = 0.746                           │ │
│  │                                                                       │ │
│  │ Behavior: Penalizes if ANY query is weak, but less harsh than min     │ │
│  │ Use when: You want balanced relevance across all queries              │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │ AVERAGE (arithmetic mean)                                             │ │
│  │ Formula: Σ scores / n                                                 │ │
│  │ Result:  (0.85 + 0.72 + 0.68) / 3 = 0.75                              │ │
│  │                                                                       │ │
│  │ Behavior: Most lenient - one strong match can compensate for weak     │ │
│  │ Use when: You want papers that are good overall, even if              │ │
│  │           one query matches less strongly                             │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
│  COMPARISON:                                                                │
│  ┌────────────┬────────────┬────────────┬─────────────────────────────┐   │
│  │ Formula    │ Result     │ Strictness │ Ranking Impact              │   │
│  ├────────────┼────────────┼────────────┼─────────────────────────────┤   │
│  │ Minimum    │ 0.68       │ Strictest  │ Rewards consistent matches  │   │
│  │ Product    │ 0.746      │ Moderate   │ Balanced consideration      │   │
│  │ Average    │ 0.75       │ Lenient    │ Favors strong single match  │   │
│  └────────────┴────────────┴────────────┴─────────────────────────────┘   │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Implementation Details

```typescript
// Parallel search execution
const searchPromises = queries.map(query =>
  hybridSearch.search(query, options)
);
const allResults = await Promise.all(searchPromises);

// Score combination
const combinedScore = operator === 'and'
  ? applyAndFormula(scores, formula)  // min, product, or average
  : Math.max(...scores);               // OR uses max

// Per-query scores stored for display
result.queryScores = [0.85, 0.72, 0.68];  // Individual scores
result.semanticScore = 0.68;              // Combined score
```

### Display Format

The Match column shows combined score plus per-query breakdown:

```
73% (85|72|68)
 │    └──┴──┴── Individual query scores (Q1|Q2|Q3)
 └───────────── Combined score using selected formula
```

This helps users understand which queries matched strongly and which were weaker.

---

## Semantic Search Pipeline

### Embedding Generation

```
┌─────────────────────────────────────────────────────────────────────┐
│                     EMBEDDING PIPELINE                               │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  INPUT TEXT                           EMBEDDING VECTOR               │
│  ┌─────────────────────────┐         ┌─────────────────────┐        │
│  │ "Machine learning for   │         │ [0.023, -0.045,     │        │
│  │  medical diagnosis      │   →     │  0.012, 0.089,      │        │
│  │  using deep neural      │         │  -0.034, 0.056,     │        │
│  │  networks..."           │         │  ... 768 values]    │        │
│  └─────────────────────────┘         └─────────────────────┘        │
│                                                                      │
│  MODEL: nomic-embed-text-v1.5                                       │
│  ├── Context: 8192 tokens                                           │
│  ├── Dimensions: 768                                                │
│  ├── Size: 131MB (quantized)                                        │
│  └── Quality: Outperforms OpenAI text-embedding-3-small             │
│                                                                      │
│  INSTRUCTION PREFIXES (improve retrieval quality):                   │
│  ├── Documents: "search_document: <text>"                           │
│  └── Queries:   "search_query: <text>"                              │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

### Cosine Similarity

```
                         COSINE SIMILARITY
                         ═════════════════

                              A · B
    similarity(A, B) = ─────────────────
                        ||A|| × ||B||

    Where:
    • A · B = dot product = Σ(a[i] × b[i])
    • ||A|| = magnitude = √(Σ a[i]²)

    ┌─────────────────────────────────────────────────────────────┐
    │ INTERPRETATION:                                             │
    ├─────────────────────────────────────────────────────────────┤
    │                                                             │
    │  1.0 ████████████████████████████████████ Identical        │
    │  0.9 ███████████████████████████████████  Very similar     │
    │  0.7 █████████████████████████████        Related topics   │
    │  0.5 ███████████████████                  Loosely related  │
    │  0.3 ███████████                          Different topics │
    │  0.0                                       Completely different│
    │                                                             │
    └─────────────────────────────────────────────────────────────┘
```

### MaxSim Aggregation

When a paper has multiple chunks, we use **MaxSim** (Maximum Similarity):

```
    Paper A has 4 chunks: [summary, methods, findings, content]

    Query: "statistical analysis techniques"

    Similarities:
    ├── summary:  0.45  (abstract mentions statistics)
    ├── methods:  0.89  ← HIGHEST (detailed methods section)
    ├── findings: 0.52  (results discuss significance)
    └── content:  0.32  (background section)

    MaxSim Result: 0.89 (methods chunk matched best)
    Source Display: "Methods" ← Shows WHERE the match was found
```

This ensures that if *any* part of a paper matches your query, the paper ranks highly.

### Snippet Enrichment (Matched-Passage Preview)

The scoring loop deliberately works on vectors only: the in-memory embedding cache (`getAllCached()`) holds vectors plus light metadata (item identity, chunk index, page/paragraph, section), **not** chunk text. Keeping `chunk_text` out of the cache avoids hundreds of MB of RAM on large libraries.

The matched passage is fetched lazily, only for the rows the user will actually see:

```
    1. Score all chunks → MaxSim per item → sort by similarity
    2. slice(0, topK)                ← typically 20-50 rows
    3. populateChunkText(topResults) ← batch-fetch chunk_text for the
                                        matchedChunkIndex of each visible row
                                        (VectorStoreSQLite.getChunkTexts)
    4. result.chunkText is now set → UI shows it on hover
```

`getChunkTexts()` issues one `valueQueryAsync` per `(item_pk, chunk_index)` pair, for the active model (each model cuts its passages differently, so the pair alone does not identify a passage), in parallel (bounded by `topK`), following the Zotero 8 single-column query convention. No schema change is involved: `chunk_text` has been stored in the `chunks` table since the v6 normalization.

The UI (`SearchResultsTable`) renders `chunkText` as a floating tooltip on row hover, windowed around the first matched query term and with those terms highlighted (keyword/hybrid modes only).

### Parent-Child Retrieval Pattern

ZotSeek implements a **parent-child retrieval pattern** that supports two granularity modes:

```
┌─────────────────────────────────────────────────────────────────────┐
│                   PARENT-CHILD RETRIEVAL                             │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  INDEXING: Paragraph-level (child chunks)                           │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ Paper A                                                      │   │
│  │ ├── Chunk 0: Abstract (page 1, para 0)                      │   │
│  │ ├── Chunk 1: Intro paragraph 1 (page 2, para 0)             │   │
│  │ ├── Chunk 2: Intro paragraph 2 (page 2, para 1)             │   │
│  │ ├── Chunk 3: Methods paragraph 1 (page 3, para 0)           │   │
│  │ └── ...                                                      │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                              │                                       │
│              ┌───────────────┴───────────────┐                      │
│              ▼                               ▼                       │
│  ┌─────────────────────┐         ┌─────────────────────┐           │
│  │  BY SECTION MODE    │         │  BY LOCATION MODE   │           │
│  │  (returnAllChunks   │         │  (returnAllChunks   │           │
│  │   = false)          │         │   = true)           │           │
│  ├─────────────────────┤         ├─────────────────────┤           │
│  │                     │         │                     │           │
│  │ MaxSim aggregation  │         │ Return ALL chunks   │           │
│  │ 1 result per paper  │         │ with individual     │           │
│  │ Best chunk score    │         │ scores & locations  │           │
│  │                     │         │                     │           │
│  │ Result:             │         │ Results:            │           │
│  │ Paper A: 89%        │         │ Paper A, p3 ¶0: 89% │           │
│  │ (Methods section)   │         │ Paper A, p2 ¶1: 52% │           │
│  │                     │         │ Paper A, p1 ¶0: 45% │           │
│  └─────────────────────┘         └─────────────────────┘           │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

#### By Section Mode (Default)

- **Aggregation**: MaxSim - returns highest similarity across all chunks
- **Results**: 1 result per paper
- **Display**: Shows which section matched (Abstract, Methods, Results) **and the location of that best-matching chunk** (page & paragraph). The MaxSim result already carries the best chunk's `pageNumber`/`paragraphIndex`, so the Location column is populated here too — one diverse result per paper without losing the exact location. Falls back to "—" for keyword-only matches or abstract-only indexing.
- **Use case**: Overview of matching papers

#### By Location Mode

- **Aggregation**: None - returns every matching chunk
- **Results**: Multiple results per paper (one per matching paragraph)
- **Display**: Shows exact page & paragraph number
- **Use case**: Finding specific passages, evidence linking

#### Technical Implementation

```typescript
// Search options
interface SearchOptions {
  returnAllChunks?: boolean;  // true = By Location, false = By Section
}

// RRF fusion key changes based on mode
const key = returnAllChunks
  ? `${itemId}-${chunkIndex}`  // Unique per chunk
  : String(itemId);            // Unique per paper
```

---

## Related Passages in the Citation Dialog

Zotero's Add/Edit Citation dialog matches title, creator and year. `src/ui/citation-dialog.ts` adds a section of semantic matches to each dialog that opens.

```
typed text
    │
    ▼
Zotero's own search (always first, never waits for ours)
    │
    ├── matched something ──► nothing else happens
    │
    ▼
isWorthSearching(text)?  ──► no: nothing else happens
    │ yes
    ▼
findRelatedPassages(text, libraries of the dialog)        src/core/related-passages.ts
    │   floor = max(model floor, Min similarity)
    │   best passage per paper, notes left out, top 30
    │   short term: below the floor too, if a sentence holds all its words
    │   reorder by shared words
    ▼
up to 8 papers not already cited, each with one sentence of its passage
```

### When It Runs

| Condition | Detail |
|-----------|--------|
| Setting on | `citationDialog.enabled`, read when each dialog opens |
| List mode, citing items | Not Library mode, notes or annotations |
| Zotero matched nothing | No result among found, open, selected or cited items |
| Text is a statement or a term | Statement: at least four words, three of them longer than two characters and neither stopwords nor numbers; or six CJK characters. Term: at least two words that are neither stopwords nor numbers, two letters being enough ("AI ethics"), and no year |
| Something to search | At least one non-note passage indexed under the active model, in the libraries the dialog allows |

Opening the dialog loads nothing: the model and the index load on the first search. The sentence is embedded as typed, with its punctuation, not as the cleaned text Zotero searches for. While the search runs a line says so, and after 15 seconds the line goes away.

### Relevance Floor

Every sentence is close to something, and the score that "unrelated" reaches differs between models. `src/core/relevance-floor.ts` measures it: 20 fixed sentences on unrelated subjects are embedded as queries, the best score of each over the whole index (notes left out) is taken, and `m` is the median of the 20.

```
floor = max(m + 0.15 * (1 - m), minSimilarityPercent / 100)
```

`m` is stored per model in the `relevanceFloor` preference, as `{ version, median, papers }`. It is measured again when the model has no entry, when the calibration version changes, or when the number of indexed papers has moved by more than 25%.

### Choosing and Ordering Passages

- Note passages are removed before the best passage per paper is chosen (`SearchOptions.candidateFilter`), so a paper whose note matches best is judged by its own text.
- The 30 best papers above the floor are reordered by `score + 0.33 * (1 - m) * overlap`. `overlap` is the share of the sentence's meaningful words found in the title and passage, rarer words among the 30 counting more. Words are compared by their first seven letters. CJK words are not counted, so CJK order stays as scored. The floor is always checked against the original score.
- The text shown is the sentence of the passage that shares most words with what was typed, or the first one when none does, clamped to two lines. The tooltip holds the passage, up to 1,500 characters.
- "PDF p. N" is shown when the item has a PDF and the passage is not the title and abstract.

On 70 sentences with one citation each, in a library of 2,601 papers with the default model, the cited paper was in the first 5 for 36 and in the first 8 for 39, counting other suitable papers as misses. 28 of 30 sentences on subjects the library does not cover showed nothing. Closeness is not support, and no score here tells the two apart, so the passage is always shown.

### Short Terms

The name of a concept scores lower than a sentence, even against the passage that defines it: "white box paradox" reaches 0.742 where the floor is 0.749. So for text with two or three meaningful words and no year (`isTerm()`: small words not counted, and a hyphenated word may count as several), a paper among the 30 closest is also kept when one sentence of its best passage has all the words of the term (`holdsTerm()`: any order, singular or plural). Neither the floor nor the Min similarity setting applies to those.

The limit to the 30 closest is what keeps surnames out. Two surnames appear together in the text of every paper that cites them, but the model places them far from everything (best score 0.47 to 0.61 for 25 pairs, against 0.57 to 0.81 for 51 concepts). None of the 25 pairs found a paper, 42 of the 51 concepts did, and 10 terms on subjects the library does not cover found nothing. The cost is that a paper mentioning the term in passing, with another passage closer to it, is not listed. In a library, or a group the dialog is limited to, of 30 papers or fewer every paper is among the closest, so there two surnames do find the papers that cite both. Measured with the default model only.

### Hooking the Dialog

The dialog is Zotero's own window with no plugin API. `src/ui/citation-dialog-hook.ts` overrides methods on the objects of that one window, never on their classes:

- It first checks that every member it uses exists. If one is missing, the dialog is left alone.
- Zotero's method runs first, and an error in ours leaves Zotero's results as they are.
- Zotero selects the first row of the list for Enter to cite. In our section that selection is cleared as the list is drawn, because the results can arrive just as Enter is pressed. Zotero's own rows keep it.
- A paper picked from our section does not take a locator from the typed text, which would read "chapter 5" in a sentence as the locator of the citation.
- Stopping the plugin removes the overrides from open dialogs.

---

## Chunking Strategy

### Trade-offs: Chunk Size Selection

Embedding time scales **O(n²)** with sequence length due to transformer attention. Chunk size directly impacts both indexing speed and search quality:

| Chunk Size | Speed | Precision | Recall | Best For |
|------------|-------|-----------|--------|----------|
| **500-800 tokens** | Very fast (~0.3-0.5s/chunk) | High | Lower | Finding specific claims, methods, passages |
| **2000 tokens** | Moderate (~3s/chunk) | Balanced | Balanced | General use (default) |
| **4000+ tokens** | Slow (~10s+/chunk) | Lower | Higher | Finding papers about broad topics |
| **7000 tokens** | Very slow (~45s/chunk) | Low | High | Not recommended |

**Precision vs Recall:**
- **Smaller chunks** = more precise matches to specific passages, but may miss broader context
- **Larger chunks** = captures more context, but similarity scores get "diluted" by surrounding text

### Default maxTokens

The default is **2000 tokens** per chunk. Firefox 140+ (Zotero 8) handles this efficiently. You can override it in Settings > ZotSeek.

### Paragraph-Based Chunking

The `maxTokens` setting is a **ceiling, not a target**. The chunker:

1. Splits text at paragraph boundaries (`\n\n`)
2. Accumulates paragraphs into a chunk
3. Flushes when adding another paragraph would exceed `maxTokens`
4. **Never splits a paragraph across chunks**

```
Example with maxTokens=800:

Paragraph 1: 200 tokens  ─┐
Paragraph 2: 350 tokens   ├─► Chunk 1 (550 tokens)
                         ─┘
Paragraph 3: 400 tokens  ─┐
                          ├─► Chunk 2 (400 tokens) ← under limit, that's OK
                         ─┘
Paragraph 4: 900 tokens  ─┐
                          ├─► Chunk 3 (900 tokens) ← exceeds limit, but kept whole
                         ─┘
```

A chunk might be 400 tokens if that's where the paragraph ends naturally. Paragraphs larger than `maxTokens` are split at sentence boundaries into multiple chunks, preserving all content with correct page location data.

### Truncation Detection (Max Chunks per Paper)

Long papers can exceed `maxChunksPerPaper` (default 100). When that happens the chunker stops adding chunks at the ceiling — silently, in versions before this. The chunker now reports a `wasTruncated` flag alongside `pagesIndexed`/`pagesTotal`:

```
chunkDocumentWithPagesEx(...) → {
  chunks:        [...],
  wasTruncated:  true,
  pagesIndexed:  18,
  pagesTotal:    52,
}
```

These three values are stored on the `items` table (`was_truncated`, `pages_indexed`, `pages_total` — added in schema v7) so the index-status column and the indexing progress window can surface partial coverage to the user. See [README §Indexing Status Column](../README.md#indexing-status-column) for the user-facing glyphs.

To capture the full content of long papers, raise *Max Chunks per Paper* in **Settings → ZotSeek** or switch the affected papers to Abstract mode (tag them with `zotseek-exclude` if you want only the abstract).

### Token Estimation

Tokens are estimated at ~1.3 tokens per whitespace-separated word, plus one token per CJK character:

```
1000 words ≈ 1300 tokens ≈ 6000 characters
1000 Chinese characters ≈ 1000 tokens
```

Chinese and Japanese prose has no spaces between words, so the word count alone put a 1,500-character Chinese paragraph at 2 tokens. That estimate feeds the minimum-paragraph gate (15 tokens), the `maxTokens` ceiling and the sentence-level split, so such paragraphs were dropped from the index entirely (issue #60). One token per character is exact for WordPiece tokenizers (nomic), which split every CJK character, and conservative for SentencePiece ones (bge-m3, e5), which merge some pairs. Sentence splitting recognises `。！？` alongside `.!?`.

| maxTokens | Approximate Size |
|-----------|------------------|
| 500 | ~385 words, ~1500 chars |
| 800 | ~615 words, ~2400 chars |
| 2000 | ~1540 words, ~6000 chars |

### Chunk Overlap

Currently, there is **no overlap** between chunks. Each paragraph belongs to exactly one chunk.

The paper title is prepended to each chunk for embedding context, but this is for retrieval quality, not overlap.

**Why no overlap?**
- Keeps index size predictable
- Paragraphs are natural semantic boundaries in academic writing
- Avoids duplicate matches for the same content

Overlap is common in RAG systems (e.g., LangChain defaults to ~200 token overlap) and could be added as a future enhancement for cases where important information spans paragraph boundaries.

### Note Text Chunking

Child notes are a separate text source (`note`, issue #50), gated by `zotseek.indexNotes` (default `false`) and applied in both indexing modes. When enabled, `collectNoteChunks()` (`src/core/text-extractor.ts`) reads every child note via `item.getNotes()`, converts each note's HTML body to plain text with `noteHtmlToText()` (`src/utils/note-text.ts`), and chunks **each note separately**:

```
item.getNotes() → [noteId, ...]
        │
        ▼
noteHtmlToText(note.getNote())     block tags (<p>, <li>, <div>, ...) → "\n\n"
        │                          <img> stripped; entities unescaped after tags
        ▼
chunkNotes(title, [{key, text}, ...], options)
        │      └─ chunkNoteText() once per note (same paragraph-based splitter
        │         as the main content), then indices re-based across the
        │         combined set and maxChunksPerPaper applied to that set
        ▼
Chunk[] with type: 'note' and noteKey  ─►  appended to the item's other chunks
                                            BEFORE the content hash is computed
```

One note per chunking call, rather than one call over the joined text, for two reasons. The separator between two notes would be `"\n\n"`, which is exactly what the chunker splits paragraphs on, so short notes collapsed into a single chunk and a single vector: an item with three notes totalling 21,000 characters produced one chunk under `maxTokens: 8000`, too diluted to match a query aimed at any one of them. And embedding reuse keys off chunk text, so editing one note changed the joined text and forced every note chunk to be re-embedded — the exact case reuse was built for.

Because note chunks are appended before `hashContent()` runs, editing a note's text changes the item's content hash exactly like editing the PDF would, which is what makes silent re-indexing pick up note edits.

Note chunks do **not** share the main content's `maxChunksPerPaper` budget — `chunkNotes()` applies its own `maxChunks` cap across **all** of the item's notes together (`src/utils/chunker.ts`), and the result is concatenated after whatever the document chunker already produced. The cap sits at that level, not inside `chunkNoteText()`, so five notes cannot claim five budgets; `chunkNoteText()` keeps its own slice as a bound on the work a single runaway note can cause, which cannot change the combined result. An item that fills the ceiling with PDF text and also has note-heavy notes can end up with roughly double `maxChunksPerPaper` chunks in total. Note overflow also does not set `wasTruncated`: that flag is computed from the main-content chunker's result alone, before `collectNoteChunks()` runs, so a note that hits its own cap is truncated silently — it does not surface through the partial-indexing glyph or the progress-window warning described below.

Note chunks carry **no location data**. `pageNumber`, `paragraphIndex`, `startChar` and `endChar` are cleared by `chunkNoteText()`: the shared splitter estimates a page number from character offset, which is meaningful for PDF text and fiction for a note (it would climb one "page" per ~3000 characters of note text). Those fields are persisted and consumed — the Location column in the results table, opening a hit at a page in the PDF reader, and the MCP payload — so a note hit shows an empty Location and never opens the PDF at a page.

What a note chunk carries instead is `noteKey`, the child note's stable 8-char Zotero key, stored in `chunks.note_key` (schema v10). Activating a note result resolves that key against the parent item's library and selects the **note**, which Zotero shows in the right-hand pane, instead of leaving the user to work out which note matched. A key that no longer resolves — the note was deleted or merged since indexing — falls back to selecting the parent item.

`noteHtmlToText()` strips `<script>`/`<style>` blocks and `<img>` tags entirely — every embedding model ZotSeek ships is text-only, so an image contributes nothing, but the text around it is preserved. Entities (`&amp;`, `&lt;`, ...) are unescaped only after tags are stripped, so an escaped `&lt;p&gt;` in a note's body is never mistaken for real markup.

### Note Backfill for Already-Indexed Items

Switching `zotseek.indexNotes` on changes nothing about a library that is already indexed. Bulk indexing decides what to skip by **presence**, not by content: `indexItems()` drops any item `isIndexedByIdentity()` reports as indexed under the active model, whatever its content hash now says. The items whose notes are missing from the index are therefore exactly the ones every bulk path refuses to touch, and the only other trigger (a note edit, through the auto-index path) reaches one item at a time.

"Add Note Text to Index" (`onBackfillNotes()` in `src/index.ts`) closes that gap by feeding those items back through the ordinary bulk pipeline:

```
onBackfillNotes()
        │
        ├── zotseek.indexNotes off ──► refuse and say so (nothing to add)
        │
        ▼
libraryIds from zotseek.indexScope        'user' → [userLibraryID]
        │                                 'all'  → every user/group library
        ▼
collectNoteBackfillItems()  (src/utils/note-backfill.ts)
        │   per item, cheapest rule first:
        │     regular item, not trashed, not exclusion-tagged
        │     has >= 1 child note that is not in the trash
        │     ALREADY indexed under the active model  ◄── one DB query,
        │                                                 reached only by
        │                                                 items with notes
        ▼
indexItems(candidates, { type: 'notes-backfill', libraryIds })
```

`notes-backfill` is a `BulkScope` variant alongside `library` and `collections`, which buys the whole bulk apparatus unchanged: checkpoint batching, the progress window with pause and cancel, and the persisted resume marker that offers to finish an interrupted run at the next startup. Two behaviours key off that variant, and off nothing else, so no other path can reach them:

| Behaviour | Ordinary bulk run | Notes backfill |
|-----------|-------------------|----------------|
| Already-indexed filter in phase 1 | applied | **skipped**; that filter is what makes the backfill necessary |
| `embedChunksWithReuse({ knownUnindexed })` | `true` (every lookup would miss) | **`false`**; every item has chunks under the active model, and only the note chunks are new |
| `filterReindexTargets()` after extraction | not run (nothing to overwrite) | **run**; same two guards as the auto-index path |

The reuse switch is what makes backfilling a whole library affordable. A candidate's document chunks come back from extraction byte-identical, so `splitReusable()` matches them against the stored embeddings by chunk text and only the note chunks reach the model. Extraction itself is not saved: in Full Document mode each candidate PDF is read again, which is also what lets the unchanged-content guard detect items whose notes are already indexed.

`filterReindexTargets()` matters more here than anywhere else. A backfill candidate is by definition already indexed and about to have its chunks **replaced**, which is precisely the exposure the guard was written for: an item whose PDF has become unreachable would otherwise have its full text replaced by a summary chunk plus its notes, permanently and without a visible symptom, because `item_models` survives and every bulk path skips the item afterwards. The guard's own `alreadyIndexed` test is satisfied by every candidate, so it fires exactly where it should.

Two consequences worth knowing:

- **Re-running the backfill is safe but not free.** Items whose notes are already indexed come back with an unchanged content hash and are dropped before embedding or writing, but they are still extracted first.
- **Resuming an interrupted backfill re-lists items the run had already reached.** The resume path rebuilds candidates from the same selection, and "already backfilled" is not one of its rules, so those items pay for a second extraction and are then dropped by the same unchanged-hash guard. Nothing is re-embedded or re-written.

### Partial Writes: Failed Chunks Never Count as Indexed

Until 1.23.0 an item with a chunk that failed to embed was written with the chunks that did embed and an `item_models` row carrying the content hash of the **full** extracted text (#53). Every later run then skipped it: bulk indexing because the item was present, auto-index because the hash matched. The missing passages were never retried and nothing showed it.

`embedChunks()` now reports failures per item (`failedItemIds`, from the `${itemId}_${chunkIndex}` chunk id; an empty pipeline result counts as a failure, it used to drop the chunk silently), and the three write paths (bulk `indexItems`, auto-index `indexItemsSilent`, model switch `reindexForActiveModel`) build their rows through one function, `buildBatchWrite()`, which applies `planBatchWrites()` from `src/core/index-integrity.ts`:

| Item | Chunks written | `item_models` row |
|------|----------------|-------------------|
| No failed chunk | all | written |
| Failed chunk, first time under this model | the ones that embedded, replacing any from an earlier attempt | **none**: the item still counts as not indexed, so the next run retries it |
| Failed chunk, already indexed under this model | **none**: its old chunks stay | **unchanged**: the old hash makes the next edit or repair retry it |

The last row means a failed re-index never leaves an item worse than it was before the run. `putBatch(…, { skipItemModelsFor })` is the store side: those items get their chunks without an `item_models` upsert.

### Index Repair (Verify and Repair Index)

Three problems shared one cause, that an indexed item is never looked at again unless its text changes: partial writes from before the rule above (#53), note chunks written before schema v10 with `note_key IS NULL` (#52), and items chunked before the references fix (#68). One pass covers all three, because the content hash is computed from the chunk texts and embedding reuse matches stored chunk text exactly: re-extracting an item and comparing it with what is stored finds every case, and rewriting it re-embeds only chunk text that is new.

```
runIndexRepair({ modelId })                       (src/index.ts)
        │   stops at once, and between items, if getActiveModelId() !== modelId
        ▼
listIndexedIdentities(modelId)                     every item with an item_models row,
        │                                          any library, whatever indexScope says now
        ▼
per item:
  missing / trashed ─────────────────────────────► skipped, counted
  getItemChunkProfile()  hash, chunk count by text_source, note chunks without note_key
        │
        ├── full mode, a PDF or snapshot file not on this computer ──► kept as is
        │
        ▼
  extract the way it was indexed:
    mode  = 'full' if it has content/methods/findings chunks, else 'abstract'
    notes = only if it already has note chunks (ChunkOptions.includeNotes)
    chunk size and cap from the current preferences
        │
        ├── full mode, no document text, item has a PDF ───► kept as is (PDF unreadable)
        │
        ▼
  repairReasons(profile, extracted)
        ├── []  ───────────────────────────────────► untouched: no write, no indexed_at bump
        └── content-changed | chunk-count-differs | note-links-missing
                │
                ▼
        embedChunksWithReuse → buildBatchWrite → putBatch(replaceItems)
```

The file check comes before extraction because extraction does not fail on a missing PDF. `getFullTextByPage()` gets nothing from `PDFWorker`, and the fallback `getFullText()` reads `attachment.attachmentText`, which for a PDF returns Zotero's full-text cache whether or not the file exists. The item would be rewritten from that text with estimated page numbers and different chunk boundaries, and recorded as current. A missing snapshot gives no text at all, so the item would drop to its summary chunk and the next repair would infer abstract mode for it. `keepExistingWhenFileMissing()` keeps any Full Document item with a PDF or snapshot attachment whose `fileExists()` is false.

Auto-index batches that arrive while the pass (or any other run) holds the indexer are not dropped: `indexItemsSilent()` adds them to a deferred set, and the `finally` of every run hands them back to auto-indexing once the indexer is free.

The pass is conservative by design: it repairs what is in the index and never resyncs it to today's preferences. Following the current `indexingMode` would strip the full text of every item if the setting had moved to Abstract, and following `indexNotes` would delete note chunks; a deliberate resync is clearing and re-indexing. Adding notes to items without them stays the job of the notes backfill.

Delivery: a `BulkScope` variant `{ type: 'repair'; modelId }` is persisted for runs of 25 items or more, so a crash offers to resume (the resumed run re-checks every item; unchanged ones cost an extraction and no write). Two prefs, `zotseek.repair.done` and `zotseek.repair.offered`, hold JSON maps `modelId → REPAIR_VERSION`. After startup, once crash resume has settled, `maybeOfferRepair()` asks once per model; a model with nothing indexed is marked done without asking, and so is a model that `reindexForActiveModel` built from nothing. A completed pass records `done`; a cancelled one does not. Bumping `REPAIR_VERSION` offers the pass again to everyone.

**Cost, measured.** On 2026-12-01 the pass ran over the maintainer's library: 2,601 items under `nomic-embed-text-v1.5`, 2,041 of them in Full Document mode, indexed with 1.22.x. It took 6,222 s (1 h 44 min) on a 14-thread Apple Silicon Mac.

| | Result |
|---|---|
| Items checked | 2,598 (3 deleted since indexing) |
| Repaired | 2,150: content changed 2,018, chunk count differs 1,825, note links missing 289 (an item can have several reasons) |
| Untouched | 448 |
| Passages embedded / reused | 23,305 / 124,755 |
| Note chunks without `note_key` | 289 before, 0 after |
| Chunks under the model | 146,793 before, 149,904 after |
| Kept (PDF unreachable), unreadable, to retry | 0, 0, 0 |

The design expected 15 to 60 minutes, with re-extraction (about 0.3 s per PDF of up to 40 pages) as the main cost. The pass took about 3 s per Full Document item, so the rest goes to re-embedding and writing. Chunks pack paragraphs up to `maxTokens`, so a paragraph the #68 chunker keeps or drops moves the boundary of every later chunk of the item, and reuse matches stored chunks by exact text: a chunk whose boundaries moved is embedded again even when most of its text is unchanged. `estimateRepairMinutes()` uses 3 s per Full Document item and 0.2 s per other item, and the dialogs say a slower computer takes longer. A chunker whose boundaries did not cascade would make future extractor fixes much cheaper to deliver.

---

## Section-Aware Chunking

### Academic Paper Structure

Unlike generic chunkers that split at arbitrary character boundaries, our chunker respects academic paper structure:

```
┌─────────────────────────────────────────────────────────────────────┐
│                    SECTION-AWARE CHUNKING                            │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  INPUT: Full PDF Text                                               │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ Title: Deep Learning for Medical Diagnosis                   │   │
│  │                                                              │   │
│  │ Abstract: We propose a novel approach to medical...          │   │
│  │                                                              │   │
│  │ 1. Introduction                                              │   │
│  │ Machine learning has revolutionized healthcare...            │   │
│  │                                                              │   │
│  │ 2. Related Work                                              │   │
│  │ Prior studies by Smith et al. (2020) showed...              │   │
│  │                                                              │   │
│  │ 3. Methods                                                   │   │
│  │ We collected data from 500 patients...                       │   │
│  │                                                              │   │
│  │ 4. Results                                                   │   │
│  │ Our analysis shows 95% accuracy...                          │   │
│  │                                                              │   │
│  │ 5. Discussion                                                │   │
│  │ These findings suggest that AI can assist...                │   │
│  │                                                              │   │
│  │ 6. Conclusion                                                │   │
│  │ In summary, we demonstrated...                              │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                              │                                       │
│                              ▼                                       │
│  OUTPUT: Semantic Chunks                                            │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │                                                              │  │
│  │  CHUNK 1: summary                                            │  │
│  │  ├── Title + Abstract                                        │  │
│  │  └── "What is this paper about?"                             │  │
│  │                                                              │  │
│  │  CHUNK 2-3: methods                                          │  │
│  │  ├── Introduction + Related Work + Methods                   │  │
│  │  └── "How did they do it?"                                   │  │
│  │                                                              │  │
│  │  CHUNK 4-5: findings                                         │  │
│  │  ├── Results + Discussion + Conclusion                       │  │
│  │  └── "What did they find?"                                   │  │
│  │                                                              │  │
│  └──────────────────────────────────────────────────────────────┘  │
│                                                                      │
│  SECTION PATTERNS DETECTED:                                         │
│  ├── Methods-like: Introduction, Background, Literature Review,     │
│  │                 Methods, Methodology, Materials, Data Collection │
│  │                                                                  │
│  └── Findings-like: Results, Findings, Evaluation, Discussion,     │
│                     Conclusions, Implications, Limitations         │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

### Chunk Types and Display

| Chunk Type | Contains | Source Display | Purpose |
|------------|----------|----------------|---------|
| `summary` | Title + Abstract | "Abstract" | What is this paper about? |
| `methods` | Intro, Background, Methods | "Methods" | How did they do it? |
| `findings` | Results, Discussion, Conclusions | "Results" | What did they find? |
| `content` | Fallback (no sections detected) | "Content" | Generic content |
| `note` | Child note text (opt-in) | "Note" | What did the reader annotate? |

### Fallback Behavior

When a PDF doesn't have recognizable section headers (e.g., book chapters, reports, non-standard formats):

1. **Section detection fails** - No "Results", "Methods", etc. found
2. **Fallback triggered** - Entire text split at paragraph boundaries
3. **Chunks labeled `content`** - Displays as "Content" in Source column

| Document Type | Chunks Created | Source Column Shows |
|---------------|----------------|---------------------|
| Standard academic paper | summary + methods + findings | Abstract, Methods, Results |
| Book chapter / Report | summary + content chunks | Abstract, Content, Content... |
| Abstract-only mode | summary only | Abstract |
| No PDF, no abstract | title only | Abstract |

The search still works perfectly with `content` chunks - you just won't know which *part* of the document matched.

### References Filtering

Full Document mode keeps reference lists out of the index without cutting the document at them (`src/utils/references.ts`, issue #68).

**Why the header is found on raw lines.** Zotero's PDFWorker returns each page with one paragraph per line, separated by a single newline, never a blank line. `extractParagraphsFromPage` therefore merges every line that does not end a sentence into the next one, which glues a short "References" line to the back matter before it ("Conflicts of Interest: none declared References Smith J…") and to the first entries after it. Measured on 30 real PDFs, a header test on the merged paragraph matched in 0 of the 24 papers that have a references line. The header is detected on the page's raw lines instead, and located again inside the merged paragraph by the raw line that precedes it.

```
┌─────────────────────────────────────────────────────────────────────┐
│                    REFERENCES REGION                                 │
├─────────────────────────────────────────────────────────────────────┤
│  Page 1-6: Abstract ... Conclusion             ✓ INDEXED             │
│            (rule outside the region: only numbered entries with      │
│             an author and a year are skipped)                        │
│  Page 7:   Discussion paragraph                ✓ INDEXED             │
│            "Conflicts of Interest: none"       split off, kept       │
│            References                          ← region starts here  │
│            Smith J, Jones A (2021) ...         ✗ SKIPPED             │
│  Page 8:   More entries                        ✗ SKIPPED             │
│  Page 9:   Appendix A. Interview protocol...   ✓ INDEXED             │
│            (rule inside the region: only reference blocks are        │
│             skipped, everything else stays)                          │
└─────────────────────────────────────────────────────────────────────┘
```

- **Headers**: References, Reference, References and Notes, Bibliography, Works Cited, Literature Cited, Références, Bibliographie, Referências, Bibliografia, Referencias, Bibliografía, Literatur, Literaturverzeichnis; optionally numbered ("7. References") or followed by a colon.
- **No cutoff**: from the header on, the rest of the document is the references region, but every page is still read. Appendices, author notes and later chapters (books with references per chapter) are indexed.
- **Inside the region** a paragraph is skipped when it starts with an author entry and has a year in its first 300 characters, or when it is dense with reference signals: at least 2, and at least one per 60 characters. Signals are years, `volume:pages`, DOIs and author names in the three orders styles use ("Smith, J. A.", "Hotez PJ,", "S. E. Shladover"). A paragraph with a single citation stays, so prose after a contents line that happens to read "References" survives.
- **Outside the region** only a numbered entry ("[12] Smith, J.", "3. Hotez PJ,") with a year in its first 300 characters is skipped. That catches reference lists printed without a header while leaving numbered lists and sentences such as "Smith, J. A. (2021) showed…" in the index.
- **Segmentation is untouched**: only the paragraph holding the header is split; every other paragraph keeps its exact text. The content hash (computed from chunk text) and [embedding reuse](#embedding-reuse-on-re-index) depend on that, so re-extracting an item re-embeds only the text the filter now keeps or drops.

Measured against the previous filter on 100 random PDFs that were not used for tuning:

| | Before | After |
|---|---|---|
| Body text skipped (pages 2 up to the references) | 5.5% | 0.3% |
| Text after the header indexed, articles (includes appendices and bios) | 39.6% | 25.6% |
| Papers at the 100-chunk cap | 33 | 29 |

Before this, a references header was only recognised when it happened to stand alone (blank-line text or a header that ended its page), and then every later page was skipped; citation patterns such as `(2021).`, `Vol. 12` or `doi:` ran on every paragraph and dropped whole merged paragraphs of body text for a single hit.

### Performance-Optimized Chunking

See [Chunking Strategy](#chunking-strategy) for detailed trade-offs. Summary:

| Chunk Size | Time per Chunk | Notes |
|------------|----------------|-------|
| 7000 tokens | ~45 seconds | Too slow for practical use |
| 2000 tokens | ~3 seconds | **Default** |
| 800 tokens | ~0.5 seconds | Higher precision, finds specific passages |
| 500 tokens | ~0.3 seconds | Fastest, highest precision |

**Default settings:**
- `maxTokens`: 2000 — tuned for Firefox 140+ WASM
- `maxChunksPerPaper`: 100 — covers most full papers
- Paragraph-aware splitting (never splits mid-paragraph)

---

## Performance Optimizations

### Embedding Cache

Search scores passages from an in-memory copy of the index (`src/core/embedding-cache.ts`).

```
first search ──► SQLite ──► decode ──► cache ──► score
later searches ───────────────────────► cache ──► score
any write to the index ──► cache dropped, read again by the next search
```

**Contents:** one unit-length `Float32Array` per passage (3 KB at 768 dimensions), with item identity, title, chunk index, page, paragraph, text source and model. No passage text or abstracts.

**Lifetime:** the cache does not expire. Every write path calls `invalidate()`, as does losing and restoring the database attachment. The write count is kept on the `Zotero` object, so the copies held by the plugin and by each search dialog all see it. A load that a write overtakes is returned to whoever was waiting and not kept.

**Loading:** `loadForCache()` reads 50 papers per query and has garbage collected every 8 queries, so rows already decoded do not pile up. `src/core/vector-decoder.ts` decodes base64 (or legacy JSON) straight into shared blocks.

On a Mac with Apple Silicon and a library of 2,601 papers (about 150,000 passages), compared with 1.23.1:

| | Before | Now |
|---|--------|-----|
| Loading the index | 5.3 s | 1.0 s |
| First search after starting Zotero | 5.7 s | 1.5 s |
| Peak memory above rest for that search, model included | 6.1 GB | 1.6 GB |

### Embedding Reuse on Re-Index

Re-indexing an item used to re-embed every one of its chunks, which is fine when a new paper arrives but wasteful once a note edit (or any other silent re-index) touches one paragraph of a long item. `splitReusable()` (`src/core/embedding-reuse.ts`) keys reuse by **chunk text**, not chunk position, so inserting, deleting or reordering chunks — exactly what happens when a note grows or a paragraph is edited — does not invalidate the chunks that did not change:

```
Re-index triggered (note edit, silent re-index, ...)
        │
        ▼
Extract + chunk item  ──►  new chunk texts, per item
        │
        ▼
getChunkTextEmbeddings(libraryKey, itemKey, activeModelId)
        │   two single-column reads per item (not one query per chunk):
        │   chunk text → stored embedding, for the ACTIVE model only
        ▼
splitReusable(candidates, stored, activeModelId)
        │
        ├── stored.modelId !== activeModelId ──► ALL chunks to embed (clean miss;
        │                                          never reuse vectors from another
        │                                          embedding space)
        │
        ├── chunk text matches a stored embedding ──► reused (no embedding call)
        │
        └── chunk text is new/changed ──► sent to embedChunks()
        │
        ▼
putBatch(merged, { replaceItems: true })
        │   one transaction: delete the item's chunks for the active model,
        ▼   then write the merged (reused + newly embedded) set
committed, or nothing happened at all
```

Clearing the item's existing chunks for the active model before writing the merged set (rather than upserting in place) matters once note edits can shrink an item's chunk count: without it, an item whose note got shorter would keep orphaned chunks at the old, now-unused higher indices.

The delete lives **inside** `putBatch`'s transaction rather than in the caller, because this path now replaces chunks instead of only adding them, and it runs unattended. A caller-side delete leaves a window in which the old chunks are gone and the new ones are not yet written; a crash, a quit, a dropped database ATTACH or a throwing insert in that window would destroy the chunks of every item in the batch. `item_models` is deliberately never deleted — the same transaction re-upserts it — so an aborted transaction leaves the item exactly as it was.

The two paths that **replace** an already-indexed item's chunks, the auto-index path and the notes backfill, additionally refuse to write in two cases, both of which drop the item rather than write part of it:

| Condition | Why |
|-----------|-----|
| The content hash for the active model is unchanged | The write would produce byte-identical chunks. Most note notifications land here, because Zotero fires `modify` on saves that do not change a note's text. |
| Full mode produced no document body (`methods`/`findings`/`content`) although the item has a PDF attachment | The PDF is unreachable (linked file on an unmounted volume, download-as-needed) or extraction failed. Writing would replace a fully indexed paper with a single summary chunk — invisible damage, since `item_models` survives, the status column still shows a full tick, and every bulk path skips the item afterwards. |

Neither guard applies to an ordinary bulk run: it only ever writes items with no chunks under the active model, so it has nothing to overwrite, and abstract-only chunks for a scanned image-only PDF are better than nothing. That same fact lets it skip the reuse lookup entirely (`knownUnindexed: true`), because every lookup would be a guaranteed miss. The notes backfill inverts both: it is the one bulk run whose items are all already indexed, so it runs the guards and takes the reuse path. See [Note Backfill for Already-Indexed Items](#note-backfill-for-already-indexed-items).

### Performance Benchmarks

Tested on MacBook Pro M3:

| Operation | Time |
|-----------|------|
| Model loading | ~1.5 seconds |
| Index 1 chunk | ~3 seconds |
| Index 10 papers (40 chunks) | ~2 minutes |
| First search | ~200ms on a small library (see [Embedding Cache](#embedding-cache) for a large one) |
| Subsequent searches | <50ms |
| Hybrid search | ~150ms |

---

## Embedding Model Registry

### Curated Model Set

ZotSeek uses a single source of truth — `src/core/model-registry.ts` — that defines each selectable model:

| Model ID | Label | Dims | Pooling | Prefixes | Bundled | Approx. size |
|----------|-------|------|---------|----------|---------|--------------|
| `nomic-embed-text-v1.5` | Nomic v1.5 (English, balanced) | 768 | mean | `search_query:` / `search_document:` | Yes | ~130 MB |
| `paraphrase-multilingual-MiniLM-L12-v2` | MiniLM multilingual (small, fast) | 384 | mean | none | No | ~135 MB |
| `multilingual-e5-base` | Multilingual E5 base | 768 | mean | `query:` / `passage:` | No | ~110 MB |
| `bge-m3` | BGE-M3 (top multilingual) | 1024 | cls | none | No | ~570 MB |

Each `ModelConfig` specifies:
- `dimensions` — embedding vector length; determines cosine-similarity space. Embeddings from different models are **not** interchangeable.
- `pooling` — `mean` averages all token embeddings; `cls` uses the `[CLS]` token. Must match the model's training setup.
- `queryPrefix` / `docPrefix` — instruction strings prepended to queries and documents respectively. Nomic and E5 use these to shift the embedding towards retrieval mode; MiniLM and BGE-M3 do not need them.
- `onnxFile` — path within the Hugging Face repo to the quantized ONNX file.
- `bundled` — `true` only for the default model shipped inside the XPI (`chrome://zotseek/content/models/`). Non-bundled models are downloaded into `zotseek-models/` inside the Zotero **profile** directory and served from `resource://zotseek-models/`.

  Downloads used to go to the Zotero **data** directory, and models still there are read from `resource://zotseek-models-legacy/` so they keep working. The data directory is the one users relocate to a NAS, an external drive or a synced folder, and reading hundreds of MB of ONNX weights over a network share stalls the load outright, so weights (which are re-downloadable and are not user data) no longer follow the library.

### Partitioned Search by Model

Every embedding chunk in the database carries a `model_id` column. At query time:

```
Active model: "multilingual-e5-base"
                        │
                        ▼
         Filter chunks WHERE model_id = "multilingual-e5-base"
                        │
                        ▼
         Cosine similarity computed only within this partition
```

Embeddings from different models live side-by-side in the `chunks` table but are never compared against each other. Switching the active model in preferences changes which partition the next search reads from — without deleting or invalidating the other partitions.

### Switching Models

When the user changes the active model (`zotseek.embeddingModel` pref), the workflow is:

```
1. Persist new model_id via setActiveModelId()
2. Reload EmbeddingPipeline (re-reads getActiveModel() on next init)
3. Check item_models for items not yet covered by the new model
4. Offer background re-index for uncovered items
   ├── Items already indexed with the new model → instant, no re-work
   └── Items not yet indexed → queued for background embedding
5. Search immediately uses the new model's partition
   └── Results show only items indexed with the new model
```

Items indexed with the previous model retain their embeddings. Switching back to that model restores its full result set instantly without re-indexing.

### Model-Aware Indexing and find_similar

All read paths that gate or drive indexing work are model-aware via `item_models`:

- **`isIndexedByIdentity(libraryKey, itemKey, modelId)`** — used by auto-index, manual "Index Library," and the "Index remaining" button. An item counts as covered only when a row exists in `item_models` for the active `model_id`. The result is that "Index Library" backfills items not yet covered by the active model, rather than skipping everything that was ever indexed.
- **`getItemChunksByIdentity(libraryKey, itemKey, modelId)`** and **`getChunkByPk(itemPk, chunkIndex, modelId)`** — used by `find_similar` / "Find Related Documents." They filter `chunks` by `model_id`, so the source item's embedding and all candidate embeddings come from the same model's vector space. Switching the active model changes which partition similarity is computed in.

Three model-aware triggers can re-index the library, all preserving embeddings from other models:
1. The prompt shown immediately after switching to a new model.
2. The **Index remaining N** button on the coverage line in Settings (shows count of items lacking coverage for the active model).
3. The toolbar / right-click **Index Library** action.

### Server-Backed Embeddings

Issue #42 adds a second `runtime` to `ModelConfig` alongside the in-process ChromeWorker: `'server'`, which delegates embedding generation to a local OpenAI-compatible inference server (LM Studio, Ollama, llama.cpp or vLLM), all of which expose `POST /v1/embeddings` and `GET /v1/models` on localhost.

**Provider branch:** `EmbeddingPipeline.init()` reads the active model's `runtime` and initializes one of two code paths. Both converge on the same `embed()` / `embedDocuments()` call surface used by the rest of the search engine, so callers never branch on runtime themselves:

```
                         getActiveModel()
                                │
                                ▼
                       ┌─────────────────┐
                       │  model.runtime  │
                       └────────┬────────┘
                   'onnx'       │        'server'
             ┌──────────────────┴──────────────────┐
             ▼                                      ▼
     initWorker()                          initServerClient()
     ChromeWorker + Transformers.js         ServerEmbeddingClient
     (WASM, in-process)                     (HTTP, loopback-only)
             │                                      │
             ▼                                      ▼
     per-chunk embed, one retry            probe() checks dims match
             │                              ModelConfig.dimensions,
             │                              then embed() in groups
             │                              of 32 chunks/request
             └──────────────────┬───────────────────┘
                                ▼
                    embedChunks() (src/index.ts)
                    shared by indexLibrary, auto-index,
                    and reindexForActiveModel
```

**Request batching:** the server runtime groups chunks into requests of `SERVER_EMBED_GROUP = 32` (`embedChunks()` in `src/index.ts`), one HTTP round-trip per group, rather than one request per chunk as the ONNX path does internally. This amortizes HTTP overhead across chunks; the response array is re-sorted by the `index` field the OpenAI embeddings API returns, so out-of-order responses cannot misalign chunk IDs with vectors.

**Model ID namespacing:** every server model is added under an id produced by `sanitizeServerModelId(serverModelName)`, which slugifies the server's model name and prefixes it: `server:<slug>` (e.g. `server:nomic-embed-text-v1.5`). This guarantees a server-backed model never collides with a same-named bundled or Hugging Face model in the `chunks.model_id` partition, even though the underlying weights may be identical: a `server:` id is always its own vector space, requiring its own one-time index pass. Previous indexes (ONNX or other server models) are retained untouched, exactly like switching between any two models (see "Switching Models" above).

**Prefix handling:** ZotSeek applies task prefixes (`search_query: ` / `search_document: ` style instruction strings), not the server. `inferServerPrefixes(serverModelName)` guesses sensible defaults from the model name (`nomic` → Nomic-style prefixes, `e5` → E5-style prefixes, otherwise none) at Add-model time in Settings, and the fields are editable before confirming. The chosen prefixes are stored on the `ServerModelEntry` and applied client-side via the same `applyPrefix()` helper used for ONNX models, so the server always receives already-prefixed text and never needs to know about prefixes itself. The family-to-prefix table lives entirely in `inferServerPrefixes()` in `model-registry.ts`; it is a simple name-substring heuristic, not a lookup against real model metadata, so it can guess wrong for unlisted families, which is why the Settings UI always allows a manual override before Add.

**Failure semantics:** `ServerEmbeddingClient.embed()` retries network errors, timeouts and 5xx responses with a bounded backoff of 2s, 5s, then 15s; a 4xx response fails immediately (a configuration problem that retrying cannot fix). After the retry budget is exhausted, the client throws `ServerUnavailableError`, which propagates out of `embedChunks()` to the caller's outer catch and stops the run cleanly, the same way a cancellation does. There is deliberately **no fallback to the in-process ONNX model**: silently switching runtimes mid-run would mix two different vector spaces under one `model_id`. Update Index resumes from the same checkpoint mechanism used for any interrupted run once the server is back.

**Dimension-mismatch guard:** `initServerClient()` calls `client.probe()` (a one-text `/v1/embeddings` call) on every pipeline init and compares the returned vector length against the `dimensions` recorded on the `ModelConfig` when the model was added. A mismatch (the server operator swapped the model behind that name) throws immediately, before any chunk is embedded, rather than silently writing wrong-length vectors into the `chunks` table. The error message tells the user to remove and re-add the model in Settings, which re-probes and records the new dimension count (a re-index is then required, since the old vectors are no longer comparable).

**Loopback enforcement:** every request URL, not just the configured base URL, passes through `assertLoopbackUrl()` at request time, which allow-lists `127.0.0.1`, `localhost` and `[::1]` and rejects everything else, including a redirect target (`fetch` is called with `redirect: 'error'`, so a redirect off-loopback aborts rather than being followed). There is no preference to disable this check.

---

## Database Schema

ZotSeek stores embeddings in a separate SQLite database (`zotseek.sqlite`) attached to Zotero's main connection. The schema is normalized into three tables:

- **`items`** — one row per indexed paper, keyed by an internal autoincrement `item_pk`, with its stable identity (`library_key`, `item_key`) and metadata (title, abstract).
- **`chunks`** — one row per embedding chunk per model, referencing `item_pk`, with the chunk text, source label, base64-encoded Float32 embedding, location metadata (page, paragraph, char offsets, bbox) and, for note chunks, the key of the note the chunk came from (`note_key`).
- **`item_models`** — one row per (item, model), holding that pairing's indexing status: timestamp, content hash, and truncation/coverage fields (`was_truncated`, `pages_indexed`, `pages_total`).

The indexing status lives on `item_models` rather than `items` because it is inherently per-model; see [Per-Model Embeddings (Schema v9)](#per-model-embeddings-schema-v9) below.

### Stable Identity (Schema v8)

ZotSeek identifies indexed items using a stable `(library_key, item_key)` pair, decoupled from Zotero's mutable local IDs:

- `library_key`: `'user'` for the user library, or `'group:<groupID>'` where `<groupID>` is the server-assigned Zotero group ID.
- `item_key`: Zotero's 8-character `Item.key`, generated once at item creation and propagated by sync.

Both identifiers are stable across all machines syncing the same library, and survive Zotero reinstalls, profile rebuilds, and database moves. The `items` table uses an internal autoincrement `item_pk` as the primary key referenced by `chunks`. Local `Zotero.Item.id` values are resolved at runtime via `identity-resolver.ts` and never stored.

Migration from v7 to v8 resolves each row's identity using the stored `item_key` (which v7 already populated), so cross-machine database copies succeed even when local `item_id` values from the source machine no longer match the destination's local IDs.

### Per-Model Embeddings (Schema v9)

Schema v9 extends the database to hold embeddings from multiple models simultaneously:

**`chunks` table** — primary key promoted to `(item_pk, chunk_index, model_id)`. A given paragraph can now have one row per model, each with its own embedding vector. The search engine filters by the active `model_id` before computing cosine similarity, so results are always within a single model's embedding space.

**`item_models` table** — records per-(item, model) indexing status:
- `item_pk` (FK to `items`), `model_id` (composite PK together)
- `indexed_at`, `content_hash`, `was_truncated`, `pages_indexed`, `pages_total`

The per-item status columns (`was_truncated`, `pages_indexed`, `pages_total`) that were on the `items` table in v7/v8 are now on `item_models` because they are inherently per-(item, model): a paper may be fully indexed under one model but truncated under another if the chunk count varies. The `items` table loses these columns; queries check `item_models` for the active model.

**Migration v8 → v9:** existing `chunks` rows have `model_id` back-filled from the `items.model_id` column (which recorded the last model used to index that item). Rows from `items` that have per-item status columns are migrated into `item_models` for each item's recorded model. A backup is written to `zotseek.sqlite.v8.bak` before the migration starts.

### Note Identity (Schema v10)

Schema v10 adds a single nullable column, `chunks.note_key`, holding the stable 8-char Zotero key of the child note a `note` chunk was cut from. It is `NULL` for every other chunk.

The **key** is stored rather than the note's local `Zotero.Item.id`, for the same reason v8 moved items off local IDs: local IDs differ between machines, and keeping them out of `zotseek.sqlite` is what lets the file be copied between installs. The key is resolved to a local ID at click time, via the parent item's library (a child note always lives in its parent's library).

An existing column was deliberately not reused. `bbox` is TEXT and unused for note chunks, but it is documented as PDF bounding-box coordinates, and overloading it would mislead the next reader.

**Migration v9 → v10:** `ALTER TABLE chunks ADD COLUMN note_key TEXT`, and nothing else. No backup file and no back-fill: appending a nullable column rewrites no rows, so there is nothing to lose, and existing rows keeping `NULL` is correct — they are either not note chunks at all, or note chunks written before the column existed, which open their parent item until the item is re-indexed. Like every other migration here, it detects its own done-ness with `PRAGMA table_info(chunks)` rather than by reading the stored `schema_version`, which `createTables()` bumps unconditionally.

---

## Query Analysis

The plugin automatically adjusts semantic vs keyword weights based on query characteristics:

```
┌─────────────────────────────────────────────────────────────────────┐
│                      QUERY ANALYSIS                                  │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  KEYWORD BOOSTERS (favor exact matching):                           │
│  ┌────────────────────────────────────────────────────────────────┐│
│  │ Pattern              │ Example              │ Boost            ││
│  ├──────────────────────┼──────────────────────┼──────────────────┤│
│  │ Year present         │ "Smith 2023"         │ +15% keyword     ││
│  │ Author pattern       │ "Jones et al."       │ +20% keyword     ││
│  │ Acronym              │ "RLHF models"        │ +10% keyword     ││
│  │ Quoted phrase        │ "machine learning"   │ +15% keyword     ││
│  │ Special characters   │ "p < 0.05"           │ +10% keyword     ││
│  └────────────────────────────────────────────────────────────────┘│
│                                                                      │
│  SEMANTIC BOOSTERS (favor meaning matching):                        │
│  ┌────────────────────────────────────────────────────────────────┐│
│  │ Pattern              │ Example                      │ Boost    ││
│  ├──────────────────────┼──────────────────────────────┼──────────┤│
│  │ Question format      │ "how does AI affect..."      │ +15% sem ││
│  │ Conceptual (4+ words)│ "trust in automated systems" │ +10% sem ││
│  └────────────────────────────────────────────────────────────────┘│
│                                                                      │
│  EXAMPLES:                                                          │
│  ┌────────────────────────────────────────────────────────────────┐│
│  │ Query                        │ Weight │ Reasoning              ││
│  ├──────────────────────────────┼────────┼────────────────────────┤│
│  │ "Smith 2023"                 │ 35%/65%│ Year + author pattern  ││
│  │ "how does AI affect trust"   │ 65%/35%│ Question + conceptual  ││
│  │ "machine learning"           │ 50%/50%│ Balanced query         ││
│  │ "PRISMA 2020 guidelines"     │ 25%/75%│ Acronym + year         ││
│  └────────────────────────────────────────────────────────────────┘│
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

### Resolving Keyword Matches to Papers

Zotero's quick search returns whichever item holds the matching text. For a
phrase in a PDF that is the attachment; for a phrase in a note it is the note.
Neither is a result ZotSeek can rank, so every match is resolved to the item it
belongs to before anything else happens:

```
Zotero.Search (quicksearch-everything)
        │
        ▼
  matched items ──── attachment ──┐
                     note ────────┼──► the paper it hangs from
                     annotation ──┘
                     regular item ───► itself
                     standalone note/attachment ───► dropped (nothing indexed)
        │
        ▼
  drop books (zotseek.excludeBooks), read from the RESOLVED item's type
        │
        ▼
  dedupe by resolved item (11 matching PDFs on one paper = 1 result)
        │
        ▼
  relevance scoring below, then top K
```

Order matters at every step. The book filter cannot be a search condition,
because the match's own type is `attachment` and only the resolved paper can be
a book. Deduping has to happen before the results are capped, otherwise one
paper's attachments would fill the cap and crowd out other papers. And the cap
itself is applied only after scoring, since Zotero returns its matches in no
relevance order at all.

Grandchildren resolve in one step: an annotation hangs off an attachment, and
what it resolves to is the paper at the top of that chain, not the PDF.

#### Annotation matches keep their annotation

Resolution used to discard *what* matched along with the child. For a PDF or a
note that is harmless, because the back-fill (see `backfillKeywordHits`) finds
the indexed passage holding the query's words. Annotation comments are not
indexed, so for a phrase that exists only in a comment no passage holds it, and
the back-fill fell back to the passage closest in meaning, which was usually
unrelated (issue #65).

The keyword leg therefore keeps, per paper, the matched annotation covering the
most query terms (comment and highlighted text counted together), and a
keyword-only hit shows it when it covers more terms than the chosen passage:

```
keyword-only hit with a matched annotation
        │
        ├── annotation terms >  passage terms ──► excerpt = comment + “highlight”
        │                                         textSource 'annotation', page from
        │                                         annotationPosition.pageIndex, opens
        │                                         the reader on the annotation
        └── annotation terms <= passage terms ──► the passage stays (a true excerpt
                                                  with a page in the document)
```

`keyword` mode reads no passages, so a matched annotation is always the excerpt
there. Rows the semantic leg also found keep their semantic chunk. The logic is
pure and tested in `src/core/keyword-annotations.ts`; the `'annotation'`
`TextSourceType` is never written to the database.

### Keyword Scoring

For keyword-only results, we calculate relevance scores based on:

```
Base score: 0.50 (any match)

Bonuses:
├── Title match:     +0.30 × (matched_terms / total_terms)
├── All in title:    +0.15 (if ALL query terms appear in title)
├── Year match:      +0.15 (if query contains the paper's year)
└── Author match:    +0.10 (if query matches author last name, 3+ chars)

Maximum: 1.00 (100%)
```

---

## Configuration

### Search Settings

| Preference | Default | Description |
|------------|---------|-------------|
| `hybridSearch.mode` | `"hybrid"` | `"hybrid"`, `"semantic"`, or `"keyword"` |
| `hybridSearch.semanticWeightPercent` | `50` | Balance (0=keyword, 100=semantic) |
| `hybridSearch.rrfK` | `60` | RRF constant (higher = more weight to top ranks) |
| `hybridSearch.autoAdjustWeights` | `true` | Auto-adjust based on query analysis |
| `minSimilarityPercent` | `30` | Minimum similarity of semantic matches |
| `citationDialog.enabled` | `true` | Related passages in Zotero's citation dialog |
| `relevanceFloor` | unset | Measured per model by ZotSeek, not a user setting (see [Relevance Floor](#relevance-floor)) |

### Chunking Settings

| Preference | Default | Description |
|------------|---------|-------------|
| `indexingMode` | `"full"` | `"abstract"` or `"full"` |
| `maxTokens` | `2000` | Max tokens per chunk |
| `maxChunksPerPaper` | `100` | Max chunks per paper |

### Chunk Size Trade-offs (Empirical Analysis)

A retrieval evaluation comparing maxTokens=512 vs maxTokens=2000 was conducted using 486 citation-pair queries across 646 papers. Citation pairs (A cites B) served as ground truth: when searching with paper A's abstract, cited paper B should appear in the top results.

**Quality results (no meaningful difference):**

| Metric | 512 tokens | 2000 tokens | Delta |
|--------|-----------|-------------|-------|
| MRR | 0.2514 | 0.2550 | -0.4% |
| Recall@10 | 0.3014 | 0.3095 | -0.8% |
| NDCG@10 | 0.2177 | 0.2236 | -0.6% |

**Indexing speed in Zotero (WASM, 50 papers):**

| | 512 tokens | 2000 tokens |
|--|-----------|-------------|
| Chunks/paper | 99.0 | 93.9 |
| Total time | 22.1 min | 23.9 min |
| Per item | 26.5s | 28.7s |

Both strategies produce similar chunk counts because most papers hit the `maxChunksPerPaper` ceiling. The per-chunk embedding time is lower for 512 tokens (~0.4s vs ~0.9s in WASM), but the higher chunk count negates the advantage.

**Conclusion:** `maxTokens` has negligible impact on both quality and speed in practice. The effective bottleneck is `maxChunksPerPaper`, not chunk granularity.

Full eval framework: `eval/` directory. Raw results: `eval/data/eval-results.json`.

---

## Summary

ZotSeek combines:

1. **Semantic Understanding** - AI embeddings capture meaning, not just keywords
2. **Keyword Precision** - Zotero's search finds exact author/year/term matches
3. **Intelligent Fusion** - RRF combines both without score normalization
4. **Section Awareness** - Chunks respect academic paper structure
5. **Performance** - Optimized chunking and caching for fast searches

This hybrid approach gives you the best of both worlds: finding conceptually related papers while still being able to search for specific authors, years, and technical terms.

