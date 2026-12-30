# Focused security verification

Scope is a synthetic same-origin demo. The public sign-ins allow any visitor to change or reset that account. Never enter sensitive data. Local drafts live in per-tab session storage and can be read by same-origin scripts. A person returning to the same tab and demo account may see them. On shared computers, sign out explicitly. This clears both demo accounts’ drafts and Undo in the current tab and active connected tabs. Close any disconnected tabs and follow any storage cleanup warning. A failed cleanup blocks access in that document until cleanup succeeds. Never rely on expiry for cleanup. See [session boundaries](api.md).

| ASVS 5.0 area | Expected result and local evidence |
| --- | --- |
| [V8 authorization](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x17-V8-Authorization.md) 8.2.1 and 8.2.2 | Server derives ownership from session. HTTP tests reject cross-account and stale scope requests, verify no mutation, and reject a switched cookie with the previous tab's token. |
| [V7 sessions](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x16-V7-Session-Management.md) 7.3.1 and 7.3.2 | Session tests check 30-minute inactivity, eight-hour maximum and deliberate activity. HTTP tests verify passive polls, session rotation and logout. Browser tests clear the cookie to simulate losing authentication and verify scoped draft recovery. |
| Request integrity | HTTP tests reject a foreign Origin, invalid CSRF, invalid fields, unsupported client versions and stale reset acknowledgements. Requests use parameterized SQL and JSON. Check the redacted response status and resulting revision when investigating a failure. |

Run the tests in the [README](../README.md) against disposable local databases. Local HTTP uses a non-Secure cookie on loopback. Verify HTTPS, Secure, HttpOnly and SameSite flags, headers, canonical Origin rejection, proxy identity and rate limiting at the hosted entry point before release. Keep secrets, keys, credentials and customer data out of test output. The checklist covers selected risks only.
