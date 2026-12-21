# WorkshopApp
Mobile-first bilingual (English / Arabic, LTR / RTL) workshop operations app based on the approved Figma WorkshopApp UI and Design System.

## Run or import
- Repository: https://github.com/raedzeidan/WorkshopApp
- Design: https://www.figma.com/design/nfNSrAToLVuRSk8FUOzhJg/WorkshopApp?node-id=46-993
- Frontend: React + Vite. From this root run `npm ci`, then `npm run dev`. Production build: `npm run build`; publish the dist folder as static output. Import the root of the repository into Figma Make as a Vite/React app if the interface supports repository import.
- Public API base: https://br-square-dew-bh44d66f-workshopapi.compute.c-10.eu-central-1.aws.neon.tech
- Optional override: `VITE_API_URL` in frontend environment. This is a URL, not a secret.
- Neon project: WorkshopApp (super-hat-87837512), main branch, database workshopapp. Schema in db/schema.sql. The API is deployed as Neon Function workshopapi. Never expose DATABASE_URL or PINs to the frontend or GitHub.

## First use
Sign in with the administrator employee number and temporary PIN provided privately by the project owner. Reset the PIN in the Employees screen after first login. Create individual employee accounts with their department and role. No sample customer/vehicle data are inserted. PINs are 4–12 digits, bcrypt hashes are stored in Postgres, session tokens are hashed server-side and remain active until explicit sign out, PIN reset or account deactivation. Login attempts are throttled per employee number. The browser stores the opaque token across app closures (never the PIN); sign out on shared devices.

## Workflow
Advisor or manager scans the order (English OCR with multi-column parsing and image enhancement fallback, with editable review), creates a vehicle, and submits it for workshop receipt. Leader/supervisor receives and assigns categories and multiple technicians, optionally assigns particular tasks. Technicians mark each task, attach photos/voice/text, request support and finish. Leader reviews, returns tasks or forwards to quality. QC releases or returns; waiting vehicles skip washing. Washing marks completed, advisor/manager delivers. Archive is a soft status; event history remains stored. Advisor and manager see the full timeline. Appointments Today/Tomorrow display to all; main admin or workshop manager can edit either today or tomorrow counts. Events persist on server and in-app notifications refresh every 15 seconds; no native push notifications configured.

**Exceptional stage correction:** Workshop Manager and Main Admin can open Advanced · Edit stages at the bottom of a vehicle detail screen (Admin opens Jobs first). The editor preserves sequential milestones, skips washing for waiting vehicles, requires a reason, rejects stale edits, and logs before/after status and actor in the existing timeline. Individual work-item checkmarks are not fabricated; returning to technician stages resets assignment completion so work can resume. Technicians and other roles retain their normal workflow permissions.

## Design tokens
Audi #111111, Volkswagen #0076C7, Škoda #78FAAE. Department determines primary; vehicle make determines card color. Audi Type Normal/Bold are referenced via local font and optional licensed WOFF2 paths. Since the font binaries were not provided, the app falls back to system fonts (Arabic also needs an Arabic-supporting font). See public/fonts/README.md.

## Backend development
The server is a web-standard fetch handler (server/index.mjs) using pg. Neon injects DATABASE_URL. For another environment supply a server-only DATABASE_URL and deploy the fetch handler. `npm run build:api` bundles CJS; the deployed zip contains index.cjs and index.mjs wrapper (`import bundle from './index.cjs'; export default bundle.default;`). Apply db/schema.sql to a fresh database before running the handler. Data is accessed only through parameterized queries and role checks. Media is limited to four attachments per request, 2.5 MB each, stored in Postgres as base64 for MVP; move to private object storage for scale.
 
## MVP limitations
OCR runs in browser and requires network access to OCR worker/language assets; extraction is best-effort and requires user confirmation. Native push, offline sync, production abuse protection beyond application-level rate limits, object storage migration, deletion/retention policy, audit/security review, and complete end-to-end role testing are deployment follow-ups. This repository is public: never commit customer records, secrets, PINs or proprietary font files. Set up deployment-specific CORS origin restrictions before production operations. Use HTTPS only. This is an implemented MVP, not a completed production security certification.

## Mobile PWA
The production build is an installable mobile-first PWA. Publish the root Vite project via Figma Make or serve `dist/` on an HTTPS static host. The manifest, service worker and icons must be served from the same origin, within the app's path (not an embedded preview iframe). Android Chrome/Edge: tap Install on your phone or browser menu. iPhone: use Safari → Share → Add to Home Screen. The app opens standalone; install button is also in Profile. The service worker caches only public application assets, never API responses, employee sessions or vehicle records. Internet access is required for login, OCR and workshop actions. No native push or offline data sync is included. Rebuild to generate a new cache version.

Administrator-only notification policy: choose a master switch and per-event switches when creating employees, or edit them in Employees. Employees cannot change their settings. Existing event recipient rules still apply. Persistent sessions use Postgres infinity expiry and remain revocable.
