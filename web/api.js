// Talks to the company's Google Sheet, or to made-up data in the demo.

const TIMEOUT = 20000;

export class ServiceError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export function connect(session) {
  return session.demo ? demoService() : sheetService(session);
}

function sheetService({ service, provider }) {
  async function call(action, details = {}) {
    let answer;
    try {
      // A plain string body avoids the extra permission request that Google's scripts can't answer.
      const response = await fetch(service, {
        method: 'POST',
        body: JSON.stringify({ action, provider, ...details }),
        signal: AbortSignal.timeout(TIMEOUT),
      });
      answer = await response.json();
    } catch {
      throw new ServiceError('no-connection');
    }
    if (!answer.ok) throw new ServiceError(answer.error);
    return answer;
  }
  return {
    provider: () => call('provider'),
    employee: (badge) => call('employee', { badge }),
    save: (purchase) => call('save', purchase),
    cancel: (id) => call('cancel', { id }),
    today: () => call('today'),
  };
}

export const demoEmployees = [
  { badge: 'demo-emma', number: '46500058', name: 'Emma Rodríguez' },
  { badge: 'demo-luis', number: '46500071', name: 'Luis Canul' },
  { badge: 'demo-rosa', number: '46500112', name: 'Rosa Pech' },
];

function demoService() {
  const clock = () => new Date().toTimeString().slice(0, 5);
  const purchases = [
    { id: 'demo-1', time: '08:42', number: '46500071', name: 'Luis Canul', cents: 3800 },
    { id: 'demo-2', time: '09:15', number: '46500112', name: 'Rosa Pech', cents: 6250 },
  ];
  const wait = (answer) => new Promise((resolve) => setTimeout(resolve, 250, answer));
  return {
    provider: () => wait({ provider: 'Chef Sergio', company: '', maxCents: 50000 }),
    employee(badge) {
      const { number, name } = demoEmployees.find((employee) => employee.badge === badge);
      return wait({
        employee: { number, name },
        purchases: purchases.filter((purchase) => purchase.number === number),
      });
    },
    save({ badge, cents, id }) {
      const { number, name } = demoEmployees.find((employee) => employee.badge === badge);
      const purchase = { id, time: clock(), number, name, cents };
      purchases.push(purchase);
      return wait({ purchase });
    },
    cancel(id) {
      const [purchase] = purchases.splice(purchases.findIndex((item) => item.id === id), 1);
      return wait({ purchase: { ...purchase, cancelled: true } });
    },
    today: () => wait({ purchases: [...purchases] }),
  };
}
