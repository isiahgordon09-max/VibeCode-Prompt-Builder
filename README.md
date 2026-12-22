# VibeCode Pipeline

Turn one set of business details into four ready-to-use deliverables for a local service business: a website build prompt, an animation prompt, a sales presentation, and a sales outreach plan.

VibeCode Pipeline is built for agencies that sell websites to contractors and other service businesses (HVAC, plumbing, roofing, med spas, cleaning, and more). You fill in the client's details once, choose which deliverables you want, and Claude generates each one.

## What it generates

| Stage | Output |
| --- | --- |
| 🌐 Website Prompt | A complete build prompt for AI website builders such as Lovable, Bolt, v0, or GoHighLevel. It covers every page, section, and line of copy. |
| ✨ Animation Prompt | A follow-up prompt that adds scroll animations, liquid-glass effects, and 21st.dev components to the built site. |
| 📊 Sales Presentation | An HTML pitch page you can send to the prospect or screen-share on a call. |
| 📨 Sales Outreach | Contact research, an outreach sequence, and a call script. |

## Features

- **Onboarding form** for business name, niche, services, service areas, contact info, branding, and the owner's story.
- **Outreach mode** that works from pasted prospect information instead of a full form.
- **Batch queue** to line up several clients and generate all their deliverables in one run.
- **Saved projects** stored in the browser, with import and export.
- **Copy and download** for every generated output.

## Tech stack

- React 18 and Vite for the front end
- A Vercel serverless function that proxies requests to the Anthropic API
- Claude for all generation

## Getting started

### Prerequisites

- Node.js 18 or later
- An Anthropic API key
- The Vercel CLI, for running the API route locally

### Install

```bash
git clone <your-repo-url>
cd vibecode-builder
npm install
```

### Configure

Create a file named `.env.local` in the project root:

```bash
ANTHROPIC_API_KEY=your-key-here
```

This file is git-ignored. Never commit your API key.

### Run locally

```bash
vercel dev
```

`vercel dev` serves both the front end and the `/api/generate` function. Plain `npm run dev` starts only the front end, so generation requests will fail.

### Build

```bash
npm run build
```

The production files are written to `dist/`.

## Deploying to Vercel

1. Import the repository into Vercel.
2. Add `ANTHROPIC_API_KEY` under Project Settings, then Environment Variables.
3. Deploy. Vercel installs the dependencies and runs the build automatically, so `node_modules` and `dist` do not need to be committed.

## Project structure

```
api/
  generate.js            Serverless proxy to the Anthropic Messages API
src/
  main.jsx               App entry point
  vibecode-builder.jsx   Main UI, prompts, queue, and storage logic
index.html
vite.config.js
```

## Data and privacy

Projects, the queue, and saved outputs live in the browser's local storage. Nothing is stored on a server. If local storage is blocked, the app falls back to in-memory storage for the session, and work is lost on reload.

## Security note

The `/api/generate` endpoint currently has no authentication or rate limiting. Anyone who can reach the deployment can send requests that are billed to your API key. Before sharing a public URL, add authentication, rate limiting, and server-side limits on the model and token count. Set a spend limit in the Anthropic Console as a backstop.

## License

All rights reserved. This project is not licensed for reuse or redistribution.
