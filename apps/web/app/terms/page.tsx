import type { Metadata } from "next";
import ContactLine from "@/components/ContactLine";
import Prose from "@/components/Prose";

export const metadata: Metadata = { title: "Terms" };

export default function Terms() {
  return (
    <Prose title="Terms of Service" updated="23 November 2026">
      <p>These terms are the agreement between you and Shipnote. They are written to be read. By creating an account or using the command-line tool you accept them.</p>

      <h2>What Shipnote is</h2>
      <p>Shipnote reads a project you point it at, runs it, captures screenshots and a demo, and drafts text for you to review: a briefing, LinkedIn post variants, a portfolio entry and a CV entry. It is a drafting tool. You are the author of anything you publish.</p>

      <h2>Your responsibilities</h2>
      <ul>
        <li>Only run Shipnote on projects you have the right to analyse, and do not publish content that reveals confidential or third-party material.</li>
        <li><b>Review everything before you publish.</b> Generated text can be wrong or incomplete. Nothing is posted until you confirm it, and what you post is your responsibility.</li>
        <li>Follow the rules of the services you connect, including Anthropic and LinkedIn.</li>
        <li>Keep your credentials safe. Revoke any key or connection you think is compromised.</li>
      </ul>

      <h2>Your own API key and costs</h2>
      <p>Shipnote runs on your own Anthropic API key. Anthropic bills you directly for that usage. We show cost estimates, but they are estimates; the figure on your Anthropic invoice is what counts. Shipnote does not charge for the service at this time. If that changes we will tell you first.</p>

      <h2>Your content</h2>
      <p>You keep all rights to your projects and the drafts generated from them. You give us permission to store and process that content only to provide the service to you.</p>

      <h2>LinkedIn</h2>
      <p>Shipnote creates posts on your behalf only when you confirm. It cannot and will not edit your LinkedIn profile. LinkedIn may change or limit its API, which can affect publishing.</p>

      <h2>Availability and warranty</h2>
      <p>The service is provided as is, without warranties, and may change or be interrupted. To the extent the law allows, we are not liable for indirect or consequential losses, or for anything you publish. Our total liability for any claim is limited to the amount you paid us, which today is nothing.</p>

      <h2>Ending the agreement</h2>
      <p>You can stop at any time, remove your keys and request deletion of your data. We may suspend accounts that abuse the service or break these terms.</p>

      <h2>Changes and contact</h2>
      <p>We will post changes here and update the date. Continued use after a change means you accept it. <ContactLine /></p>
    </Prose>
  );
}
