# Airkingdom Autofill

A Windows app that fills two Indian arrival forms from a customer sheet:

- e-Arrival Card: https://indianvisaonline.gov.in/earrival/
- Air Suvidha: https://airsuvidha.civilaviation.gov.in/

The app reads the Excel sheet and checks every value. It opens the forms in its own forms window, one tab per passenger and form, and fills them. After filling, it reads every field back from the page and compares it with the sheet. The result is shown on the page, on the tab and in the main window. No browser extension is needed.

The app never presses Submit, never types a captcha or an OTP, and never ticks a declaration or consent box. The operator does those.

Air Suvidha has four pages. After the operator types the OTP on the first page, the app presses the page's own Continue button, fills the address page and the health page, and stops on the last page (consent and Submit). It only moves on from a page when nothing on that page still needs attention; otherwise it says so and leaves Continue to the operator.

## Folders

- `app/` the Windows desktop app (Electron)
- `app/forms/` the form fillers (`earrival.js`, `airsuvidha.js`) and the forms window tab strip

## Client install

Run `Airkingdom Autofill Setup x.y.z.exe`. Windows may show a SmartScreen warning because the installer is not code-signed: choose More info, then Run anyway. Nothing else needs installing.

Computers that used version 1.0.4 or earlier also had a Chrome extension. It is no longer used: remove Airkingdom Autofill from `chrome://extensions`. The app says so once after the update.

## Daily use

1. Download template gives the Excel sheet with the right columns. One row per passenger.
   Group people on one form (on by default, next to Open and fill): forms are filled up with 5 people each, in list order, whether or not they are one family; the first is the main passenger and the others are added as members. 12 people with the same arrival date make three e-Arrival forms: 5, 5 and 2. The e-Arrival Card has one arrival date, so people arriving on different dates go on different forms. Air Suvidha has one arrival date and one flight, so both must match there. An empty date or flight does not split a form. Details a form asks once for everybody (purpose, address, countries visited) come from the main passenger, and the result says when somebody else's differ. The limits are in `GROUP_MAX` in `app/main.js`; the e-Arrival Card itself would take 6, Air Suvidha takes 5. The Family / Group column is only a note. If the main passenger has no email or phone, the first person on the same form who has one lends theirs. Phone numbers typed with their country code (+94 77..., 0094 77..., or 9477... for a passenger from that country) are split into the code box and the number box. The e-Arrival Card needs two numbers, mobile and emergency. Countries, country codes and the Yes/No declarations are chosen from lists, and district names are matched to the forms' own list (Trichy becomes TIRUCHIRAPPALLI); a district the forms do not list is flagged.
2. Drop the sheet on the middle of the app, or click there to choose the file. Each sheet becomes a card on the home screen with its name, the Excel file name and the date it was added. Click a card to open its passenger list. Cards can be renamed or deleted; New empty list starts a list for passengers typed in by hand. Settings has Clear all lists and passengers, which keeps saved addresses, presets and settings. The sheet can hold only the passport details, or also flights, addresses and contacts: whatever it has is used. Rows with problems are marked; click a row to see and fix them. Only rows with a passport number are added; totals, notes and customers without one are left out and listed after the import. The first import also offers to save a default email, Sri Lankan number and Indian number, which then fill the gaps in every later sheet.
3. If the forms need details the sheet does not have, the Details needed panel opens on the right. It lists only what is missing and for how many passengers. Type each detail once (or pick a preset) and press Apply: it goes only to the passengers who do not have it, so values from the sheet are never replaced. Apply and open forms starts the filling straight away. The panel can be opened again for any selection with Details needed. Nationality is asked for here too when the sheet has no such column, and details that differ for everyone, such as a missing date of birth, are asked passenger by passenger. If something is still missing when the forms are opened, the app asks for it first.
4. Or select passengers, choose the forms, press Open and fill. The forms window opens with one tab per passenger and form, and fills them all one after another in the background.
5. The first form is on screen. The line under the tabs says what to do: type the captcha (e-Arrival) or the OTP (Air Suvidha), tick the declaration, submit. Then press Next customer to go to the next form. The other forms keep filling meanwhile, and the screen never switches by itself.

After a form is submitted, the site hands out its PDF (Air Suvidha when its download button is pressed, one per person; the e-Arrival Card by itself). The app saves it without asking, in the folder chosen in Settings under Saved forms (Downloads\Airkingdom Forms to begin with), named by name, passport number or both, for example `PERERA KAMAL - N1234567 - e-Arrival Card.pdf`. On a form with several people it finds the owner from the passport number or name inside the PDF, or from the list on the Air Suvidha results page. If it cannot tell, the file name says `check name` and the forms window asks for it to be renamed. A file that is already there is never replaced. The folder is shown in the forms window and under the passenger's form status in the list; click it to open the folder with the file selected. The folder button at the top of the main window opens the save folder at any time.

Saved addresses and defaults holds stay addresses, the agency contact details, the purpose of visit and the boarding airport (Pilgrimage, Bandaranaike International Airport and the agency email to begin with). A row with no address, email, purpose or boarding airport in the sheet gets the default, so one address can serve many customers.

In the forms window: Fill again refills the form on screen, Reload reloads it (the filled details are then gone until Fill again), Ctrl+W closes a tab. Up to 20 forms can be open at once.

## Updates

The app checks GitHub Releases at start and every four hours, downloads a newer version and installs it on restart. Check for updates does the same on demand. The form fillers are part of the app, so they update with it.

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

## When a form changes

The government sites change their pages from time to time. The field mapping for each site is in one file: `app/forms/earrival.js` and `app/forms/airsuvidha.js`. A field the app cannot find is reported as "Not found" instead of being skipped silently.

## Checks and presets

Problems in a passenger's data are listed in the Data check column but do not stop a form from being opened. Anything missing is left for the operator to type on the page. To block filling until the data is complete, turn on "Do not open a form while the passenger has missing or invalid details" in Settings.

A preset is a saved set of trip, stay, contact and declaration answers. In Set trip details, choose a preset to fill the answers in, or fill them in and press Save as preset. The app ships with a Test preset whose dates are always two days ahead.
