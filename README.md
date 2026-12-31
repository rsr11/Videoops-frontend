# VideoOps

[![CI](https://github.com/rsr11/Videoops-frontend/actions/workflows/videoops-web-ci.yml/badge.svg?branch=main)](https://github.com/rsr11/Videoops-frontend/actions/workflows/videoops-web-ci.yml)

**One video. Every format.** VideoOps is a web app that turns an MP4 into vertical 9:16, square 1:1 or landscape 16:9, and shows you what stays in frame before you export.

This repository is the Angular frontend. The Java and Spring Boot API and the FFmpeg worker are in [Videoops-backend](https://github.com/rsr11/Videoops-backend).

![VideoOps landing page showing one video cropped to landscape, square and vertical](docs/screenshots/landing.webp)

> **Status:** in active development. It runs locally from end to end and is not deployed yet.
>
> **License:** you're welcome to read and review this code, but it is not open source. See [License](#license).

## What it does

- **Crop preview:** try each format on your own video. The preview stays in the browser and uploads nothing.
- **Choose the crop:** drag a box over your own video to pick which part of the frame each format keeps.
- **Convert in bulk:** add several MP4s, choose one or more formats and follow each job until it's ready to download.
- **Dashboard:** usage meters, recent jobs, and a full history with filters and pages kept in the URL.
- **Clear problems:** a failed job says why, and limits are explained before an upload starts.
- **Account:** Google sign-in, plan limits, and sign-out on one device or all of them.
- **Light and dark themes** on every page, with layouts tested down to 320 px wide.

|                     Light                     |                        Dark                         |
| :-------------------------------------------: | :-------------------------------------------------: |
| ![Dashboard](docs/screenshots/dashboard.webp) | ![Dark theme](docs/screenshots/dashboard-dark.webp) |

<p align="center">
  <img src="docs/screenshots/phone.webp" alt="VideoOps on a phone: the landing page in dark and the job list in light" width="560" />
</p>

<p align="center"><sub>Screenshots use demo data.</sub></p>

## How it works

```mermaid
flowchart LR
  web["Angular app"]
  api["Spring Boot API"]
  s3[("Amazon S3")]
  db[("PostgreSQL")]
  sqs[["Amazon SQS"]]
  worker["FFmpeg worker"]

  web -->|"sign in, request upload, start job"| api
  web -->|"upload and download directly"| s3
  api -->|"job and outbox event"| db
  api -->|"dispatch"| sqs
  sqs --> worker
  worker -->|"read original, save result"| s3
  worker -->|"update job"| db
```

Video files never pass through the API. It gives the browser short-lived signed links, and the browser talks to S3 directly.

## Engineering highlights

- **Careful sessions.** The access token lives only in memory, and the refresh token is an HttpOnly cookie that scripts can't read. Web Locks stop two tabs refreshing at once, and BroadcastChannel signs every tab out together.
- **Direct uploads with progress and cancel.** Files go straight to S3 with the exact signed headers.
- **Limits checked twice.** The browser checks quota, size and video length first, to save a wasted upload. The server always has the final say.
- **Checked responses.** API data is validated at runtime before the app uses it.
- **Polite polling.** The dashboard refreshes only while a job is running, and pauses in a hidden tab.
- **No theme flash.** Colors use CSS `light-dark()`, and a saved theme is applied before the first paint.
- **Small and modern.** Standalone components and signals, no UI library, and a first load of about 96 kB compressed (fonts and media not included).
- **Tested on every pull request.** Formatting, unit tests, a production build and more than 50 browser tests run in GitHub Actions.

## Tech stack

| Area     | Tools                                                                                                             |
| -------- | ----------------------------------------------------------------------------------------------------------------- |
| Frontend | Angular 22, TypeScript, RxJS, plain CSS                                                                           |
| Backend  | Java 21, Spring Boot 4.2, PostgreSQL, Flyway, FFmpeg ([separate repo](https://github.com/rsr11/Videoops-backend)) |
| Cloud    | Amazon S3, Amazon SQS                                                                                             |
| Testing  | Node test runner, Playwright                                                                                      |
| CI       | GitHub Actions                                                                                                    |

## Run it locally

You need Node 24.15 or newer in the 24.x line.

```sh
npm ci
npm start
```

Open **http://localhost:4200**. The landing page and crop preview work on their own.

Signing in and converting also need the [backend](https://github.com/rsr11/Videoops-backend) running on port 8080, and a Google OAuth web client with `http://localhost` and `http://localhost:4200` as authorized JavaScript origins. The frontend needs no keys or `.env` file.

<details>
<summary>Troubleshooting</summary>

| Problem                        | What to check                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------- |
| No Google button               | The API is running, the address is `localhost:4200`, and the browser allows `accounts.google.com` |
| Google reports an origin error | Both JavaScript origins match exactly. Changes can take a while to apply                          |
| Sign-in is rejected            | Try again: each sign-in request expires after five minutes                                        |
| The dashboard doesn't load     | The API is healthy. Restart `npm start` after changing `auth.proxy.cjs`                           |

</details>

## Commands

| Command            | What it does                                          |
| ------------------ | ----------------------------------------------------- |
| `npm start`        | Development server with a strict local API proxy      |
| `npm run format`   | Format the code                                       |
| `npm test`         | Unit tests                                            |
| `npm run test:e2e` | Browser tests with a simulated API and Google sign-in |
| `npm run build`    | Production build                                      |
| `npm run preview`  | One offline HTML file of the landing page             |

Before the first browser test, run `npx playwright install chromium`.

## Project structure

```text
src/app/
  auth/        Google sign-in, session handling, route guard
  workspace/   API client, data checks, limits, auto-refresh
  dashboard/   Overview, job history, account
  info/        Privacy, terms, contact
e2e/           Browser tests
tests/         Unit tests
auth.proxy.cjs Development proxy that allows only known API routes
```

## Security

There are no keys or passwords in this repository. If you find a security problem, please email [rajeshwar.singh45411@gmail.com](mailto:rajeshwar.singh45411@gmail.com) instead of opening a public issue.

## License

Copyright © 2026 Rajeshwar Singh. All rights reserved.

You may read this code and run it on your own computer to evaluate my work. You may not reuse it, host it, sell it or present it as your own without written permission. The full terms are in [LICENSE](LICENSE).

## Author

**Rajeshwar Singh**, software engineer in India.

[GitHub](https://github.com/rsr11) · [Email](mailto:rajeshwar.singh45411@gmail.com)
