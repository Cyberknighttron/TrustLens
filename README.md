# TrustLens

**TrustLens** is an AI-powered claim verification, privacy risk assessment, and counterfactual ("What-If") analysis platform built with **React 19**, **TypeScript**, **Express**, and the **Google Gemini API (`@google/genai`)**. It evaluates statements and policies for factual reliability, surfaces explicit uncertainty indicators, analyzes privacy exposure, and generates unified trust reports.

---

## Key Features

* **Automated Claim Verification (`claimVerifier.ts` & `ClaimVerificationView.tsx`):** Evaluates textual claims against evidence and AI reasoning, assigning confidence scores and verifiable breakdown metrics.
* **Uncertainty Tagging (`UncertaintyTag.tsx`):** Surfaces ambiguity, missing context, and edge-case assumptions directly in the UI rather than masking low-confidence outputs.
* **Privacy Risk Assessment (`privacyAnalyzer.ts` & `PrivacyAssessmentView.tsx`):** Audits text, data practices, or policies for sensitive data exposure and compliance risks.
* **Counterfactual "What-If" Simulation (`whatIfEngine.ts` & `WhatIfView.tsx`):** Allows users to modify input variables or assumptions to observe how trust, verification, and privacy scores shift dynamically.
* **Unified Trust Reports (`reportBuilder.ts` & `UnifiedReportView.tsx`):** Synthesizes claim verification, privacy findings, and uncertainty indicators into a single structured report.
* **Interactive Analytics Dashboard (`DashboardView.tsx` & `MethodologyView.tsx`):** Visualizes overall trust metrics alongside transparent documentation of the scoring methodology and built-in sample datasets (`sampleDataset.ts`).

---

## Tech Stack

* **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion
* **Backend:** Node.js, Express (`server.ts` executed via `tsx`)
* **AI Integration:** Google GenAI SDK (`@google/genai`)

---

## Project Structure

```text
TrustLens/
├── server.ts                        # Express backend server & Gemini API integration
├── index.html                       # Application entry HTML
├── package.json                     # Dependencies and npm scripts
├── tsconfig.json                    # TypeScript configuration
├── vite.config.ts                   # Vite bundler configuration
├── .env.example                     # Environment variable template
└── src/
    ├── main.tsx                     # React DOM mount point
    ├── App.tsx                      # Main application shell and view routing
    ├── index.css                    # Tailwind CSS v4 imports and global styles
    ├── components/
    │   ├── Sidebar.tsx              # Navigation sidebar
    │   ├── DashboardView.tsx        # High-level overview & trust metrics
    │   ├── ClaimVerificationView.tsx# Claim input and verification breakdown UI
    │   ├── PrivacyAssessmentView.tsx# Privacy audit and risk visualization UI
    │   ├── WhatIfView.tsx           # Interactive counterfactual scenario simulator
    │   ├── UnifiedReportView.tsx    # Consolidated exportable trust report
    │   ├── MethodologyView.tsx      # Scoring framework & evaluation transparency
    │   └── UncertaintyTag.tsx       # Reusable confidence & uncertainty badge
    ├── engine/
    │   ├── claimVerifier.ts         # Core claim verification logic
    │   ├── privacyAnalyzer.ts       # Core privacy risk evaluation logic
    │   ├── whatIfEngine.ts          # Counterfactual simulation engine
    │   └── reportBuilder.ts         # Unified report aggregation module
    ├── data/
    │   └── sampleDataset.ts         # Preloaded sample claims and scenarios
    └── types/
        └── trustlens.ts             # Shared TypeScript interfaces and types
```

---

## Getting Started

### Prerequisites

* **Node.js** (v20 or higher recommended)
* **npm**
* A **Google Gemini API Key**

### Installation

1. **Clone the repository:**
   ```bash
   git clone [https://github.com/Cyberknighttron/TrustLens.git](https://github.com/Cyberknighttron/TrustLens.git)
   cd TrustLens
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env`)*

   Update `.env` with your Gemini API key and application URL:
   ```env
   GEMINI_API_KEY="your_google_gemini_api_key_here"
   APP_URL="http://localhost:3000"
   ```
   *(Note: If deploying via Google AI Studio / Cloud Run, `GEMINI_API_KEY` and `APP_URL` are injected automatically at runtime.)*

4. **Run the development server:**
   ```bash
   npm run dev
   ```
   This starts the Express + Vite server using `tsx server.ts`. Open the local URL shown in your terminal in your browser.

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the application in development mode (`tsx server.ts`) |
| `npm run build` | Builds the frontend production bundle via Vite |
| `npm run preview` | Previews the production Vite build locally |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |
| `npm run clean` | Removes build artifacts (`dist` and `server.js`) |

---

## License

This project was developed as a final-year Bachelor of Engineering (Computer Engineering) project.
