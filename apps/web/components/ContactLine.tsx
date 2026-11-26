/** Contact address for the legal pages, from SHIPNOTE_CONTACT_EMAIL (set in the deployment's environment). */
export function contactEmail(): string | null {
  const e = process.env.SHIPNOTE_CONTACT_EMAIL?.trim();
  return e && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e) ? e : null;
}

export default function ContactLine() {
  const email = contactEmail();
  return email ? <>Contact: <a href={`mailto:${email}`}>{email}</a>.</> : <>Contact: the operator of this site has not published a contact address yet.</>;
}
