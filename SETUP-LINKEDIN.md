# LinkedIn setup
1. Create (or edit) an app at https://www.linkedin.com/developers/apps. It must be associated with a LinkedIn Page. Name it **Shipnote**, use `docs`'s seal mark (`apps/web/public/seal-mark.png`, 512px) as the logo, and set the **Privacy policy URL** to `https://<origin>/privacy`.
2. Products tab: request **Share on LinkedIn** (grants `w_member_social`) and **Sign In with LinkedIn using OpenID Connect** (grants `openid profile`).
3. Auth tab, Authorized redirect URLs: `https://<origin>/api/linkedin/callback` (and `http://localhost:3000/api/linkedin/callback` for development).
4. Put the Client ID/Secret in the deployment's environment as `LINKEDIN_CLIENT_ID` / `LINKEDIN_CLIENT_SECRET`.
5. Settings, Connect LinkedIn. Tokens last about 60 days; users reconnect when expired. Tokens are stored encrypted.

API notes (checked against Microsoft Learn docs on 2026-11-07): posts use `POST https://api.linkedin.com/rest/posts` with headers `Linkedin-Version: YYYYMM` and `X-Restli-Protocol-Version: 2.0.0`. The default version is `202610` (override with `LINKEDIN_API_VERSION`; LinkedIn sunsets old versions). Images go through `/rest/images?action=initializeUpload`; video through `/rest/videos?action=initializeUpload` and `finalizeUpload` with 4MB parts and ETags. A post carries one media type, so a selected video wins over images. The multi-image post body (`content.multiImage.images`) follows the MultiImage API page but is untested against a live account.
