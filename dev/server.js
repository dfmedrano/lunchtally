// Serves the page and a pretend company at http://localhost:4173, so the whole flow can be tried
// without a Google account. Nothing is kept after it stops.

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCompany } from './fake-google.js';

const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

export function createSampleCompany(origin) {
  const company = createCompany();
  company.fill('Empleados', [
    ['46500058', 'Emma Rodríguez', 'emma@example.com', 'gafete-emma', true, false],
    ['46500071', 'Luis Canul', 'luis@example.com', 'gafete-luis', false, false],
  ]);
  company.fill('Proveedores', [['Guayabulgas', 'tarjeta-guayabulgas', false]]);
  company.fill('Ajustes', [
    ['Empresa', 'Empresa de Prueba'],
    ['Página de Lunchtally', `${origin}/`],
    ['URL de la aplicación web', `${origin}/exec`],
    ['Importe máximo por consumo', 500],
  ]);
  return company;
}

export function startServer(port = 0) {
  return new Promise((resolve) => {
    let company;
    const server = createServer(async (request, response) => {
      if (request.url === '/exec') {
        let body = '';
        for await (const chunk of request) body += chunk;
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify(company.request(JSON.parse(body))));
        return;
      }
      if (request.url.startsWith('/cards/')) {
        // The same badges HR prints from the menu.
        company.script[request.url.endsWith('providers') ? 'printProviderCards'
          : 'printEmployeeBadges']();
        response.setHeader('Content-Type', TYPES['.html']);
        response.end(company.world.dialogs.at(-1).html);
        return;
      }
      const path = normalize(new URL(request.url, 'http://localhost').pathname);
      try {
        const file = join(WEB, path.endsWith('/') ? `${path}index.html` : path);
        response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        response.end(await readFile(file));
      } catch {
        response.writeHead(404).end();
      }
    });
    server.listen(port, 'localhost', () => {
      const origin = `http://localhost:${server.address().port}`;
      company = createSampleCompany(origin);
      resolve({ server, company, origin });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { company, origin } = await startServer(4173);
  const settings = company.script.readSettings_();
  const [provider] = company.script.readProviders_();
  console.log(`Demo:      ${origin}/#demo`);
  console.log(`Provider:  ${company.script.providerLink_(settings, provider)}`);
  console.log(`Badges:    ${origin}/cards/employees`);
}
