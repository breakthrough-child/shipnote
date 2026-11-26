import Anthropic from "@anthropic-ai/sdk";
import { HttpError } from "./httpError";
import { LinkedInError } from "./linkedin";

/** Turn Anthropic API failures into a message that says what to do next, plus a code the UI can act on. */
export function friendlyAnthropicError(e: unknown): HttpError {
  if (e instanceof HttpError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    return new HttpError(401, "Anthropic rejected your API key. It may have been revoked or mistyped. Add a new key in Settings.", "INVALID_API_KEY");
  }
  const limit = msg.match(/regain access on ([^."]+?)(?: at [^."]+)?\./i);
  if (e instanceof Anthropic.BadRequestError && (limit || /usage limit|spend limit|specified api usage limits/i.test(msg))) {
    return new HttpError(402, `Your Anthropic account has reached the usage limit set in its console.${limit?.[1] ? ` It resets on ${limit[1]}.` : ""} Raise the limit in the Anthropic console (Settings, Limits) or wait for the reset, then try again.`, "USAGE_LIMIT_REACHED");
  }
  if (e instanceof Anthropic.BadRequestError && /credit balance|billing|purchase credits/i.test(msg)) {
    return new HttpError(402, "Your Anthropic account is out of credit. Add credit in the Anthropic console (Plans & Billing), then try again.", "OUT_OF_CREDIT");
  }
  if (e instanceof Anthropic.RateLimitError) return new HttpError(429, "Anthropic is rate-limiting your key. Wait a minute and try again.", "RATE_LIMITED");
  if (e instanceof Anthropic.APIConnectionError) return new HttpError(502, "Could not reach Anthropic. Try again in a moment.", "ANTHROPIC_UNREACHABLE");
  if (e instanceof Anthropic.APIError && (e.status ?? 0) >= 500) return new HttpError(503, "Anthropic is overloaded or having trouble right now. Try again in a few minutes.", "MODEL_OVERLOADED");
  return new HttpError(500, msg);
}

/** What the user should do about each LinkedIn failure. */
export function linkedInHttpError(e: LinkedInError): HttpError {
  if (e.status === 401) return new HttpError(401, "LinkedIn access has expired or was revoked. Reconnect LinkedIn, then publish again. Your draft is safe.", "LINKEDIN_RECONNECT");
  if (e.status === 403) return new HttpError(403, "LinkedIn refused the request. The app needs the 'Share on LinkedIn' product approved, or you need to reconnect and accept the permissions.", "LINKEDIN_PERMISSION");
  if (e.status === 429) return new HttpError(429, "LinkedIn is rate-limiting this account. Wait a few minutes and try again.", "LINKEDIN_RATE_LIMITED");
  return new HttpError(502, `LinkedIn could not complete the ${e.what}. ${e.message}`, "LINKEDIN_ERROR");
}
