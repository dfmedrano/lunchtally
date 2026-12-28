import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CHROME, openPhone } from '../dev/chrome.js';
import { startServer } from '../dev/server.js';

describe('the provider\'s page', { skip: !CHROME && 'Chrome isn\'t installed', concurrency: true },
  () => {
    for (const withoutReader of [false, true]) {
      const name = withoutReader ? 'on phones without their own QR reader' : 'with the QR reader';
      test(`scans a badge and saves the purchase, ${name}`, async (t) => {
        const { server, company, origin } = await startServer();
        t.after(() => server.close());
        const [provider] = company.script.readProviders_();
        const link = company.script.providerLink_(company.script.readSettings_(), provider);
        const phone = await openPhone({ url: link, camera: 'gafete-emma', withoutReader });
        try {
          await phone.waitFor('Guayabulgas');
          assert.equal(await phone.run('location.href'), `${origin}/`, 'the code left the address');
          const hasReader = await phone.run('"BarcodeDetector" in window');
          if (withoutReader) assert.equal(hasReader, false);
          else if (!hasReader) {
            t.skip('Chrome has no QR reader of its own on this system');
            return;
          }

          await phone.tap('Escanear gafete');
          await phone.waitFor('Emma Rodríguez');
          for (const key of ['4', '5', '00']) await phone.tap(key);
          await phone.waitFor('$45.00');
          await phone.tap('Continuar');
          await phone.waitFor('Emma, ¿está bien?');
          await phone.tap('Guardar consumo');
          await phone.waitFor('Consumo guardado');

          const row = company.rows('Consumos')[1];
          assert.deepEqual(row.slice(1, 6),
            ['46500058', 'Emma Rodríguez', 'Guayabulgas', 45, 'Registrado']);

          await phone.tap('Cancelar este consumo');
          await phone.tap('Sí, cancelar');
          await phone.waitFor('Consumo cancelado');
          assert.equal(company.rows('Consumos')[1][5], 'Cancelado');

          await phone.reload();
          await phone.waitFor('0 consumos');
          assert.deepEqual(phone.problems, []);
        } finally {
          await phone.close();
        }
      });
    }

    test('a lost answer never becomes a double charge', async (t) => {
      const { server, company } = await startServer();
      t.after(() => server.close());
      const [provider] = company.script.readProviders_();
      const link = company.script.providerLink_(company.script.readSettings_(), provider);
      const phone = await openPhone({ url: link, camera: 'gafete-emma' });
      try {
        await phone.waitFor('Guayabulgas');
        await phone.tap('Escanear gafete');
        await phone.waitFor('Emma Rodríguez');
        await phone.tap('5');
        await phone.tap('00');
        await phone.tap('Continuar');
        // The sheet saves it, but the phone never hears back.
        await phone.run(`{
          const real = window.fetch;
          window.fetch = async (...request) => {
            window.fetch = real;
            await real(...request);
            throw new TypeError('Failed to fetch');
          };
        }`);
        await phone.tap('Guardar consumo');
        await phone.waitFor('no se cobrará doble');
        await phone.tap('Guardar consumo');
        await phone.waitFor('Consumo guardado');
        assert.equal(company.rows('Consumos').length - 1, 1);
      } finally {
        await phone.close();
      }
    });

    test('the demo works without a sheet, in English too', async (t) => {
      const { server, company, origin } = await startServer();
      t.after(() => server.close());
      const phone = await openPhone({ url: `${origin}/?lang=en#demo`, camera: 'nothing' });
      try {
        await phone.waitFor('Demo: nothing is saved');
        await phone.tap('Scan badge');
        await phone.waitFor('Rosa Pech');
        await phone.run('document.querySelectorAll(".badge")[2].click()');
        await phone.waitFor('Already today: $62.50 (09:15)');
        for (const key of ['9', '9', '9', '9', '9']) await phone.tap(key);
        await phone.waitFor('The most per purchase is $500.00');
        await phone.waitFor('$99.99');
        await phone.tap('Continue');
        await phone.tap('Save purchase');
        await phone.waitFor('Purchase saved');
        await phone.tap('Back');
        await phone.waitFor('3 purchases');
        assert.equal(company.script.readPurchases_().length, 0);
        assert.deepEqual(phone.problems, []);
      } finally {
        await phone.close();
      }
    });

    test('a card that points somewhere else is refused', async (t) => {
      const { server, origin } = await startServer();
      t.after(() => server.close());
      const bad = encodeURIComponent('https://example.com/macros/s/abc/exec');
      const phone = await openPhone({ url: `${origin}/#s=${bad}&p=x`, camera: 'nothing' });
      try {
        await phone.waitFor('Escanear mi tarjeta');
        assert.equal(await phone.run('localStorage.length'), 0);
      } finally {
        await phone.close();
      }
    });
  });
