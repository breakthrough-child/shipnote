import type { Metadata } from "next";
import ContactLine from "@/components/ContactLine";
import Prose from "@/components/Prose";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function Privacy() {
  return (
    <Prose title="Privacy Policy" updated="23 November 2026">
      <p>Shipnote helps you turn finished software projects into a briefing, LinkedIn post, portfolio entry and CV line. This page says plainly what we collect, where it goes, and what we do not do. If anything here is unclear, ask us before you use the service.</p>

      <h2>What we store</h2>
      <ul>
        <li><b>Your account:</b> your email address (and GitHub identity if you sign in with GitHub), handled by our authentication provider, Supabase.</li>
        <li><b>Your projects:</b> the analysis summary, generated text, screenshots and demo video that the Shipnote command-line tool uploads when you run it. Your source code is not uploaded to Shipnote. Instead, the command-line tool sends selected excerpts (README, package files, routes, main components, database schema, recent git history) to Anthropic, using your own key, so it can write your drafts, and uploads only the results.</li>
        <li><b>Your CV</b>, if you upload one, and your <b>voice profile</b> (the past posts you paste and the style guide derived from them).</li>
        <li><b>Credentials you give us:</b> your Anthropic API key, a Supabase key for your own portfolio project if you use that option, and your LinkedIn access token if you connect LinkedIn. These are encrypted at rest. Your Anthropic key is never sent back to your browser after you save it; only its last four characters are shown.</li>
      </ul>

      <h2>Who processes your data</h2>
      <ul>
        <li><b>Supabase</b> hosts our database, file storage and sign-in.</li>
        <li><b>Vercel</b> hosts the website.</li>
        <li><b>Anthropic</b> receives text and downscaled screenshots when you generate or regenerate content. This happens with <b>your own API key</b> and is governed by your agreement with Anthropic. The command-line tool never sends <code>.env</code> files or detected secrets to Anthropic.</li>
        <li><b>LinkedIn</b> receives a post only when you press the confirm button to publish it.</li>
      </ul>

      <h2>What we do not do</h2>
      <ul>
        <li>We do not sell your data or use it for advertising.</li>
        <li>We do not post to LinkedIn, or change your LinkedIn profile, without your explicit confirmation of each post. Shipnote can only create posts.</li>
        <li>We do not use a shared Anthropic key for your requests, and we do not read your content for any purpose other than running the features you invoke.</li>
      </ul>

      <h2>Separation between users</h2>
      <p>Every table is protected by row-level security so a signed-in user can only read their own rows, and storage is private with per-user folders and short-lived signed links. Credentials are stored in a table that browsers cannot read at all.</p>

      <h2>Cookies</h2>
      <p>We use only the cookies needed to keep you signed in and a local-storage setting that remembers your light or dark theme. There are no advertising or analytics trackers.</p>

      <h2>Retention and deletion</h2>
      <p>Your data is kept until you delete it. You can remove your Anthropic key and disconnect LinkedIn in Settings at any time. To delete your account and all associated data, email us at the address below and we will do it within 30 days.</p>

      <h2>Your rights</h2>
      <p>You can ask for a copy of your data, a correction, or deletion. Where privacy law gives you additional rights (for example under GDPR), you have them.</p>

      <h2>Changes and contact</h2>
      <p>If this policy changes in a material way we will say so on this page and update the date. <ContactLine /></p>
    </Prose>
  );
}
