/**
 * Lunchtally: the script that lives inside each company's Google Sheet.
 *
 * The provider's web page talks to doPost(). HR uses the "Lunchtally" menu.
 * Everything is stored in this spreadsheet; no other server is involved.
 */

var APP_NAME = 'Lunchtally';
var PAGE = 'https://dfmedrano.github.io/lunchtally/';

var SHEETS = {
  employees: 'Empleados',
  providers: 'Proveedores',
  purchases: 'Consumos',
  settings: 'Ajustes'
};

var HEADERS = {
  employees: ['Número', 'Nombre', 'Correo', 'Código', 'Autorizó descuento', 'Baja'],
  providers: ['Nombre', 'Código', 'Baja'],
  purchases: ['Fecha y hora', 'Número', 'Nombre', 'Proveedor', 'Importe', 'Estado', 'Folio',
    'Resumen enviado'],
  settings: ['Ajuste', 'Valor']
};

// In pixels. Google's default of 100 cuts off names, dates and settings.
var WIDTHS = {
  employees: [90, 220, 220, 150, 160, 60],
  providers: [220, 150, 60],
  purchases: [130, 90, 220, 180, 90, 90, 280, 130],
  settings: [220, 460],
  report: [90, 220, 90, 100, 160, 40, 180, 90, 100]
};

var SETTINGS = {
  company: 'Empresa',
  page: 'Página de Lunchtally',
  service: 'URL de la aplicación web',
  maxAmount: 'Importe máximo por consumo'
};

var STATUS = { saved: 'Registrado', cancelled: 'Cancelado' };

// A day's purchases and any retry are always among the newest rows, so there's no need to read
// the whole history on every scan.
var RECENT_ROWS = 1000;

// ---------------------------------------------------------------------------------------------
// Requests from the provider's page
// ---------------------------------------------------------------------------------------------

function doGet() {
  return ContentService.createTextOutput(APP_NAME + ' está funcionando.');
}

function doPost(e) {
  var response;
  try {
    response = handleRequest_(JSON.parse(e.postData.contents));
    response.ok = true;
  } catch (error) {
    // Only known problems reach the page by name. Anything else goes to the script's log.
    if (!error.code) console.error(error);
    response = { ok: false, error: error.code || 'unexpected' };
  }
  return ContentService.createTextOutput(JSON.stringify(response))
    .setMimeType(ContentService.MimeType.JSON);
}

function handleRequest_(request) {
  var provider = findProvider_(request.provider);
  switch (request.action) {
    case 'provider': return providerInfo_(provider);
    case 'employee': return employeeInfo_(provider, request.badge);
    case 'save': return withLock_(function () { return savePurchase_(provider, request); });
    case 'cancel': return withLock_(function () { return cancelPurchase_(provider, request.id); });
    case 'today': return { purchases: purchasesToday_(provider) };
    default: throw problem_('unknown-action');
  }
}

function providerInfo_(provider) {
  var settings = readSettings_();
  return {
    provider: provider.name,
    company: settings.company,
    maxCents: settings.maxCents
  };
}

function employeeInfo_(provider, badge) {
  var employee = findEmployee_(badge);
  var purchases = purchasesToday_(provider).filter(function (purchase) {
    return purchase.number === employee.number;
  });
  return { employee: { number: employee.number, name: employee.name }, purchases: purchases };
}

function savePurchase_(provider, request) {
  if (!/^[a-z0-9][a-z0-9-]{7,39}$/i.test(request.id || '')) throw problem_('bad-request');

  // The page reuses the same id when it retries, so a slow connection never charges twice.
  var existing = findPurchase_(request.id);
  if (existing) {
    if (existing.provider !== provider.name) throw problem_('bad-request');
    return { purchase: publicPurchase_(existing) };
  }

  var cents = request.cents;
  if (typeof cents !== 'number' || cents % 1 !== 0 || cents <= 0) throw problem_('bad-amount');
  if (cents > readSettings_().maxCents) throw problem_('amount-too-high');

  var employee = findEmployee_(request.badge);
  var purchase = {
    date: now_(),
    number: employee.number,
    name: employee.name,
    provider: provider.name,
    cents: cents,
    status: STATUS.saved,
    id: request.id
  };
  addPurchase_(purchase);
  return { purchase: publicPurchase_(purchase) };
}

function cancelPurchase_(provider, id) {
  var purchase = findPurchase_(id);
  if (!purchase || purchase.provider !== provider.name) throw problem_('purchase-not-found');
  // Yesterday's purchases may already be in an employee's summary, so only HR can change those.
  if (day_(purchase.date) !== day_(now_())) throw problem_('too-late-to-cancel');

  var column = HEADERS.purchases.indexOf('Estado') + 1;
  sheet_('purchases').getRange(purchase.row, column).setValue(STATUS.cancelled);
  purchase.status = STATUS.cancelled;
  return { purchase: publicPurchase_(purchase) };
}

function purchasesToday_(provider) {
  var today = day_(now_());
  return readPurchases_(RECENT_ROWS).filter(function (purchase) {
    return purchase.provider === provider.name && purchase.status === STATUS.saved &&
      day_(purchase.date) === today;
  }).map(publicPurchase_);
}

function publicPurchase_(purchase) {
  return {
    id: purchase.id,
    time: Utilities.formatDate(purchase.date, timeZone_(), 'HH:mm'),
    number: purchase.number,
    name: purchase.name,
    cents: purchase.cents,
    cancelled: purchase.status === STATUS.cancelled
  };
}

// ---------------------------------------------------------------------------------------------
// Reading and writing the sheets
// ---------------------------------------------------------------------------------------------

function findProvider_(code) {
  var provider = findByCode_(readProviders_(), code);
  if (!provider) throw problem_('provider-not-found');
  return provider;
}

function findEmployee_(code) {
  var employee = findByCode_(readEmployees_(), code);
  if (!employee) throw problem_('employee-not-found');
  return employee;
}

function findByCode_(people, code) {
  var wanted = String(code || '').trim();
  if (!wanted) return null;
  return people.filter(function (person) {
    return person.code === wanted && !person.left;
  })[0] || null;
}

function readEmployees_() {
  return readRows_('employees').map(function (row) {
    return {
      row: row.index,
      number: row.text[0],
      name: row.text[1],
      email: row.text[2],
      code: row.text[3],
      authorized: row.values[4] === true,
      left: row.values[5] === true
    };
  }).filter(function (employee) { return employee.number && employee.name; });
}

function readProviders_() {
  return readRows_('providers').map(function (row) {
    return {
      row: row.index,
      name: row.text[0],
      code: row.text[1],
      left: row.values[2] === true
    };
  }).filter(function (provider) { return provider.name; });
}

function readPurchases_(newest) {
  return readRows_('purchases', newest).filter(function (row) {
    return row.values[0] && row.values[0].getTime;
  }).map(function (row) {
    return {
      row: row.index,
      date: row.values[0],
      number: row.text[1],
      name: row.text[2],
      provider: row.text[3],
      cents: Math.round(Number(row.values[4]) * 100),
      status: row.text[5],
      id: row.text[6],
      summarySent: row.text[7]
    };
  });
}

function findPurchase_(id) {
  return readPurchases_(RECENT_ROWS).filter(function (purchase) {
    return purchase.id === id;
  })[0] || null;
}

function addPurchase_(purchase) {
  var sheet = sheet_('purchases');
  var last = sheet.getLastRow();
  if (last >= sheet.getMaxRows()) sheet.insertRowsAfter(last, 500);

  var range = sheet.getRange(last + 1, 1, 1, HEADERS.purchases.length);
  // Plain text keeps employee numbers like 00123 intact.
  range.setNumberFormats([['yyyy-mm-dd hh:mm', '@', '@', '@', '$#,##0.00', '@', '@', '@']]);
  range.setValues([[purchase.date, purchase.number, purchase.name, purchase.provider,
    purchase.cents / 100, purchase.status, purchase.id, '']]);
}

/** Text comes from the displayed value (so 00123 stays 00123), dates and checkboxes don't. */
function readRows_(key, newest) {
  var sheet = sheet_(key);
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var first = newest ? Math.max(2, last - newest + 1) : 2;
  var range = sheet.getRange(first, 1, last - first + 1, HEADERS[key].length);
  var text = range.getDisplayValues();
  return range.getValues().map(function (values, i) {
    return {
      index: first + i,
      values: values,
      text: text[i].map(function (cell) { return cell.trim(); })
    };
  });
}

function readSettings_() {
  var found = {};
  readRows_('settings').forEach(function (row) { found[row.text[0]] = row; });
  function text(name) { return found[name] ? found[name].text[1] : ''; }
  var max = found[SETTINGS.maxAmount] ? Number(found[SETTINGS.maxAmount].values[1]) : 0;
  return {
    company: text(SETTINGS.company),
    page: text(SETTINGS.page),
    service: text(SETTINGS.service),
    maxCents: Math.round((max > 0 ? max : 500) * 100)
  };
}

function sheet_(key) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS[key]);
  if (!sheet) throw problem_('not-set-up');
  return sheet;
}

function withLock_(work) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw problem_('busy');
  try {
    var result = work();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function problem_(code) {
  var error = new Error(code);
  error.code = code;
  return error;
}

function now_() { return new Date(); }

function timeZone_() { return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(); }

function day_(date) { return Utilities.formatDate(date, timeZone_(), 'yyyy-MM-dd'); }

function pesos_(cents) {
  var parts = (cents / 100).toFixed(2).split('.');
  return '$' + parts[0].replace(/\B(?=(\d{3})+$)/g, ',') + '.' + parts[1];
}

// ---------------------------------------------------------------------------------------------
// HR's menu
// ---------------------------------------------------------------------------------------------

function onOpen() {
  SpreadsheetApp.getUi().createMenu(APP_NAME)
    .addItem('1. Preparar esta hoja', 'setUp')
    .addItem('2. Crear los códigos que faltan', 'createMissingCodes')
    .addItem('3. Imprimir gafetes de empleados', 'printEmployeeBadges')
    .addItem('4. Imprimir tarjetas de proveedores', 'printProviderCards')
    .addSeparator()
    .addItem('Nómina: quincena actual', 'reportCurrentFortnight')
    .addItem('Nómina: quincena anterior', 'reportPreviousFortnight')
    .addItem('Nómina: otras fechas…', 'reportCustomDates')
    .addSeparator()
    .addItem('Activar el resumen diario por correo', 'turnOnDailySummary')
    .addToUi();
}

/** Safe to run again: it only adds what's missing and resets the column widths. */
function setUp() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (key) {
    var sheet = spreadsheet.getSheetByName(SHEETS[key]);
    if (sheet) {
      setWidths_(sheet, WIDTHS[key]);
      return;
    }
    sheet = spreadsheet.insertSheet(SHEETS[key]);
    setWidths_(sheet, WIDTHS[key]);
    var headers = HEADERS[key];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    var rows = sheet.getMaxRows() - 1;
    if (key === 'employees') {
      sheet.getRange(2, 1, rows, 4).setNumberFormat('@');
      sheet.getRange(2, 5, rows, 2).insertCheckboxes();
    }
    if (key === 'providers') {
      sheet.getRange(2, 1, rows, 2).setNumberFormat('@');
      sheet.getRange(2, 3, rows, 1).insertCheckboxes();
    }
    if (key === 'settings') {
      sheet.getRange(2, 1, 4, 2).setValues([
        [SETTINGS.company, ''],
        [SETTINGS.page, PAGE],
        [SETTINGS.service, ''],
        [SETTINGS.maxAmount, 500]
      ]);
    }
  });

  // The empty tab that every new spreadsheet comes with always has the id 0.
  spreadsheet.getSheets().forEach(function (sheet) {
    if (sheet.getSheetId() === 0 && sheet.getLastRow() === 0) spreadsheet.deleteSheet(sheet);
  });
  spreadsheet.setActiveSheet(sheet_('employees'));
}

function setWidths_(sheet, widths) {
  widths.forEach(function (width, i) { sheet.setColumnWidth(i + 1, width); });
}

function createMissingCodes() {
  fillCodes_('employees', readEmployees_());
  fillCodes_('providers', readProviders_());
}

function fillCodes_(key, people) {
  var column = HEADERS[key].indexOf('Código') + 1;
  people.forEach(function (person) {
    if (person.code) return;
    // Random codes, because anyone could guess the next employee number.
    var code = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    sheet_(key).getRange(person.row, column).setValue(code);
  });
}

function printEmployeeBadges() {
  createMissingCodes();
  var cards = readEmployees_().filter(function (employee) {
    return !employee.left;
  }).map(function (employee) {
    return { title: employee.name, detail: employee.number, qr: employee.code };
  });
  showCards_('Gafetes de empleados', cards);
}

function printProviderCards() {
  createMissingCodes();
  var settings = readSettings_();
  if (!settings.page || !settings.service) {
    SpreadsheetApp.getUi().alert('Primero llena "' + SETTINGS.page + '" y "' + SETTINGS.service +
      '" en la pestaña ' + SHEETS.settings + '.');
    return;
  }
  var cards = readProviders_().filter(function (provider) {
    return !provider.left;
  }).map(function (provider) {
    return {
      title: provider.name,
      detail: 'Escanéame para empezar',
      qr: providerLink_(settings, provider)
    };
  });
  showCards_('Tarjetas de proveedores', cards);
}

/** The part after # never leaves the phone, so the page's host can't see the code. */
function providerLink_(settings, provider) {
  return settings.page.replace(/#.*$/, '') + '#s=' + encodeURIComponent(settings.service) +
    '&p=' + encodeURIComponent(provider.code);
}

function showCards_(title, cards) {
  var template = HtmlService.createTemplateFromFile('Cards');
  template.cards = JSON.stringify(cards).replace(/</g, '\\u003c');
  template.library = HtmlService.createHtmlOutputFromFile('QR').getContent();
  SpreadsheetApp.getUi().showModalDialog(
    template.evaluate().setWidth(760).setHeight(600), title);
}

// ---------------------------------------------------------------------------------------------
// Payroll report
// ---------------------------------------------------------------------------------------------

function reportCurrentFortnight() {
  var range = fortnight_(day_(now_()));
  writeReport_(range.from, range.to);
}

function reportPreviousFortnight() {
  var current = fortnight_(day_(now_()));
  var range = fortnight_(dayBefore_(current.from));
  writeReport_(range.from, range.to);
}

function reportCustomDates() {
  var ui = SpreadsheetApp.getUi();
  var answer = ui.prompt('Nómina', 'Escribe las fechas así: 2027-01-01 a 2027-01-15',
    ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  var days = answer.getResponseText().match(/\d{4}-\d{2}-\d{2}/g) || [];
  if (days.length !== 2 || days[0] > days[1]) {
    ui.alert('No entendí las fechas. Escríbelas así: 2027-01-01 a 2027-01-15');
    return;
  }
  writeReport_(days[0], days[1]);
}

/** Quincenas: from the 1st to the 15th, and from the 16th to the end of the month. */
function fortnight_(day) {
  var month = day.slice(0, 8);
  if (Number(day.slice(8)) <= 15) return { from: month + '01', to: month + '15' };
  var parts = day.split('-').map(Number);
  var lastDay = new Date(Date.UTC(parts[0], parts[1], 0)).getUTCDate();
  return { from: month + '16', to: month + lastDay };
}

function dayBefore_(day) {
  var parts = day.split('-').map(Number);
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 1)).toISOString().slice(0, 10);
}

/** What to deduct from each employee, next to what the company owes each provider. */
function buildReport_(from, to) {
  var authorized = {};
  readEmployees_().forEach(function (employee) {
    authorized[employee.number] = employee.authorized;
  });

  var employees = {};
  var providers = {};
  function add(totals, key, name, cents) {
    if (!totals[key]) totals[key] = { key: key, name: name, count: 0, cents: 0 };
    totals[key].count += 1;
    totals[key].cents += cents;
  }
  readPurchases_().forEach(function (purchase) {
    var day = day_(purchase.date);
    if (purchase.status !== STATUS.saved || day < from || day > to) return;
    add(employees, purchase.number, purchase.name, purchase.cents);
    add(providers, purchase.provider, purchase.provider, purchase.cents);
  });

  function list(totals) {
    return Object.keys(totals).map(function (key) { return totals[key]; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  return {
    employees: list(employees).map(function (total) {
      total.authorized = authorized[total.key] === true;
      return total;
    }),
    providers: list(providers)
  };
}

function writeReport_(from, to) {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var report = buildReport_(from, to);
  if (!report.employees.length) {
    SpreadsheetApp.getUi().alert('No hay consumos del ' + from + ' al ' + to + '.');
    return;
  }

  var name = 'Nómina ' + from + ' a ' + to;
  var sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
  sheet.getRange(1, 1, sheet.getMaxRows(), 9).clearContent();

  var left = [['Número', 'Nombre', 'Consumos', 'Descuento', 'Autorizó descuento']]
    .concat(report.employees.map(function (total) {
      return [total.key, total.name, total.count, total.cents / 100,
        total.authorized ? 'Sí' : 'Falta'];
    }));
  var right = [['Proveedor', 'Consumos', 'Por pagar']]
    .concat(report.providers.map(function (total) {
      return [total.name, total.count, total.cents / 100];
    }));

  var missing = left.length - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
  sheet.getRange(1, 1, left.length, 1).setNumberFormat('@');
  sheet.getRange(1, 1, left.length, 5).setValues(left);
  sheet.getRange(1, 7, right.length, 3).setValues(right);
  sheet.getRange(2, 4, left.length - 1, 1).setNumberFormat('$#,##0.00');
  sheet.getRange(2, 9, right.length - 1, 1).setNumberFormat('$#,##0.00');
  sheet.getRange(1, 1, 1, 9).setFontWeight('bold');
  sheet.setFrozenRows(1);
  setWidths_(sheet, WIDTHS.report);
  spreadsheet.setActiveSheet(sheet);
}

// ---------------------------------------------------------------------------------------------
// Daily summary for employees
// ---------------------------------------------------------------------------------------------

function turnOnDailySummary() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'sendDailySummaries') ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger('sendDailySummaries').timeBased().everyDays(1).atHour(6).create();
  SpreadsheetApp.getUi().alert('Listo. Cada mañana, los empleados con correo recibirán sus ' +
    'consumos del día anterior.');
}

/**
 * One email per person covers everything not yet reported, up to yesterday. Google limits how
 * many people a script can email per day; whoever doesn't fit stays pending for the next run.
 */
function sendDailySummaries() {
  var today = day_(now_());
  var company = readSettings_().company;
  var emails = {};
  readEmployees_().forEach(function (employee) { emails[employee.number] = employee.email; });

  var pending = {};
  readPurchases_().forEach(function (purchase) {
    if (purchase.summarySent || purchase.status !== STATUS.saved) return;
    if (day_(purchase.date) >= today) return;
    if (!pending[purchase.number]) pending[purchase.number] = [];
    pending[purchase.number].push(purchase);
  });

  var remaining = MailApp.getRemainingDailyQuota();
  Object.keys(pending).forEach(function (number) {
    var purchases = pending[number];
    if (!emails[number]) return markSummary_(purchases, 'Sin correo');
    if (remaining <= 0) return;
    try {
      MailApp.sendEmail(emails[number], summarySubject_(purchases, company),
        summaryBody_(purchases, company));
    } catch (error) {
      // One bad address shouldn't stop everyone else's summary.
      console.error(error);
      return markSummary_(purchases, 'Error al enviar');
    }
    remaining -= 1;
    markSummary_(purchases, today);
  });
}

function markSummary_(purchases, text) {
  var column = HEADERS.purchases.indexOf('Resumen enviado') + 1;
  purchases.forEach(function (purchase) {
    sheet_('purchases').getRange(purchase.row, column).setValue(text);
  });
}

function summarySubject_(purchases, company) {
  var total = purchases.reduce(function (sum, purchase) { return sum + purchase.cents; }, 0);
  return 'Tus consumos en el comedor' + (company ? ' de ' + company : '') + ': ' + pesos_(total);
}

function summaryBody_(purchases, company) {
  var lines = purchases.map(function (purchase) {
    return Utilities.formatDate(purchase.date, timeZone_(), 'dd/MM/yyyy HH:mm') + '  ' +
      purchase.provider + '  ' + pesos_(purchase.cents);
  });
  return 'Hola, ' + purchases[0].name + ':\n\n' +
    'Esto es lo que se registró con tu gafete:\n\n' + lines.join('\n') + '\n\n' +
    'Se descontará de tu nómina. Si algo no es tuyo, avisa a Recursos Humanos' +
    (company ? ' de ' + company : '') + '.';
}
