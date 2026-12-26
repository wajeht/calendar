# 🛠️ Development Guide

## Prerequisites

- [Bun](https://bun.sh) in the version from [`.bun-version`](../.bun-version)
- Docker, only to build the image

Bun runs the server, bundles the client, runs the tests, and formats and lints the code. You do not
need Node.js or npm.

## Quick Start

```bash
git clone https://github.com/wajeht/calendar.git
cd calendar
bun install
cp .env.example .env   # Set APP_PORT to a port that you can use, such as 3000
bun run dev
```

The app is available at `http://localhost:3000` (port 80 without `APP_PORT`). The first start creates
the database. The page updates when you change a component, and the server restarts when you change
the server.

## 🏗️ Project Structure

```
src/
├── server.ts          # Starts and stops the server, and runs `calendar reset-password`
├── dev.ts             # The same server, with the client from the Bun development server
├── app.ts             # Hono app: middleware, routes, and the client files
├── context.ts         # Creates the services and connects them
├── config.ts          # Reads the environment variables
├── cron.ts            # Refreshes the calendars on a schedule
├── auth/              # Password, sessions, and captcha
├── calendars/         # Calendars, iCal parsing, and event privacy
├── feed/              # The iCal feed that combines calendars
├── settings/          # Schedule, theme, and feed settings
├── db/                # Drizzle schema and migrations
├── test/              # Test server and setup
└── vue/               # Vue client
    ├── components/
    ├── composables/
    ├── utils/
    ├── api.ts         # Calls the server
    └── types.ts       # Data types, based on the types of the server
tools/bun/             # Bun plugins for Vue and Tailwind CSS
build.ts               # Bundles the client and compiles the executable
```

A feature directory has its routes (`*.routes.ts`), the Zod schemas for their input
(`*.schema.ts`), its database queries (`*.repository.ts`), and its logic (`*.service.ts`). Tests are
next to the code as `*.test.ts`.

## 🔧 Scripts

| Script                         | What it does                                           |
| ------------------------------ | ------------------------------------------------------ |
| `bun run dev`                  | Starts the development server                          |
| `bun run build`                | Builds `dist/calendar`, one executable with the client |
| `bun run start`                | Runs `dist/calendar` in production mode                |
| `bun run check`                | Runs every check that CI runs                          |
| `bun run typecheck`            | Checks the types of the server and the client          |
| `bun run lint`                 | Reports lint problems                                  |
| `bun run format`               | Formats the code                                       |
| `bun run test`                 | Runs the tests                                         |
| `bun run test:watch`           | Runs the tests again after each change                 |
| `bun run test:browser:install` | Installs Chromium for the browser tests                |
| `bun run test:browser`         | Builds the executable and tests it in Chromium         |
| `bun run db:generate`          | Writes a migration for the changes in the schema       |
| `bun run db:migrate`           | Applies the migrations without starting the server     |
| `bun run db:reset:password`    | Removes the password, so you can choose a new one      |

## 🗄️ Database

The database is one SQLite file, `src/db/sqlite/db.sqlite`. `DATA_DIR` changes the directory.

To change the schema:

1. Edit `src/db/schema.ts`.
2. Run `bun run db:generate -- --name add_new_feature`.
3. Read the new file in `src/db/migrations/`, and commit it.

The server applies new migrations when it starts.

## 🧪 Testing

```bash
bun test                       # All tests, except the browser tests
bun test src/calendars         # One directory
bun test --coverage
```

The tests use a database in memory, and call the app without a network port:

```ts
import { describe, expect, it } from "bun:test";

import { setupTestServer } from "../test/test-server.js";

describe("calendars", () => {
    const server = setupTestServer({ authenticated: true });

    it("creates a calendar", async () => {
        const response = await server.post("/api/calendars", {
            name: "Work",
            url: "https://example.com/work.ics",
        });
        expect(response.status).toBe(201);
    });
});
```

## 🔍 Debugging

```bash
APP_ENV=development bun --inspect src/dev.ts
```

The client logs to the browser console in development. The server logs JSON, one line for each
request.

## 🚀 Deployment

`docker build .` creates an image with the executable. Mount a directory at
`/usr/src/app/src/db/sqlite` to keep the database, and make it writable for user 1000.

To reset the password in a running container:

```bash
docker exec <container> calendar reset-password
```

[`src/config.ts`](../src/config.ts) lists the environment variables. These are the important ones:

| Variable                                 | Default                   | Purpose                              |
| ---------------------------------------- | ------------------------- | ------------------------------------ |
| `SESSION_SECRET`                         | Required in production    | Signs the sessions                   |
| `APP_PORT`                               | `80`                      | Port of the server                   |
| `DATA_DIR`                               | `src/db/sqlite`           | Directory of the database            |
| `CAP_SITE_KEY`, `CAP_SECRET`             | Off                       | Asks for a captcha before signing in |
| `CORS_ORIGIN`                            | Off                       | Lets another site call the API       |
| `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS` | 1000 requests, 15 minutes | Limits the requests from one address |

## 🐛 Common Issues

- **`EACCES` or a port in use:** set another `APP_PORT` in `.env`.
- **A calendar has no events:** check that its URL returns iCal data, and read the server log for the
  reason.
- **A missing or outdated package:** run `rm -rf node_modules && bun install`.
