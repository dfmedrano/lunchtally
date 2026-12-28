import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { createCompany } from '../dev/fake-google.js';

const SERGIO = 'code-sergio';
const EMMA = 'badge-emma';
let company;

const save = (changes = {}) => company.request({
  action: 'save', provider: SERGIO, badge: EMMA, cents: 4500, id: crypto.randomUUID(), ...changes,
});
const purchases = () => company.rows('Consumos').slice(1);

beforeEach(() => {
  company = createCompany({ now: '2026-12-28T18:30:00Z' }); // 13:30 in Cancún
  company.fill('Empleados', [
    ['00123', 'Emma Rodríguez', 'emma@example.com', EMMA, true, false],
    ['00124', 'Luis Canul', 'luis@example.com', 'badge-luis', false, false],
    ['00125', 'Rosa Pech', '', 'badge-rosa', true, false],
    ['00126', 'Ana Dzul', 'ana@example.com', 'badge-ana', true, true],
  ]);
  company.fill('Proveedores', [
    ['Chef Sergio', SERGIO, false],
    ['Guayabulgas', 'code-guayabulgas', false],
    ['Antes', 'code-antes', true],
  ]);
});

describe('saving a purchase', () => {
  test('writes one complete row and keeps the zeros in the employee number', () => {
    const { ok, purchase } = save({ id: 'purchase-1' });
    assert.equal(ok, true);
    assert.deepEqual(purchase, {
      id: 'purchase-1', time: '13:30', number: '00123', name: 'Emma Rodríguez', cents: 4500,
      cancelled: false,
    });
    assert.equal(purchases().length, 1);
    assert.deepEqual(purchases()[0].slice(1, 7),
      ['00123', 'Emma Rodríguez', 'Chef Sergio', 45, 'Registrado', 'purchase-1']);
  });

  test('never charges twice when the page tries again', () => {
    const first = save({ id: 'purchase-1' });
    company.setTime('2026-12-28T18:31:00Z');
    assert.deepEqual(save({ id: 'purchase-1' }), first);
    assert.equal(purchases().length, 1);
  });

  test('refuses wrong amounts', () => {
    for (const cents of [0, -100, 10.5, '4500', null, NaN]) {
      assert.equal(save({ cents }).error, 'bad-amount', String(cents));
    }
    assert.equal(save({ cents: 50001 }).error, 'amount-too-high');
    assert.equal(save({ cents: 50000 }).ok, true);
    assert.equal(purchases().length, 1);
  });

  test('refuses ids that could be read as a formula', () => {
    for (const id of ['=1+1=1+1', '+12345678', '-12345678', '@12345678', '', undefined]) {
      assert.equal(save({ id }).error, 'bad-request', String(id));
    }
  });

  test('adds rows when the sheet is full', () => {
    company.fill('Consumos', Array.from({ length: 999 }, (_, i) => [
      company.script.now_(), '00124', 'Luis Canul', 'Chef Sergio', 10, 'Registrado',
      `old-${i}-purchase`, '']));
    assert.equal(save().ok, true);
    assert.equal(purchases().length, 1000);
  });

  test('says so when too many people are saving at once', () => {
    company.world.lockIsFree = false;
    assert.equal(save().error, 'busy');
  });
});

describe('who can do what', () => {
  test('people who left and unknown codes are refused', () => {
    assert.equal(save({ provider: 'code-antes' }).error, 'provider-not-found');
    assert.equal(save({ provider: '' }).error, 'provider-not-found');
    assert.equal(save({ badge: 'badge-ana' }).error, 'employee-not-found');
    assert.equal(save({ badge: '00123' }).error, 'employee-not-found');
    assert.equal(purchases().length, 0);
  });

  test('a provider only sees its own purchases from today', () => {
    company.setTime('2026-12-27T18:00:00Z');
    save();
    company.setTime('2026-12-28T18:30:00Z');
    save({ id: 'purchase-today' });
    save({ provider: 'code-guayabulgas' });
    const { purchases: seen } = company.request({ action: 'today', provider: SERGIO });
    assert.deepEqual(seen.map((purchase) => purchase.id), ['purchase-today']);
    const employee = company.request({ action: 'employee', provider: SERGIO, badge: EMMA });
    assert.deepEqual(Object.keys(employee.employee).sort(), ['name', 'number']);
    assert.equal(employee.purchases.length, 1);
  });

  test('today follows the clock in Cancún, not in London', () => {
    company.setTime('2026-12-29T03:00:00Z'); // 22:00 on the 28th
    save();
    company.setTime('2026-12-29T04:59:00Z');
    assert.equal(company.request({ action: 'today', provider: SERGIO }).purchases.length, 1);
    company.setTime('2026-12-29T05:01:00Z');
    assert.equal(company.request({ action: 'today', provider: SERGIO }).purchases.length, 0);
  });
});

describe('cancelling', () => {
  test('marks the row instead of deleting it', () => {
    save({ id: 'purchase-1' });
    const answer = company.request({ action: 'cancel', provider: SERGIO, id: 'purchase-1' });
    assert.equal(answer.purchase.cancelled, true);
    assert.equal(purchases()[0][5], 'Cancelado');
    assert.equal(company.request({ action: 'today', provider: SERGIO }).purchases.length, 0);
  });

  test('only works for the same provider, on the same day', () => {
    save({ id: 'purchase-1' });
    const cancel = (provider) => company.request({ action: 'cancel', provider, id: 'purchase-1' });
    assert.equal(cancel('code-guayabulgas').error, 'purchase-not-found');
    company.setTime('2026-12-29T18:00:00Z');
    assert.equal(cancel(SERGIO).error, 'too-late-to-cancel');
    assert.equal(purchases()[0][5], 'Registrado');
  });
});

describe('payroll', () => {
  test('quincenas end on the 15th and on the last day of the month', () => {
    const fortnight = (day) => Object.values(company.script.fortnight_(day)).join(' ');
    assert.equal(fortnight('2026-12-15'), '2026-12-01 2026-12-15');
    assert.equal(fortnight('2026-12-16'), '2026-12-16 2026-12-31');
    assert.equal(fortnight('2027-02-20'), '2027-02-16 2027-02-28');
    assert.equal(fortnight('2028-02-20'), '2028-02-16 2028-02-29');
    assert.equal(company.script.dayBefore_('2027-01-01'), '2026-12-31');
  });

  test('adds up deductions and what each provider is owed, without cancelled purchases', () => {
    save({ cents: 1010 });
    save({ cents: 2020, provider: 'code-guayabulgas' });
    save({ cents: 3000, badge: 'badge-luis' });
    save({ cents: 9999, id: 'purchase-1' });
    company.request({ action: 'cancel', provider: SERGIO, id: 'purchase-1' });
    company.setTime('2026-12-15T18:00:00Z');
    save({ cents: 7777 }); // The quincena before
    company.setTime('2026-12-28T18:30:00Z');

    company.script.reportCurrentFortnight();
    const report = company.rows('Nómina 2026-12-16 a 2026-12-31');
    assert.deepEqual(report.map((row) => row.slice(0, 5)), [
      ['Número', 'Nombre', 'Consumos', 'Descuento', 'Autorizó descuento'],
      ['00123', 'Emma Rodríguez', 2, 30.3, 'Sí'],
      ['00124', 'Luis Canul', 1, 30, 'Falta'],
    ]);
    assert.deepEqual(report.map((row) => row.slice(6)), [
      ['Proveedor', 'Consumos', 'Por pagar'],
      ['Chef Sergio', 2, 40.1],
      ['Guayabulgas', 1, 20.2],
    ]);
  });
});

describe('daily summaries', () => {
  const nextMorning = () => {
    company.setTime('2026-12-29T11:00:00Z');
    company.script.sendDailySummaries();
  };

  test('sends one email per person, once', () => {
    save({ cents: 4500 });
    save({ cents: 123456 - 73456, provider: 'code-guayabulgas' });
    save({ badge: 'badge-rosa' }); // Has no email
    nextMorning();
    nextMorning();
    assert.equal(company.world.emails.length, 1);
    const [email] = company.world.emails;
    assert.equal(email.to, 'emma@example.com');
    assert.match(email.subject, /\$545\.00$/);
    assert.match(email.body, /28\/12\/2026 13:30 {2}Chef Sergio {2}\$45\.00/);
    assert.deepEqual(purchases().map((row) => row[7]), ['2026-12-29', '2026-12-29', 'Sin correo']);
  });

  test('leaves today for tomorrow, since it can still be cancelled', () => {
    save();
    company.script.sendDailySummaries();
    assert.equal(company.world.emails.length, 0);
  });

  test('whoever is over Google\'s daily limit gets it the next day', () => {
    save();
    save({ badge: 'badge-luis' });
    company.world.quota = 1;
    nextMorning();
    assert.equal(company.world.emails.length, 1);
    company.world.quota = 100;
    nextMorning();
    assert.deepEqual(company.world.emails.map((email) => email.to).sort(),
      ['emma@example.com', 'luis@example.com']);
  });
});

test('missing codes are filled in, and existing ones are kept', () => {
  company.fill('Empleados', [
    ['00123', 'Emma Rodríguez', '', EMMA, true, false],
    ['00124', 'Luis Canul', '', '', false, false],
  ]);
  company.script.createMissingCodes();
  const codes = company.rows('Empleados').slice(1, 3).map((row) => row[3]);
  assert.equal(codes[0], EMMA);
  assert.match(String(codes[1]), /^[0-9a-f]{16}$/);
});

test('preparing the sheet again changes nothing', () => {
  save();
  const tabs = company.tabs();
  company.script.setUp();
  assert.equal(purchases().length, 1);
  assert.deepEqual(company.tabs(), tabs);
});

test('a new spreadsheet keeps only our tabs, and every column has a width', () => {
  assert.deepEqual(company.tabs().map(({ name }) => name),
    ['Empleados', 'Proveedores', 'Consumos', 'Ajustes']);
  for (const { name, widths } of company.tabs()) {
    assert.equal(widths.length, company.rows(name)[0].length, name);
  }
});

test('the first tab stays if someone wrote in it', () => {
  const { name } = createCompany({ firstTab: 'Notas de RH' }).tabs()[0];
  assert.equal(name, 'Hoja 1');
});

test('names can\'t break out of the printed badges', () => {
  company.fill('Empleados', [['1', '</script><b>x', '', 'badge-x', true, false]]);
  company.script.printEmployeeBadges();
  const { html } = company.world.dialogs[0];
  assert.ok(!html.includes('</script><b>x'));
  assert.ok(html.includes('\\u003c/script>'));
});
