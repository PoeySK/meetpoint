import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = realpathSync(fileURLToPath(new URL('.', import.meta.url)));
const hash = createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root)
  .digest('hex').slice(0, 12);
const project = `meetpoint-dev-${hash}`;
const startedMarker = join(root, '.meetpoint-dev-started');
const services = {
  postgres: { name: 'meetpoint-postgres', target: 5432, setting: 'POSTGRES_PORT' },
  solver: { name: 'solver', target: 4000, setting: 'SOLVER_PORT' },
  server: { name: 'server', target: 3001, setting: 'SERVER_PORT' },
  client: { name: 'client', target: 10081, setting: 'CLIENT_PORT' },
};
const usage = 'Usage: node dev.mjs <up|stop|down|status|health|logs|e2e> [postgres|solver|server|client] [--follow]';

function readEnv(file) {
  try {
    return parseEnv(readFileSync(join(root, file), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Error(`Cannot read development settings from ${file}.`);
  }
}

function localSettings(command) {
  if (command !== 'up') return {};
  const base = readEnv('.env');
  return {
    postgres: { ...base, ...process.env },
    server: { ...base, ...readEnv('services/server/.env'), ...process.env },
    client: { ...base, ...readEnv('client/.env'), ...process.env },
  };
}

function compose(args, env, capture = false) {
  const result = spawnSync('docker', ['compose', '-p', project,
    '-f', 'infra/docker-compose.yml', '-f', 'infra/docker-compose.dev.yml', ...args], {
    cwd: root, env, encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });
  if (result.error) throw new Error('Docker with Compose is required for the development stack.');
  if (result.status !== 0) throw new Error(`Docker Compose ${args[0]} failed.`);
  return result.stdout;
}

function containers(env) {
  const result = compose(['ps', '--all', '--format', 'json'], env, true).trim();
  if (!result) return new Map();
  const rows = result.startsWith('[') ? JSON.parse(result) : result.split('\n').map(line => JSON.parse(line));
  return new Map(rows.map(row => [row.Service, row]));
}

function printStatus(rows, selected = Object.keys(services)) {
  for (const key of selected) {
    const service = services[key];
    const row = rows.get(service.name);
    const port = publishedPort(row, service.target);
    const address = port ? (key === 'postgres' ? ` localhost:${port}` : ` http://localhost:${port}`) : '';
    const label = key === 'server' ? 'server (API + calculation worker)' : key;
    console.log(`${label}: ${row?.State ?? 'not started'}${row?.Health ? ` (${row.Health})` : ''}${address}`);
  }
}

function publishedPort(row, target) {
  return row?.Publishers?.find(port => port.TargetPort === target && port.PublishedPort)?.PublishedPort;
}

function bind(port) {
  return new Promise((resolve, reject) => {
    const socket = createServer();
    socket.once('error', reject);
    socket.listen(port, '127.0.0.1', () => resolve(socket));
  });
}

async function portsFor(rows, settings) {
  const reservations = [];
  const ports = {};
  try {
    for (const [key, { name, target, setting }] of Object.entries(services)) {
      const current = publishedPort(rows.get(name), target);
      if (current) {
        ports[key] = current;
        continue;
      }
      const options = settings[key === 'solver' ? 'postgres' : key];
      let value = options[setting] || (key === 'server' ? options.PORT : undefined) || String(target);
      if (key === 'postgres') value = value.replace(/^(?:127\.0\.0\.1|localhost):/, '');
      const preferred = /^\d+$/.test(value) ? Number(value) : NaN;
      if (!Number.isInteger(preferred) || preferred < 1 || preferred > 65535) {
        throw new Error(`${setting} must be a port between 1 and 65535.`);
      }
      let socket;
      try {
        socket = await bind(preferred);
      } catch (error) {
        if (!['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
        socket = await bind(0);
      }
      reservations.push(socket);
      ports[key] = socket.address().port;
    }
    return ports;
  } finally {
    await Promise.all(reservations.map(socket => new Promise(resolve => socket.close(resolve))));
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || ['-h', '--help', 'help'].includes(command)) {
    console.log(usage);
    return;
  }
  const follow = args.includes('--follow');
  const names = args.filter(arg => arg !== '--follow');
  const key = names[0];
  if (!['up', 'stop', 'down', 'status', 'health', 'logs', 'e2e'].includes(command)
    || (follow && command !== 'logs') || args.length !== names.length + Number(follow)
    || names.length > 1 || (key && !Object.hasOwn(services, key))
    || (key && ['down', 'e2e'].includes(command))) {
    throw new Error(usage);
  }
  if (command === 'e2e') {
    const result = spawnSync(process.execPath, ['client/test/run-browser-e2e.cjs'], { cwd: root, stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    return;
  }

  const settings = localSettings(command);
  const env = {
    ...process.env,
    COMPOSE_DISABLE_ENV_FILE: '1',
    MEETPOINT_DEV_PROJECT: project,
    MEETPOINT_POSTGRES_CONTAINER: `${project}-postgres`,
    MEETPOINT_POSTGRES_NETWORK: `${project}-network`,
    MEETPOINT_POSTGRES_VOLUME: `${project}-postgres-data`,
    MEETPOINT_POSTGRES_BIND: '127.0.0.1:',
  };
  const target = key ? [services[key].name] : [];
  const selected = key ? [key] : Object.keys(services);
  if (command === 'up') {
    const ports = await portsFor(containers(env), settings);
    const db = settings.postgres.POSTGRES_DB || 'meetpoint';
    const user = settings.postgres.POSTGRES_USER || 'meetpoint';
    const password = settings.postgres.POSTGRES_PASSWORD || 'meetpoint-local';
    const encode = encodeURIComponent;
    Object.assign(env, {
      POSTGRES_DB: db, POSTGRES_USER: user, POSTGRES_PASSWORD: password, POSTGRES_PORT: String(ports.postgres),
      MEETPOINT_DEV_DATABASE_URL: `postgresql://${encode(user)}:${encode(password)}@meetpoint-postgres:5432/${encode(db)}`,
      MEETPOINT_DEV_CLIENT_PORT: String(ports.client),
      MEETPOINT_DEV_SERVER_PORT: String(ports.server),
      MEETPOINT_DEV_SOLVER_PORT: String(ports.solver),
    });
    for (const setting of ['SOLVER_RESPONSE_TIMEOUT_MS', 'CALCULATION_JOB_POLL_INTERVAL_MS',
      'CALCULATION_JOB_LEASE_MS', 'CALCULATION_JOB_RETRY_DELAY_MS', 'CALCULATION_JOB_MAX_ATTEMPTS']) {
      if (settings.server[setting] !== undefined) env[setting] = settings.server[setting];
    }
    // A failed startup can still have created containers or a network.
    writeFileSync(startedMarker, '', { flag: 'a' });
    compose(['up', '-d', '--wait', '--wait-timeout', '600', ...target], env);
    printStatus(containers(env));
  } else if (command === 'status' || command === 'health') {
    const rows = containers(env);
    printStatus(rows, selected);
    if (command === 'health' && selected.some(name => {
      const row = rows.get(services[name].name);
      return row?.State !== 'running' || row.Health !== 'healthy';
    })) process.exitCode = 1;
  } else {
    const flags = command === 'logs' ? ['--tail', '100', ...(follow ? ['--follow'] : [])] : [];
    compose([command, ...flags, ...target], env);
    if (command === 'down') rmSync(startedMarker, { force: true });
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
