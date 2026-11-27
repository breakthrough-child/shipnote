# Portfolio entry: Relay (DRAFT, keep Published unticked)

**Why this is a paste sheet.** The portfolio README says all content lives in the database and is edited at `/admin`. The only seed data is the `[DEMO]` rows in `0001_init.sql`. No code, schema or database row was changed.

**Where to paste:** `/admin` → Projects → New. The fields below follow the form's order (`lib/resources.ts`).

---

**Title**
```
Relay
```

**Slug**
```
relay
```

**Short description**
```
An AI release crew on GitLab Duo Agent Platform: one issue became a tested, reviewed merge request in under 6 minutes, and a person still decides the merge.
```

**Full description** (plain text: the page keeps line breaks but does not render Markdown)
```
Hackathon project, built for GitLab's "Life After Code" hackathon. Path A, Supervised autonomy. Not deployed: there is no live app.

PROBLEM
AI made writing code fast, not shipping it. On student teams and early-stage startups, nobody owns review, security, deployment or monitoring. Relay is for teams with no release engineer, SRE or security team.

SYSTEM
Relay has 4 agents in 2 GitLab Duo flows.

Relay Crew runs when an issue is created or the crew is mentioned. Triage labels and sizes the issue and writes acceptance criteria and a plan. Builder writes the code, tests and changelog and opens the merge request. Shepherd watches the pipeline and posts a Release Brief with a verdict and evidence. Flows can't trigger other flows, so these hand-offs live inside one flow.

Relay Captain runs when a pipeline passes or fails, and reports on the issue.

The agents sit on ordinary GitLab CI/CD: lint, tests with an 80% coverage floor, SAST, secret, dependency and container scanning, a CycloneDX SBOM, and a policy-as-code gate. The human approval is the merge. Agents never merge.

The demo app is GradePoint, a zero-dependency GPA calculator for Nigerian universities.

EVIDENCE
From one recorded run, adding a 4.0 grading scale to GradePoint:
- Issue to Release Brief: 5 min 43 s. The merge request opened after 2 min 19 s.
- The agent's change: 6 files, 8 new tests (22 in total), 97.32% line coverage, no human edits.
- Merge request pipeline: passed first time, 9 jobs in 152 s. GitLab Duo Code Review approved it.
- After my merge: 11 of 11 jobs passed in 235 s, and release v1.0.11 was published. Captain reported on the issue about 6 minutes after the merge.
- Security: the gate blocked my first pipeline on 2 High SAST findings (SSRF in CI scripts). An allowlist did not clear the scan. Routing every script HTTP call through one checked helper did. Result: 0 Critical, 0 High, 1 Medium still open, and no waiver.

RESULT
The full loop works on GitLab for one small feature: issue, plan, code, review, green pipeline, human merge, release.

WHAT I LEARNED
- Read what agents claim. Captain's heading said "shipped to production" when nothing was deployed, although its report body said so correctly. The Release Brief also listed a blue/green rollout that this setup does not run. Neither is fixed yet.
- A passing scan is not proof of safety. Know which change made it pass, and why.
- Unrun code is not a feature, so I describe it as implemented, not proven.

LIMITS
- Not deployed. The Cloud Run previews, blue/green rollout, 60-second SLO watch, auto-rollback and hourly monitor are written but have never run.
- The evidence is one end-to-end run on a demo app, with no outside users.
- The agents' self-repair and incident paths exist but were not exercised, because the merge request passed first time.

LINKS
Code (MIT): https://gitlab.com/amara-technologies-group/playlab
The issue: https://gitlab.com/amara-technologies-group/playlab/-/issues/2
The merge request and Release Brief: https://gitlab.com/amara-technologies-group/playlab/-/merge_requests/1
The release: https://gitlab.com/amara-technologies-group/playlab/-/releases/v1.0.11
Demo video: <YOUTUBE_LINK>
```

**Project image:** upload `docs/promo/media/release-brief.png`.

**Technologies (comma separated)**
```
GitLab Duo Agent Platform, GitLab CI/CD, GitLab SAST, Secret Detection, Dependency Scanning, Container Scanning, CycloneDX, Docker, Node.js, JavaScript, Google Cloud Run (not enabled)
```

**Category**
```
AI agents
```

**Status:** `active`. Do not use `launched`: nothing is deployed.

**Start date:** `2026-10-26`

**End date:** `2026-10-27`

**Live URL:** leave empty. There is no live app.

**GitHub URL**
```
https://gitlab.com/amara-technologies-group/playlab
```
The form accepts a GitLab URL, but the public button will read "GitHub". I did not change that label, because it would mean editing an unrelated page.

**App Store URL:** leave empty.

**Google Play URL:** leave empty.

**Featured:** unticked.

**Published:** **unticked (this keeps it a draft).**

**Sort order:** `0`

**SEO title**
```
Relay: an AI release crew on GitLab Duo Agent Platform
```

**SEO description**
```
Hackathon project: 4 agents on GitLab Duo Agent Platform take one issue to a tested, reviewed merge request and a release. A person decides the merge. Not deployed.
```

---

## Gallery (after saving, open the project → gallery)

The media bucket is Supabase Storage, so these upload through the admin form. There is no local media folder to copy them into. Each file is under the 5 MB image limit.

| Order | File in `docs/promo/media/` | Alt text |
|---|---|---|
| 1 | `triage-plan.png` | Triage agent's labels, acceptance criteria and plan on the issue |
| 2 | `agent-diff.png` | The code change written by the agent in the merge request |
| 3 | `governance-table.png` | Governance result in the Release Brief, all checks passed |
| 4 | `main-pipeline-graph.png` | Main pipeline after the merge, first three stages shown |
| 5 | `captain-report.png` | Relay Captain's report on the issue after the merge |

## Video link

The Projects form has no video field, so the link goes in the description above. Replace `<YOUTUBE_LINK>`, which is not in the repo. If you also want it on `/videos`, add it at `/admin` → Videos and untick Published, because that form defaults to published.
