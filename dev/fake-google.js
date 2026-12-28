// Runs sheet/Code.gs on this computer, with an in-memory stand-in for the parts of Google Sheets
// it uses. It's strict where Google is (empty or out-of-range ranges throw), but it isn't Google:
// a release still needs a check on a real spreadsheet.

import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (name) => readFileSync(new URL(`../sheet/${name}`, import.meta.url), 'utf8');

class FakeRange {
  constructor(sheet, row, column, rows = 1, columns = 1) {
    if (row < 1 || column < 1 || rows < 1 || columns < 1) throw new Error('Invalid range');
    if (row + rows - 1 > sheet.maxRows) throw new Error('Range is outside the sheet');
    Object.assign(this, { sheet, row, column, rows, columns });
  }

  map(work) {
    return Array.from({ length: this.rows }, (_, r) =>
      Array.from({ length: this.columns }, (_, c) => work(this.row + r, this.column + c, r, c)));
  }

  getValues() { return this.map((row, column) => this.sheet.get(row, column)); }

  getDisplayValues() {
    return this.map((row, column) => {
      const value = this.sheet.get(row, column);
      if (value?.getTime) return value.toISOString();
      return typeof value === 'boolean' ? String(value).toUpperCase() : String(value);
    });
  }

  setValues(values) {
    if (values.length !== this.rows || values.some((row) => row.length !== this.columns)) {
      throw new Error('The data does not match the range');
    }
    this.map((row, column, r, c) => this.sheet.set(row, column, values[r][c]));
    return this;
  }

  setValue(value) {
    this.map((row, column) => this.sheet.set(row, column, value));
    return this;
  }

  setNumberFormat(format) {
    this.map((row, column) => this.sheet.formats.set(`${row},${column}`, format));
    return this;
  }

  setNumberFormats(formats) {
    this.map((row, column, r, c) => this.sheet.formats.set(`${row},${column}`, formats[r][c]));
    return this;
  }

  insertCheckboxes() { return this.setValue(false); }
  clearContent() { return this.setValue(''); }
  setFontWeight() { return this; }
}

class FakeSheet {
  constructor(name, id) {
    Object.assign(this,
      { name, id, maxRows: 1000, cells: new Map(), formats: new Map(), widths: [] });
  }

  get(row, column) { return this.cells.get(`${row},${column}`) ?? ''; }

  set(row, column, value) {
    const key = `${row},${column}`;
    if (value === '') { this.cells.delete(key); return; }
    // Like the real thing: numbers typed as text become numbers unless the cell is plain text.
    const isNumeric = typeof value === 'string' && /^\d+(\.\d+)?$/.test(value);
    this.cells.set(key, isNumeric && this.formats.get(key) !== '@' ? Number(value) : value);
  }

  getLastRow() { return Math.max(0, ...[...this.cells.keys()].map((key) => parseInt(key, 10))); }
  getMaxRows() { return this.maxRows; }
  insertRowsAfter(_, count) { this.maxRows += count; }
  getRange(...where) { return new FakeRange(this, ...where); }
  getSheetId() { return this.id; }
  setFrozenRows() {}
  setColumnWidth(column, width) { this.widths[column - 1] = width; }
}

export function createCompany({
  now, timeZone = 'America/Cancun', quota = 100, firstTab = '',
} = {}) {
  // A new spreadsheet comes with one empty tab.
  const sheets = new Map([['Hoja 1', new FakeSheet('Hoja 1', 0)]]);
  sheets.get('Hoja 1').set(1, 1, firstTab);
  const world = { alerts: [], emails: [], dialogs: [], quota, lockIsFree: true };

  const spreadsheet = {
    getSheetByName: (name) => sheets.get(name) ?? null,
    insertSheet(name) {
      sheets.set(name, new FakeSheet(name, sheets.size + 1000));
      return sheets.get(name);
    },
    getSheets: () => [...sheets.values()],
    deleteSheet(sheet) {
      if (sheets.size === 1) throw new Error("You can't remove all the sheets in a document");
      sheets.delete(sheet.name);
    },
    getSpreadsheetTimeZone: () => timeZone,
    setActiveSheet() {},
  };

  const html = (content) => ({
    getContent: () => content,
    setWidth() { return this; },
    setHeight() { return this; },
  });

  const context = vm.createContext({
    console: { error() {} },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      flush() {},
      getUi: () => ({
        alert: (message) => world.alerts.push(message),
        showModalDialog: (page, title) => world.dialogs.push({ title, html: page.getContent() }),
      }),
    },
    LockService: {
      getScriptLock: () => ({ tryLock: () => world.lockIsFree, releaseLock() {} }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (content) => ({ content, setMimeType() { return this; } }),
    },
    HtmlService: {
      createHtmlOutputFromFile: (name) => html(read(`${name}.html`)),
      createTemplateFromFile: (name) => ({
        evaluate() {
          return html(read(`${name}.html`).replace(/<\?!= (\w+) \?>/g, (_, key) => this[key]));
        },
      }),
    },
    MailApp: {
      getRemainingDailyQuota: () => world.quota,
      sendEmail(to, subject, body) {
        if (!to.includes('@')) throw new Error('Invalid email');
        if (world.quota < 1) throw new Error('Too many emails today');
        world.quota -= 1;
        world.emails.push({ to, subject, body });
      },
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate(date, zone, pattern) {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
          timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit',
        }).formatToParts(date).map(({ type, value }) => [type, value]));
        return pattern.replace('yyyy', parts.year).replace('MM', parts.month)
          .replace('dd', parts.day).replace('HH', parts.hour).replace('mm', parts.minute);
      },
    },
  });
  vm.runInContext(read('Code.gs'), context);
  context.setUp();

  const company = {
    script: context,
    world,
    setTime(time) {
      context.now_ = () => vm.runInContext(`new Date(${JSON.stringify(time)})`, context);
    },
    tabs: () => [...sheets.values()].map(({ name, widths }) => ({ name, widths })),
    /** All the cells with content, headers included. */
    rows(name) {
      const sheet = sheets.get(name);
      const columns = Math.max(...[...sheet.cells.keys()].map((key) => Number(key.split(',')[1])));
      return sheet.getRange(1, 1, sheet.getLastRow(), columns).getValues();
    },
    /** Writes rows below the headers, as HR would. */
    fill(name, rows) {
      sheets.get(name).getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    },
    request: (body) => JSON.parse(
      context.doPost({ postData: { contents: JSON.stringify(body) } }).content),
  };
  if (now) company.setTime(now);
  return company;
}
