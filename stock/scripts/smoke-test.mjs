import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const env = {
  ...process.env,
  NODE_ENV: 'production',
  PORT: '3500',
  DB_HOST: '127.0.0.1',
  DB_PORT: '5432',
  DB_USER: 'postgres',
  DB_PASSWORD: 'postgres',
  DB_DATABASE: 'stock_test',
  SESSION_SECRET: 'ci-test-session-secret-with-more-than-32-characters',
  INITIAL_ADMIN_EMAIL: 'admin@stock.local',
  INITIAL_ADMIN_PASSWORD: 'CI-Only-Strong-Admin-Password-123!',
  APP_ORIGINS: 'http://127.0.0.1:3500,http://85.215.215.242:3500',
};

const baseUrl = 'http://127.0.0.1:3500';
const child = spawn(process.execPath, ['dist/server.cjs'], { env, stdio: 'inherit' });

async function jsonRequest(path, { method = 'GET', token, body, headers = {} } = {}) {
  const response = await fetch(baseUrl + path, {
    signal: AbortSignal.timeout(8000),
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { response, data };
}

async function waitForHealth() {
  for (let attempt = 0; attempt < 45; attempt++) {
    if (child.exitCode !== null) throw new Error('Stock server exited before becoming healthy.');
    try {
      const response = await fetch(baseUrl + '/health', { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error('Stock server did not become healthy within 45 seconds.');
}

try {
  console.log('Smoke test: waiting for production server startup and database migrations.');
  await waitForHealth();
  console.log('Smoke test: server healthy.');

  console.log('Smoke test: administrator login and secret masking.');
  const adminLogin = await jsonRequest('/api/auth/login', {
    method: 'POST',
    body: { email: env.INITIAL_ADMIN_EMAIL, password: env.INITIAL_ADMIN_PASSWORD },
  });
  assert.equal(adminLogin.response.status, 200, 'admin login should succeed');
  const adminToken = adminLogin.data.token;
  assert.ok(adminToken, 'admin token should be returned');

  const dbConfig = await jsonRequest('/api/settings/db-config', { token: adminToken });
  assert.equal(dbConfig.response.status, 200);
  assert.equal(dbConfig.data.DB_PASSWORD, '', 'database password must never be exposed by API');

  console.log('Smoke test: creating a restricted user.');
  const createdUser = await jsonRequest('/api/users', {
    method: 'POST',
    token: adminToken,
    body: {
      email: 'operator@example.test',
      password: 'Operator-Strong-Password-123!',
      role: 'user',
      permissions: { clients: true },
    },
  });
  assert.equal(createdUser.response.status, 201, 'admin should be able to create a limited user');
  const userId = createdUser.data.id;

  const userLogin = await jsonRequest('/api/auth/login', {
    method: 'POST',
    body: { email: 'operator@example.test', password: 'Operator-Strong-Password-123!' },
  });
  assert.equal(userLogin.response.status, 200, 'new user login should succeed');
  const userToken = userLogin.data.token;

  console.log('Smoke test: checking resource-level permissions and public signing guard.');
  assert.equal((await jsonRequest('/api/auth/me', { token: userToken })).response.status, 200);
  assert.equal((await jsonRequest('/api/clients', { token: userToken })).response.status, 200);
  assert.equal((await jsonRequest('/api/products', { token: userToken })).response.status, 403);
  assert.equal((await jsonRequest('/api/users', { token: userToken })).response.status, 403);
  assert.equal((await jsonRequest('/api/clients')).response.status, 401);
  assert.equal((await jsonRequest('/api/contracts/public/not-a-real-contract?token=invalid')).response.status, 404);
  assert.equal((await jsonRequest('/api/clients', { headers: { Origin: 'https://untrusted.example' } })).response.status, 403);

  console.log('Smoke test: revoking deleted user session.');
  const deleteUser = await jsonRequest('/api/users/' + encodeURIComponent(userId), {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(deleteUser.response.status, 200);
  assert.equal((await jsonRequest('/api/auth/me', { token: userToken })).response.status, 401, 'deleted users must lose access immediately');

  console.log('Stock PostgreSQL integration smoke tests passed.');
} finally {
  child.kill('SIGTERM');
  await new Promise(resolve => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', resolve);
    setTimeout(resolve, 5000);
  });
}
