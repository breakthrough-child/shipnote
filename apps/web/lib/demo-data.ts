/** Sample project shown at /demo (read-only). Generated from examples/sample-app output. */
import { draftPosts } from "./draftPosts";
import type { ProjectRow } from "@/app/projects/[id]/ProjectView";

export const DEMO_PROJECT = {
  "id": "demo",
  "name": "Habit Tracker",
  "status": "approved",
  "briefing": {
    "whatIBuilt": "I built a small habit tracker in Next.js with two routes. The Today page at / lists four habits with a done marker and a day streak, and shows a count of completed habits (2 of 4 in the screenshot). The Stats page at /stats draws a weekly completion bar chart for Monday to Sunday.",
    "stack": [
      "Next.js ^16.4.5 (App Router)",
      "React ^19.3.1",
      "TypeScript ^5.9.0"
    ],
    "keyDecisions": [
      {
        "decision": "Kept all data in a single module, app/data.ts, exporting habits and weekly.",
        "why": "Both pages import from one place, so the data can later be replaced by a database or API call without changing the page markup. For a fixture app it avoids extra infrastructure."
      },
      {
        "decision": "Built the bar chart from plain divs with inline height (v * 2 pixels) instead of a chart library.",
        "why": "The package.json has only next, react and react-dom as dependencies. A percentage value maps directly to height in a 240px container, so a library would add weight for seven bars."
      },
      {
        "decision": "Wrote both pages as server components with no client state.",
        "why": "The pages only render static data, so there is no use of useState or 'use client'. This keeps the JavaScript sent to the browser minimal."
      },
      {
        "decision": "Put the shared navigation and dark theme in app/layout.tsx.",
        "why": "One root layout holds the nav links to / and /stats and the colours, so both routes share the same shell."
      }
    ],
    "impressive": [
      "The done count on the Today page is derived in app/page.tsx with habits.filter((h) => h.done).length rather than stored separately, so it cannot drift from the list.",
      "The Stats page maps the weekly array against a days array by index, and the labels in the screenshot (Mon 60% through Sun 70%) match the values in app/data.ts.",
      "The dependency list is minimal: three runtime packages and a few type and TypeScript dev dependencies.",
      "proofwork.config.json sets a fixed port 3100 and a start command, so the app can be launched the same way for automated screenshots."
    ],
    "interviewQuestions": [
      {
        "question": "Why are these pages server components?",
        "answer": "They render static data and have no interaction, so they need no client state or effects. In the App Router components are server components by default, which means no client JavaScript is needed for these views."
      },
      {
        "question": "How would you make the habits toggleable?",
        "answer": "I would add a client component for the toggle with useState, or better a server action that updates persisted data and revalidates the page. Today the data is a constant in app/data.ts, so persistence would have to come first."
      },
      {
        "question": "What are the downsides of the inline-styled bar chart?",
        "answer": "Height is v * 2 pixels inside a fixed 240px container, which only works for values up to 100 and does not scale responsively. Inline styles also cannot use media queries. I would move to CSS variables or percentage heights and add accessible labels."
      },
      {
        "question": "Why use anchor tags in the layout instead of next/link?",
        "answer": "Plain a tags cause full page loads. They work, but next/link would give client-side navigation and prefetching. That is a known improvement I would make."
      },
      {
        "question": "How would you replace the hard-coded data?",
        "answer": "Keep the shape of habits and weekly, move them behind async functions in a data layer, and fetch from a database in the server components. The pages would only change to await those calls."
      },
      {
        "question": "How is the streak represented and what is missing?",
        "answer": "Each habit has a numeric streak field stored directly. Nothing computes it from completion history, so it would need a log of completions per day to derive streaks correctly."
      },
      {
        "question": "What does proofwork.config.json do?",
        "answer": "It tells the tooling to start the app with pnpm exec next dev -p 3100 and use port 3100, so the app runs on a known port for capture."
      }
    ],
    "shouldBeAbleToExplain": [
      "Why the pages need no client JavaScript",
      "How the bar heights are computed from the weekly array",
      "Where the data lives and how it would be replaced",
      "The difference between a plain anchor and next/link navigation",
      "That streaks and weekly percentages are static values, not computed",
      "The role of app/layout.tsx in the App Router"
    ]
  },
  "briefing_md": "",
  "capture": {
    "mode": "local",
    "baseUrl": "http://127.0.0.1:3100",
    "screenshots": [
      {
        "file": "media/screenshot-01.png",
        "caption": "Home",
        "route": "/"
      },
      {
        "file": "media/screenshot-02.png",
        "caption": "stats",
        "route": "/stats"
      }
    ],
    "video": "media/walkthrough.mp4",
    "gif": "media/walkthrough.gif",
    "notes": [
      "No demo credentials in proofwork.config.json; captured public pages only."
    ],
    "redactions": 0
  },
  "linkedin": {
    "variants": [
      {
        "style": "story",
        "text": "I built a small habit tracker in Next.js to have a clean, working fixture app with two screens. The first, Today, lists four habits with a check mark or empty circle and a day streak, plus a line saying how many are done, 2 of 4 in the current data. The second, Stats, shows weekly completion as seven bars from Monday to Sunday.\n\nThe decision I would point to is the chart. I did not add a charting library. Each bar is a div whose height is the percentage times two, inside a 240px container, so the package.json stays at next, react and react-dom. The trade-off is that it only works for values up to 100 and is not responsive.\n\nAll the data sits in app/data.ts and both pages import from it, so swapping in a real database later means changing one module. Today it is static: streaks and percentages are constants, and the habits cannot be toggled yet. That is the next step I would take."
      },
      {
        "style": "technical",
        "text": "A small choice in my Next.js habit tracker: the weekly chart on /stats has no chart library. In app/stats/page.tsx I map the weekly array from app/data.ts to divs, set height to v * 2 pixels inside a 240px flex container with alignItems flex-end, and label each bar by indexing a days array. It keeps the dependencies to next, react and react-dom.\n\nThe Today page in app/page.tsx computes the done count with habits.filter((h) => h.done).length, so there is no separate counter to keep in sync. Both pages are server components with no client state.\n\nThe limits are clear: the height formula assumes values up to 100, and the data is constant, not persisted."
      },
      {
        "style": "short",
        "text": "I built a small habit tracker in Next.js and TypeScript with a Today view and a weekly Stats view. The bar chart is plain divs sized by v * 2 pixels, so the app needs no chart library."
      }
    ],
    "selected": "story",
    "attachments": [
      "media/walkthrough.mp4",
      "media/screenshot-01.png",
      "media/screenshot-02.png"
    ]
  },
  "portfolio": {
    "title": "Habit Tracker",
    "slug": "sample-app",
    "summary": "A two-page Next.js app showing daily habits with streaks and a weekly completion bar chart.",
    "problem": "I wanted a small, realistic app with a list view and a data view to serve as a fixture for end-to-end testing of Proofwork.",
    "solution": "I built a Today page at / that lists habits with a done marker and streak count and a summary line, and a Stats page at /stats that renders seven weekly completion bars. A shared layout provides the dark theme and navigation. Data comes from one module, app/data.ts.",
    "stack": [
      "Next.js",
      "React",
      "TypeScript"
    ],
    "highlights": [
      "Done count derived from the habits array with filter",
      "Bar chart built from divs with no chart library",
      "Shared root layout with navigation to / and /stats",
      "Server components only, no client state",
      "Fixed port 3100 start command in proofwork.config.json"
    ],
    "links": {
      "live": null,
      "repo": null
    },
    "images": [
      "media/screenshot-01.png",
      "media/screenshot-02.png"
    ]
  },
  "cv_entry": {
    "name": "Habit Tracker",
    "role": "Software Developer, Habit Tracker (Next.js)",
    "dates": "",
    "url": null,
    "bullets": [
      "Built a two-route Next.js App Router application in TypeScript with a habits dashboard and a weekly stats page.",
      "Implemented a dependency-free bar chart in React by mapping a weekly completion array to divs sized in app/stats/page.tsx.",
      "Structured habit and weekly data in a single app/data.ts module shared by both pages.",
      "Created a shared root layout in app/layout.tsx with navigation and a dark theme applied to all routes."
    ],
    "tech": [
      "Next.js",
      "React",
      "TypeScript"
    ]
  },
  "linkedin_post_url": null
} as unknown as ProjectRow;

export const DEMO_URLS: Record<string, string> = {
  "media/screenshot-01.png": "/demo/screenshot-01.png",
  "media/screenshot-02.png": "/demo/screenshot-02.png",
  "media/walkthrough.mp4": "/demo/walkthrough.mp4",
  "media/walkthrough.gif": "/demo/walkthrough.gif",
};

export const DEMO_REPORT_CHARS = 734;

export const DEMO_POSTS = draftPosts("demo", DEMO_PROJECT.linkedin);
