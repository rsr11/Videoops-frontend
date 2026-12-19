# VideoOps web · Milestone 5.2

This Angular app adds Google sign-in, an account dialog and session recovery to the responsive landing page and local crop preview. The preview reads an MP4 from your device and never sends it to the server. Dashboard, uploads, render jobs and downloads are later milestones.

## Local setup on Windows

1. In Google Auth Platform, open **Clients** and select the web application matching the backend's GOOGLE_CLIENT_ID. Under **Authorized JavaScript origins**, add both `http://localhost` and `http://localhost:4200` and retain any existing origins. Save. The popup callback uses the JavaScript client. No frontend .env file, AWS keys, Google secret or manually copied client ID is needed.
2. Start Docker Desktop and your local VideoOps backend. In a separate PowerShell terminal, check the API.

```powershell
Set-Location D:\Projects\videoops-api
# If your session expired, run aws login --profile videoops-iam
# If the backend is stopped, run .\scripts\start-videoops.ps1
(Invoke-RestMethod http://127.0.0.1:8080/actuator/health).status
```

3. Expect UP. Keep the API and credential bridge running. Open a second terminal. For a fresh ZIP extraction use Node 24.15 or newer in the 24.x line and run this from the folder containing angular.json.

```powershell
Set-Location D:\Projects\videoops-web
npm ci
npm start
```

If you applied the 5.2 patch to your running 5.1 project, skip npm ci. Dependencies are unchanged. Stop the existing Angular server with Ctrl+C and restart it to load the proxy. With Node 24.14 installed, this one-off command runs Angular under a compatible Node release.

```powershell
npx --yes node@24 ./node_modules/@angular/cli/bin/ng.js serve --host 127.0.0.1
```

4. Open **http://localhost:4200/**. The hostname and port matter. Click **Sign in** and choose a verified personal Gmail account. This may create a user in your development database. A pre-existing password account with the same email cannot be automatically linked.
5. Check the email in **Your account**, reload, then open **Account** again. Open a second tab on the same URL. Sign out in one tab and check that both tabs show **Sign in**. Reload and check that you remain signed out.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| No Google button | Start the API and use localhost on port 4200. Verify the browser allows accounts.google.com and popups. |
| Google origin error | Match the web client and both JavaScript origins exactly. Allow time for changes to propagate. |
| Challenge fails | Check API health, Google authentication and session flags. Restart the development server after editing the proxy. |
| Login returns 401 | Retry with a fresh challenge in one tab and a verified Gmail address. The nonce expires in five minutes. |
| Login returns 409 | Use a Gmail address without an existing password account. |
| Sign-out cannot be confirmed | Reconnect to the API and choose Retry sign-out to revoke the server session. |

For debugging share only request paths and HTTP status codes. Never share authorization headers, cookies, Google credentials, response bodies, HAR files or the backend .env.

## Implementation

- auth.proxy.cjs only proxies five auth endpoints from the local dev server to 127.0.0.1:8080. It validates host, method and origin before adapting the origin to Spring's localhost:8080 requirement. Only the appropriate cookie or bearer header is passed for each route.
- src/app/auth/google-button.ts requests the backend's challenge when the sign-in panel opens. Each challenge gets a fresh same-origin Google Identity Services frame. The Google ID token and nonce go to Spring for verification.
- src/app/auth/auth-api.ts validates grants and checks the signed-in profile via GET /api/v1/auth/me.
- src/app/auth/session.ts keeps the bearer token in memory. Spring sets an HttpOnly refresh cookie. A local storage hint records active or pending sign-out state only. Web Locks serialize refresh across supported tabs. BroadcastChannel coordinates login and logout. Use a modern browser with these APIs and cookies enabled.
- The development proxy runs only under ng serve. Before public deployment, configure HTTPS, production cookie settings, trusted origins and production routing on the server. Replace the preview terms, privacy copy and contact destination.

## Verification

| Command | Purpose |
| --- | --- |
| npm test | Node tests covering crop geometry, time formatting and proxy restrictions |
| npx playwright install chromium | Install the browser once for Playwright |
| npm run test:e2e | Run desktop and mobile Playwright checks on port 4290 using simulated Google and API responses |
| npm run build | Build the Angular app in dist/videoops-web/browser |
| npm run preview | Build and create dist/VideoOps-Preview.html for offline preview only |

Use the live local check above to verify the actual Google account, Spring cookies and database. The automated suite requires no Google credentials.
