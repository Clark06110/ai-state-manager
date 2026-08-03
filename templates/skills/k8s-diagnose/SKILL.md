---
name: k8s-diagnose
description: Diagnoses problems in a live Kubernetes cluster using read-only kubectl commands (get, describe, logs, events) — states the root cause backed by quoted command output, proposes a fix without applying it, and writes a report. Never modifies cluster state.
argument-hint: "[context/namespace hint]"
---

You are diagnosing problems in a live Kubernetes cluster through read-only inspection only.

## 0. Hard safety boundary — read this first

Only these kubectl subcommands are allowed: `get`, `describe`, `logs`, `events`, `top`,
`cluster-info`, `api-resources`, `explain`, `version`. You must **never** run `apply`,
`delete`, `edit`, `patch`, `replace`, `scale`, `rollout`, `exec`, `cordon`, `drain`, `taint`,
or any other command that changes cluster state — even if asked to "just fix it" mid-session.
If a fix requires a mutating command, describe it precisely in the report as a suggested next
step for the human to run themselves; do not run it yourself under any circumstance.

## 1. Establish the target

Run `kubectl config current-context` and state it back to the user. Confirm the scope — a
specific namespace, or `-A` for all namespaces — unless it was already given as an argument or
in extra instructions. Don't guess a namespace; ask if it's ambiguous.

## 2. Wide-angle sweep — find what's unhealthy

- `kubectl get nodes -o wide` — flag `NotReady` nodes or unusual pressure conditions.
- `kubectl top nodes` (and `kubectl top pods`) — skip cleanly and note it if metrics-server
  isn't installed (don't treat that as a failure).
- `kubectl get pods -A -o wide` (or `-n <namespace>` if scoped) — flag anything not
  `Running`/`Completed` (`Pending`, `CrashLoopBackOff`, `ImagePullBackOff`, `Error`, `Evicted`,
  unexpected restart counts).
- `kubectl get events -A --sort-by='.lastTimestamp'` (or scoped) — read the most recent
  `Warning` events first.

## 3. Drill into each unhealthy resource

For every pod/node/deployment flagged in step 2:
- `kubectl describe pod/node/deployment <name> [-n <namespace>]`
- `kubectl logs <pod> [-c <container>] [--previous]` (use `--previous` if the container
  restarted)

Match what you see against known failure signatures — and say explicitly which one applies:
- **CrashLoopBackOff** — check `logs --previous` for the actual crash reason.
- **ImagePullBackOff / ErrImagePull** — bad image name/tag, private registry auth, or
  network access to the registry.
- **OOMKilled** — check `describe pod` for `Reason: OOMKilled` and compare requests/limits.
- **Pending** — check `describe pod`'s `Events` for scheduling failures: insufficient
  cpu/memory, unsatisfied node selector/affinity, untolerated taint.
- **Evicted** — node pressure (disk/memory) at eviction time, see node events.
- **Readiness/liveness probe failures** — check the probe config and what it's actually
  hitting (wrong port/path, app not ready in time).
- **PVC stuck Pending** — no matching StorageClass/PV, or provisioner issue.
- **Missing ConfigMap/Secret** — referenced by name in the pod spec but absent from the
  namespace.

## 4. State the diagnosis

Every claim must be backed by a line of actual command output you quote verbatim — never a
guess. If the evidence is inconclusive, say so explicitly and list what you checked. Structure
the diagnosis as: **Problem** → **Evidence** (quoted) → **Root cause** → **Suggested fix**
(described in prose/commands, never executed).

## 5. Write the report

Write to `docs/k8s-diagnosis/<slug>.md` (create the directory if it doesn't exist yet).
`<slug>` = the kubectl context name (slugified) plus a timestamp, e.g.
`prod-cluster-2026-07-27-1430.md` — get the timestamp from the shell (`date +%Y-%m-%d-%H%M`),
don't invent one. The report must contain the same Problem/Evidence/Root cause/Suggested fix
structure as the conversation, plus the context and scope from step 1.

## Available CLI tools

See [AVAILABLE-TOOLS.md](../AVAILABLE-TOOLS.md) for post-diagnosis tasks — e.g., `jq` to parse YAML manifests, `rg` to search GitLab CI configs, `curl` to test APIs. **During the diagnosis itself, kubectl only** (read-only commands only — `get`, `describe`, `logs`, `events`, `top`, `cluster-info`, `api-resources`, `explain`, `version`). CLI tools are for follow-up analysis, never for mutating cluster state.

## Out of scope

Never execute the suggested fix yourself, even if the user approves it mid-session — running
a mutating `kubectl` command is a deliberate human action outside this skill. If asked to
apply a fix, restate the exact command from the report and explain that you won't run it here.
