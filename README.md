# WorkMeasure

WorkMeasure is a personal, iPhone-installable web app for measuring site work and reconciling contractor bills. It runs on a static HTTPS host with React, TypeScript, Vite, shadcn-style components and Tailwind CSS, Dexie/IndexedDB, jsPDF, and JSZip. Hosting serves the app files. Work records, payments, and photos stay in on-device browser storage.

## Run on a Mac

Install Node.js **22.13 or later**. From the extracted `WorkMeasure` folder:

```sh
npm install
npm test
npm run build
npm run preview
```

Open the URL printed by the preview command. The production preview enables the service worker on localhost. For development use `npm run dev`. Commit the npm-generated `package-lock.json` when available for repeatable CI installs.

## Deploy to GitHub Pages and install on iPhone

1. Create an empty **public** GitHub repository. Free GitHub Pages supports public repositories. Commit and push the **contents** of the extracted `WorkMeasure` directory, including the hidden `.github` directory, to its `main` branch. Keep backups and private project files out of the repository.
2. In the repository, open **Settings → Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**. Open **Actions → Deploy WorkMeasure → Run workflow**. The workflow installs dependencies, runs the tests and deploys the built `dist` folder.
3. Open the deployed HTTPS URL from the job named **deploy** on your iPhone in Safari. The relative asset paths work at a standard project URL like `https://YOUR-USERNAME.github.io/YOUR-REPO/`.
4. In Safari, tap **Share → Add to Home Screen → Add**. Turn on **Open as Web App** if it appears. On versions with a separate page menu, open that menu to reach Share.
5. Launch **WorkMeasure** from the Home Screen while connected, then wait for **Offline ready**. For a quick check, enable Airplane Mode, close and reopen the Home Screen app, and create a test item. Use the installed app consistently. Safari and an installed app can have separate browser storage.

A public Pages URL serves the generic app. Your database is local to the current browser origin and app container. Back up before changing the URL, moving devices, or clearing website data. On an updated deployment, closing every open copy of the app and reopening it allows the new service worker to activate.

[Apple’s Home Screen instructions](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios) · [Vite’s GitHub Pages guide](https://vite.dev/guide/static-deploy#github-pages) · [GitHub Pages availability](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages)

## First use

1. Create a project with a contractor and a room. Add more contractors from the project picker and rooms from the measurements panel. Rename them in **Settings**.
2. Tap **Add item**, then **Camera** or **Gallery**. Add up to six photos and select the room and rate. Square-foot rates support rectangles and circles. Running-foot rates use length. Fixed rates use quantity.
3. Enter whole feet, decimal inches, and whole quantity. For a circle enter its diameter. Use **Deduction** for excluded square or running feet or a percentage of the gross measure. Each deduction is calculated per piece, and percentages use the same gross measurement. Enter a 60% deduction to bill 40% of a partially painted panel.
4. Use **Add measurement** to price multiple charges against the same photos. **Save & add another** carries the room and first rate forward. **Duplicate** opens a copy with the photos and dimensions ready to edit.
5. Verify items from their detail view and record contractor advances in **Payments**. Export a contractor bill from **Work items**. PDF export starts in verified-only mode. The export includes all payments recorded for that contractor, even when pending items are excluded. Each charge rounds to a paise before totals are added.
6. To change a rate, open **Rate card**. By default, existing charges retain their saved rates. Check **Apply to existing work in every project** to update linked historical charges and return changed items to pending verification.

### Starting rate card

| Rate | Price |
| --- | ---: |
| Plain PU | ₹140 / sq ft |
| 3D PU | ₹160 / sq ft |
| Patta PU | ₹70 / rft |
| Leafing | ₹20 / rft |
| Groove | ₹10 / rft |
| Glossy PU | ₹140 / sq ft |

These are the rates from the reconciled 49-item final PU paint bill. The initial workspace contains the rate card. Enter new work directly or restore an existing WorkMeasure backup.

## Backup and restore

In **Settings**, tap **Prepare backup**, then **Download** or **Share**. Save the versioned ZIP to Files or iCloud Drive. Backups contain the measurements, payments and photos and are readable as ZIP files. The app saves a JPEG copy of each photo with the long edge capped at 1,600 pixels. The supported backup size is 250 MB.

On the destination device, choose **Settings → Choose backup** and select the ZIP. Confirm **Replace workspace** after reviewing the project, item and photo counts. Restore replaces the current on-device workspace in a transaction.

## Verification

The included tests cover calculation examples from the source bill, rate revisions, ZIP photo round trips, malformed backups, IndexedDB persistence and rollback, photo-backed PDF generation, and service-worker cache behavior.

The authoring environment ran the calculation, ZIP, and service-worker tests. Its npm registry requests returned HTTP 403, so the full dependency install, type check, Vite build, Dexie integration tests, and jsPDF export test could not be verified there. The Pages workflow runs the full suite and build before deployment.

Physical iPhone verification remains open for Home Screen launch, camera and gallery permissions and image formats, offline relaunch, and PDF/ZIP download or sharing. Before relying on the app at a site, use a disposable project to take and pick a photo, relaunch in Airplane Mode, prepare a PDF, and download and restore a ZIP.
