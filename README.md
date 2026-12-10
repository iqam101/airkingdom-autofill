# Airkingdom Autofill

A Windows app and a Chrome extension that fill two Indian arrival forms from a customer sheet:

- e-Arrival Card: https://indianvisaonline.gov.in/earrival/
- Air Suvidha: https://airsuvidha.civilaviation.gov.in/

The app reads the Excel sheet, checks every value, and sends the passengers to the extension. The extension opens one tab per form, fills it, then reads every field back from the page and compares it with the sheet. The result is shown on the page and in the app.

The extension never presses Submit, never types a captcha or an OTP, and never ticks a declaration or consent box. The operator does those.

Air Suvidha has four pages. After the operator types the OTP on the first page, the extension presses the page's own Continue button, fills the address page and the health page, and stops on the last page (consent and Submit). It only moves on from a page when nothing on that page still needs attention; otherwise it says so and leaves Continue to the operator.

## Folders

- `app/` the Windows desktop app (Electron)
- `extension/` the Chrome extension (the app carries a copy and installs it for the client)

## Client install

1. Run `Airkingdom Autofill Setup x.y.z.exe`. Windows may show a SmartScreen warning because the installer is not code-signed: choose More info, then Run anyway.
2. Open the app and click the extension status at the top right. It shows the folder to load in Chrome:
   open `chrome://extensions`, turn on Developer mode, press Load unpacked, choose that folder.

This is done once. The status turns green when Chrome and the app are connected.

## Daily use

1. Download template gives the Excel sheet with the right columns. One row per passenger.
2. Drop the filled sheet on the app. Rows with problems are marked; click a row to see and fix them.
3. Select passengers, choose the forms, press Open and fill.
4. In each tab: review, complete the captcha or OTP, tick the declaration, submit.

Saved addresses and defaults holds stay addresses and the agency contact details. A row with no address or no email in the sheet gets the default, so one address can serve many customers.

## Updates

The app checks GitHub Releases at start and every four hours, downloads a newer version and installs it on restart. Check for updates does the same on demand.

The extension updates with the app: the new app rewrites the extension folder and tells the running extension to reload. The client does nothing.

## Releasing a new version

The app updates from the GitHub repository `iqam101/airkingdom-autofill` (set in `app/package.json` under `build.publish`). The repository's releases must be public, or the app cannot download them.

```powershell
cd app
npm install
npm run set-version 1.0.1
$env:GH_TOKEN = "<token with repo scope>"
npm run release
```

`npm run release` builds the installer and uploads it to a draft GitHub release. Publish the draft and every installed copy updates itself. `npm run dist` only builds the installer into `app/dist/`.

## Development

```powershell
cd app
npm install
npm start
```

In development the extension folder is refreshed from `extension/` on every start.

## When a form changes

The government sites change their pages from time to time. The field mapping for each site is in one file: `extension/content/earrival.js` and `extension/content/airsuvidha.js`. A field the extension cannot find is reported as "Not found" instead of being skipped silently.

## Checks and presets

Problems in a passenger's data are listed in the Data check column but do not stop a form from being opened. Anything missing is left for the operator to type on the page. To block filling until the data is complete, turn on "Do not open a form while the passenger has missing or invalid details" in Settings.

A preset is a saved set of trip, stay, contact and declaration answers. In Set trip details, choose a preset to fill the answers in, or fill them in and press Save as preset. The app ships with a Test preset whose dates are always two days ahead.
