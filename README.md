# ai-state-manager (`ai-sm`)

Dev workflows as **XState v5 state machines** that hand cognitive work to **Claude Code skills**, built around a GitLab Community Edition flow: vision → PRD/issues → TDD implementation, with real branches and Merge Requests.

```bash
npm install --save-dev git+https://github.com/Clark06110/ai-state-manager.git
npx ai-sm init   # scaffolds .claude/skills/{grill,to-prd-issues,tdd} into your repo
npx ai-sm run    # interactive orchestrator
```

## Why two layers?

Conversations (asking questions, writing a PRD, doing TDD) are **not** deterministic — you want a real, free-flowing exchange with Claude. Branching, merging, opening MRs, and checking "did the test actually pass" **are** deterministic — you want that to be reliable and resumable, not something an LLM narrates.

So the tool splits the work in two:

- **Skills** (`.claude/skills/*/SKILL.md`) hold all the conversational, cognitive work. They run as a normal **interactive Claude Code session** — the terminal is handed to `claude` and you talk to it directly, exactly like using Claude Code yourself.
- **XState machines** (`src/workflows/*.machine.ts`) hold the mechanical work: launching a skill, then — once the session ends — checking what it actually produced on disk, running the real test suite, creating branches, opening Merge Requests, and persisting progress so a run can be resumed if interrupted.

```mermaid
sequenceDiagram
    participant X as XState machine
    participant H as You
    participant C as claude (interactive)
    participant D as Disk / Git / GitLab

    X->>C: spawn `claude "/grill demo"` (stdio inherited)
    C->>H: asks questions, proposes ADRs
    H->>C: answers, approves
    C->>D: writes Context.md, docs/adr/*.md
    C-->>X: session exits
    X->>D: checks Context.md exists
    alt artifact present
        X->>X: done
    else missing (Ctrl+C, crash)
        X->>H: "retry or abort?"
    end
```

XState never sees what was said in the conversation — only the files left behind, and (for `/tdd`) the actual exit code of the test suite. It doesn't trust the agent's word for it.

## The three skills

| Skill | Machine | Reads | Produces |
|---|---|---|---|
| **`/grill`** | `grill.machine.ts` | `Context.md`, `docs/adr/*.md` (if resuming) | `Context.md` (personas, scope, stack, constraints, NFRs, test strategy, success criteria) + one `docs/adr/NNNN-*.md` per architecture decision (MADR format) |
| **`/to-prd-issues`** | `toPrdIssues.machine.ts` | `Context.md` + all ADRs | `<project>.prd.md` + one `issues/<ID>-*.md` per issue (id/title/status frontmatter, acceptance criteria, files to touch, tests to write) |
| **`/tdd`** | `develop.machine.ts` (one invocation per issue) | one issue file | code + tests, via a strict **RED → GREEN → REFACTOR** cycle |

```mermaid
flowchart LR
    subgraph "grill"
        A["/grill"] --> A1["Context.md"] & A2["docs/adr/*.md"]
    end
    subgraph "to-prd-issues"
        B["/to-prd-issues"] --> B1["*.prd.md"] & B2["issues/*.md"] & B3["prdBranch<br/>(feature/&lt;slug&gt;)"]
    end
    subgraph "develop (per issue)"
        C["/tdd"] --> C1["code + tests"]
    end
    A1 & A2 -.-> B
    B1 & B2 & B3 -.-> C
```

Skills are just `.claude/skills/<name>/SKILL.md` files — plain Claude Code skills, nothing `ai-sm`-specific about the format. You can invoke them directly in any interactive Claude Code session too (`/grill my-project`), with or without `ai-sm` around them; `ai-sm` is what turns them into a repeatable, resumable, git/GitLab-aware pipeline.

## The pipeline

```mermaid
flowchart LR
    G[grill] -->|Context.md + ADRs| P[to-prd-issues]
    P -->|"PRD + issues/*.md<br/>+ pushed prdBranch"| D[develop]
    D -->|every issue merged| M{{"final MR<br/>prdBranch → baseBranch"}}
```

Each stage is a standalone `ai-sm` workflow (`ai-sm start grill|to-prd-issues|develop`) and can also be chained interactively via `ai-sm run`, which offers to carry the relevant context (branch name, working dir, GitLab settings) into the next stage automatically.

## Branch model (GitLab CE)

`develop` never merges an issue straight into `main`. Every issue branches off the **PRD branch**, and only the PRD branch (once every issue is in) merges into `main`/`baseBranch`:

```mermaid
graph TD
    main --> prdBranch["feature/&lt;project&gt;<br/>(the PRD branch)"]
    prdBranch --> issue1["issue/CODE-001-*"]
    prdBranch --> issue2["issue/CODE-002-*"]
    issue1 -.->|"MR, or merge --no-ff"| prdBranch
    issue2 -.->|"MR, or merge --no-ff"| prdBranch
    prdBranch -.->|final MR| main
```

If `remoteUrl`/a GitLab token are configured, every merge above is a real **Merge Request**, opened via `glab mr create` and auto-merged via `glab mr merge --auto-merge` (which waits on CI if a pipeline is running). Without GitLab configured, `ai-sm` falls back to a plain local `git merge --no-ff` + push — same branch topology, no MR.

## Inside `develop`: the TDD loop

This is the most involved machine — one issue at a time, with a real red/green check (the test suite is actually re-run, independently of what the `/tdd` session claims):

```mermaid
stateDiagram-v2
    [*] --> ensuringSkills
    ensuringSkills --> checkingGitlabConfig
    checkingGitlabConfig --> checkingGitlab: remoteUrl set
    checkingGitlabConfig --> loadingIssues: no remote
    checkingGitlab --> loadingIssues
    loadingIssues --> checkingNextIssue

    checkingNextIssue --> creatingBranch: issues remain
    checkingNextIssue --> mergingPrdIntoBase: none left, GitLab configured
    checkingNextIssue --> [*]: none left, no GitLab

    creatingBranch --> runningTdd: branch off prdBranch
    runningTdd --> gettingDiff: "/tdd <issue file>" session ends
    gettingDiff --> verifyingGreen: real `npm test`/`pytest`/`go test`
    verifyingGreen --> runningTdd: red, attempts < 3
    verifyingGreen --> awaitingDiffReview: green, or 3 attempts reached

    awaitingDiffReview --> runningTdd: changes requested
    awaitingDiffReview --> updatingIssueStatus: approved
    updatingIssueStatus --> committingIssue: status → done
    committingIssue --> mergingIssueViaMr: GitLab configured
    committingIssue --> mergingIssueDirect: no GitLab
    mergingIssueViaMr --> checkingNextIssue
    mergingIssueDirect --> checkingNextIssue

    mergingPrdIntoBase --> [*]
```

## Commands

| Command | Does |
|---|---|
| `ai-sm init [dir]` | Scaffolds `/grill`, `/to-prd-issues`, `/tdd` into `<dir>/.claude/skills/` (idempotent — never overwrites a customized skill; `--force` to overwrite) |
| `ai-sm run` | Interactive orchestrator — pick a workflow, fill in inputs, chain into the next stage, repeat |
| `ai-sm start <workflow> --input '<json>'` | Run one workflow non-interactively (`grill`, `to-prd-issues`, `develop`, or `code-review`) |
| `ai-sm status [runId]` | Show a run's status (most recent if omitted) |
| `ai-sm resume <runId>` | Resume a paused/interrupted run from its last persisted state |
| `ai-sm list [--status <filter>]` | List all runs |
| `ai-sm workflows` | List available workflows |

Every state transition is persisted (`~/.ai-state-manager/runs/<runId>/snapshot.json`), so `ai-sm resume` picks a machine back up exactly where it left off — including mid-way through the `develop` loop, issue by issue.

## Running it

**As a devDependency (recommended, no Docker):** requires `claude`, `git`, and `glab`/`gh` installed and configured on your machine. Run `ai-sm` from inside the target repo — `workingDir` defaults to `process.cwd()`, so it edits that repo directly. Drop a `.env` with `GITLAB_TOKEN=...` at the repo root and it's picked up automatically at startup (`process.loadEnvFile()`, no dependency needed).

**Via Docker** (reproducible environment, useful for CI or machines without the CLIs above):

```bash
docker compose run --rm -it login   # one-time OAuth
docker compose run --rm -it ai-sm init
docker compose run --rm -it ai-sm run
```

See `CLAUDE.md` for the full command reference and internal architecture notes.

## License

Apache-2.0 — see [LICENSE](./LICENSE).
