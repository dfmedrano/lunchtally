# Lunchtally

Lunchtally logs what employees buy from the food vendors in their company's cafeteria, so HR can
deduct it from payroll without typing up handwritten lists.

1. The vendor opens a link on any phone and scans the employee's badge.
2. They type the amount and turn the phone around, so the employee can check it.
3. The purchase becomes a row in the company's own Google Sheet.
4. The next morning, the employee gets an email with what was charged.
5. On payday, HR picks a menu item and gets two lists: what to deduct from each person, and what
   the company owes each vendor.

There's no app to install, no account for vendors, and no server: the data never leaves the
company's Google account. The interface is in Spanish, and in English on phones set to English.

## Try it

**[Open the demo](https://dfmedrano.github.io/lunchtally/#demo)** on your phone or computer. It uses
made-up employees and saves nothing.

To run it on your computer, you need [Node](https://nodejs.org) 22 or later. There's nothing to install.

```bash
npm run dev
```

It prints a link to the demo and another to a pretend company with badges you can scan. Browsers
only allow the camera on `localhost` or HTTPS, so testing on a phone needs a hosted copy of `web/`.

To use it in a real company, follow the [setup guide](docs/instalar.md) (in Spanish).

## How it works

| Folder | What's inside |
|---|---|
| `web/` | The vendor's page. Plain HTML, CSS and JavaScript, published with GitHub Pages. |
| `sheet/` | The Google Apps Script that lives in each company's spreadsheet. |
| `dev/` | A stand-in for Google Sheets and a local server, for development. |
| `test/` | Tests for the script, and for the page in Chrome with a fake camera. |

A vendor's card is a QR code with a link: the address of the company's script and the vendor's
secret code, both after the `#`, so the page's host never receives them.

Some decisions worth knowing:

- **A bad connection never charges twice.** Every purchase gets its id on the phone, and the sheet
  ignores an id it already has.
- **Nothing is deleted.** A cancelled purchase stays in the sheet, marked as cancelled. Vendors can
  only cancel their own purchases, on the same day.
- **Badges hold a random code,** not the employee number, which anyone could guess. HR can use an
  existing badge by pasting whatever its QR code says into the `Código` column.
- **A photo of a badge still works.** The defenses are the vendor seeing earlier purchases, the
  employee's daily email, and HR changing the code of a lost badge.
- **Payroll shows who hasn't authorized the deduction.** Mexican labor law limits what can be
  deducted from wages, so each company should check with its accountant.

## Limits

- A free Gmail account can email 100 people a day (1,500 with Google Workspace). Whoever doesn't fit
  gets their summary the next day.
- It needs a connection to save a purchase.

## Tests

```bash
npm test
```

The page's tests need Google Chrome, and are skipped without it.

## Credits

[jsQR](https://github.com/cozmo/jsQR) (Apache 2.0) reads QR codes on phones whose browser can't.
[qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) draws the ones on the
badges.
