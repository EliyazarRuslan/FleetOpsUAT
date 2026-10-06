// FleetOps load smoke — k6 (https://k6.io)
//
// Exercises the public surface (login page, mobile login, health, static
// shell) plus, when E2E_EMAIL / E2E_PASSWORD are set, a signed-in read path
// through the heaviest list endpoints. Keep it read-only: nothing here writes
// to the database.
//
//   k6 run -e BASE_URL=https://fleetopsuat.example -e VUS=50 -e DURATION=2m docs/ops/load/k6-smoke.js
//   k6 run -e BASE_URL=... -e E2E_EMAIL=... -e E2E_PASSWORD=... docs/ops/load/k6-smoke.js
//
// Thresholds mirror the web performance budget (INP < 200 ms is a browser
// metric; the server-side proxy here is p95 TTFB under 800 ms for pages and
// 500 ms for JSON).

import http from 'k6/http';
import { check, group, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4010';
const EMAIL = __ENV.E2E_EMAIL || '';
const PASSWORD = __ENV.E2E_PASSWORD || '';

export const options = {
  vus: Number(__ENV.VUS || 20),
  duration: __ENV.DURATION || '1m',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:page}': ['p(95)<800'],
    'http_req_duration{kind:json}': ['p(95)<500'],
  },
};

function page(path) {
  const res = http.get(`${BASE_URL}${path}`, { tags: { kind: 'page' }, redirects: 0 });
  check(res, { [`${path} responds`]: (r) => r.status === 200 || r.status === 307 });
  return res;
}

function json(path, jar) {
  const res = http.get(`${BASE_URL}${path}`, { tags: { kind: 'json' }, jar });
  check(res, { [`${path} 200`]: (r) => r.status === 200 });
  return res;
}

export function setup() {
  if (!EMAIL || !PASSWORD) return { authed: false };
  const jar = http.cookieJar();
  const res = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' }, jar },
  );
  const ok = res.status === 200;
  if (!ok) console.warn(`login failed (${res.status}); running unauthenticated only`);
  return { authed: ok, cookies: ok ? jar.cookiesForURL(BASE_URL) : null };
}

export default function scenario(data) {
  group('public', () => {
    page('/login');
    page('/m/login');
    json('/api/health');
  });

  if (data.authed && data.cookies) {
    const jar = http.cookieJar();
    for (const [name, values] of Object.entries(data.cookies)) {
      jar.set(BASE_URL, name, values[0]);
    }
    group('signed-in reads', () => {
      json('/api/auth/me', jar);
      json('/api/fleet?limit=50', jar);
      json('/api/replacements?limit=50', jar);
      json('/api/customer-charges?limit=50', jar);
      json('/api/workshop?limit=50', jar);
      page('/command-center');
    });
  }

  sleep(1);
}
