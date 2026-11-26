/** An error with an HTTP status and a stable `code` the UI can act on (e.g. NO_API_KEY, LINKEDIN_RECONNECT). */
export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}
