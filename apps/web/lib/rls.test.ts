import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Static audit of the SQL migrations: proves, without a database, that every table is locked down.
 * The live two-user check is in test/rls.live.test.ts.
 */
const dir = path.join(__dirname, "../../../supabase/migrations");
const sql = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");

const tables = [...sql.matchAll(/create table (?:if not exists )?public\.(\w+)/g)].map((m) => m[1]!);
const SECRET_TABLES = ["linkedin_connections", "user_secrets"];
const policiesFor = (t: string) => [...sql.matchAll(new RegExp(`create policy "[^"]+" on public\\.${t}\\b([\\s\\S]*?);`, "g"))].map((m) => m[0]);

describe("row level security", () => {
  it("finds every table", () => {
    expect(tables).toEqual(expect.arrayContaining(["projects", "master_cv", "voice_profiles", "portfolio_targets", "linkedin_connections", "user_secrets"]));
  });
  it.each(tables)("%s has RLS enabled", (t) => {
    expect(sql).toMatch(new RegExp(`alter table public\\.${t} enable row level security`));
  });
  it.each(tables.filter((t) => !SECRET_TABLES.includes(t)))("%s: every policy is scoped to auth.uid() for both reads and writes", (t) => {
    const ps = policiesFor(t);
    expect(ps.length).toBeGreaterThan(0);
    for (const p of ps) {
      expect(p).toMatch(/using \(user_id = auth\.uid\(\)\)/);
      expect(p).toMatch(/with check \(user_id = auth\.uid\(\)\)/);
    }
  });
  it.each(SECRET_TABLES)("%s (credentials) has NO policies and no client grants", (t) => {
    expect(policiesFor(t)).toEqual([]);
    expect(sql).toMatch(new RegExp(`revoke all on public\\.${t} from anon, authenticated`));
    expect(sql).not.toMatch(new RegExp(`grant [^;]*on public\\.${t}[^;]*to [^;]*(anon|authenticated)`));
  });
  it("never grants table access to anon", () => {
    for (const m of sql.matchAll(/grant ([^;]*) on ([^;]*) to ([^;]*);/g)) {
      if (/schema/.test(m[2]!)) continue;
      expect(m[3], m[0]).not.toMatch(/\banon\b/);
    }
  });
  it("storage buckets are private and every storage policy is limited to the user's own folder", () => {
    for (const m of sql.matchAll(/insert into storage\.buckets[^;]*values \(([^)]*)\)/g)) expect(m[1]).toMatch(/\bfalse\b/);
    const storagePolicies = [...sql.matchAll(/create policy "[^"]+" on storage\.objects[\s\S]*?;/g)].map((m) => m[0]);
    expect(storagePolicies.length).toBeGreaterThanOrEqual(4);
    for (const p of storagePolicies) expect(p).toMatch(/\(storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/);
  });
  it("user rows are deleted with the user", () => {
    for (const t of tables) expect(sql).toMatch(new RegExp(`create table (?:if not exists )?public\\.${t}[\\s\\S]*?references auth\\.users\\(id\\) on delete cascade`));
  });
  describe("post variants and scheduling (0004)", () => {
    const m4 = fs.readFileSync(path.join(dir, "0004_post_variants.sql"), "utf8");
    it("linkedin_posts is readable by its owner only, and browsers cannot write it", () => {
      expect(m4).toMatch(/create policy "own linkedin posts" on public\.linkedin_posts for all using \(user_id = auth\.uid\(\)\) with check \(user_id = auth\.uid\(\)\)/);
      expect(m4).toMatch(/revoke all on public\.linkedin_posts from anon, authenticated/);
      expect(m4).toMatch(/grant select on public\.linkedin_posts to authenticated/);
      // no insert/update/delete/all grant to a browser role: only the server (service role) can set status, schedule and confirmation
      expect(m4).not.toMatch(/grant [^;]*\b(insert|update|delete|all)\b[^;]* on public\.linkedin_posts to [^;]*authenticated/);
    });
    it("a post cannot be 'scheduled' without a time and a confirmation", () => {
      expect(m4).toMatch(/status <> 'scheduled' or \(scheduled_at is not null and confirmed_at is not null\)/);
    });
    it("one row per project and variant, deleted with the project", () => {
      expect(m4).toMatch(/unique \(project_id, style\)/);
      expect(m4).toMatch(/project_id uuid not null references public\.projects\(id\) on delete cascade/);
    });
    it("the claim function is callable by the server only", () => {
      expect(m4).toMatch(/revoke all on function public\.claim_due_linkedin_posts\(integer\) from public, anon, authenticated/);
      expect(m4).toMatch(/grant execute on function public\.claim_due_linkedin_posts\(integer\) to service_role/);
      expect(m4).toMatch(/for update skip locked/); // two overlapping cron runs can never take the same post
      expect(m4).toMatch(/scheduled_at <= now\(\) and confirmed_at is not null/);
    });
    it("a run that died mid-publish is surfaced for the person, never retried automatically", () => {
      expect(m4).toMatch(/where status = 'publishing' and locked_at < now\(\) - interval/);
      expect(m4).toMatch(/set status = 'failed', error_code = 'INTERRUPTED'/);
    });
    it("can be run twice", () => {
      expect(m4).toMatch(/create table if not exists public\.linkedin_posts/);
      expect(m4).toMatch(/drop policy if exists "own linkedin posts"/);
      expect(m4).toMatch(/add column if not exists portfolio_published/);
      expect(m4).toMatch(/create or replace function/);
    });
  });
});
