# SyncSpace

**Collaborate. Learn. Build Together.**

SyncSpace is a planned AI-powered, real-time collaborative workspace where people can work together, share knowledge, and turn ideas into finished projects.

## The Problem

Teams and learning groups often rely on disconnected tools for communication, shared work, and knowledge. Context gets scattered, collaboration slows down, and it becomes harder to move from discussion to a clear outcome.

## Proposed Solution

SyncSpace will bring collaborative work into one shared space, with real-time updates and AI assistance to help teams organize information, learn from their work, and make progress together.

## Technology Stack

- **Frontend:** React, TypeScript, Vite, and Tailwind CSS
- **Backend:** Node.js, Express, and TypeScript
- **Real-time collaboration:** Socket.IO
- **Data and persistence:** MongoDB and Mongoose
- **Authentication:** JWT
- **AI capabilities:** Google Gemini generation

## Phase 6 AI features and setup

SyncSpace includes workspace AI chat with private persistent conversations and workspace context; conversation summaries; evidence-grounded task suggestions; project progress reports; meeting notes and action items; and keyword workspace search. The assistant cannot access workspace documents or files. Gemini credentials stay on the backend and must never be added to frontend environment variables.

To enable Gemini, configure `GEMINI_API_KEY` and `GEMINI_MODEL` in `backend/.env`. `GEMINI_REQUEST_TIMEOUT_MS` controls the bounded provider timeout. Workspace search uses keywords across conversations, projects, tasks, meeting notes, and AI progress reports; it can optionally synthesize an answer from those results.

AI usage is aggregated per authenticated user, workspace, feature, and UTC date. The `AI_USER_*` and `AI_WORKSPACE_*` variables in `backend/.env.example` configure daily, per-minute, and concurrent-call limits. Usage rows contain counters and size/token metadata only, expire after `AI_USAGE_RETENTION_DAYS`, and never store prompts or model responses. Invalid limit values fall back to safe defaults. This is usage protection, not billing.

Start local development with `npm run dev` from `backend` and `npm run dev` from `frontend`. Run backend checks with `npm run build`, `npm run lint`, and `npm test` in `backend`; run `npm run build` and `npm run lint` in `frontend`. Tests use mocked Gemini responses and do not replace live Gemini integration tests. Private AI conversations are excluded from workspace search.

## Planned Features

- Shared workspaces for teams and learning groups
- Real-time collaboration and presence
- Collaborative notes and project content
- AI-assisted summaries, organization, and learning support
- Shared tasks and progress tracking
