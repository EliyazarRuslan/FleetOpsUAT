/* eslint-disable @typescript-eslint/no-require-imports -- operational CommonJS script (not part of the Next.js bundle) */
const https = require('https');
const { URL } = require('url');

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

function request(urlStr, opts = {}, body = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(
      {
        host: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method: opts.method || 'GET',
        headers: opts.headers || {},
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

(async () => {
  for (const host of ['localhost', 'fleetopsuat.goldbell.com.sg']) {
    console.log(`\n=== https://${host}:4010 ===`);
    try {
      const loginRes = await request(
        `https://${host}:4010/api/auth/login`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        },
        JSON.stringify({ email: 'admin@fleetops.local', password: 'FleetOps2026!' }),
      );
      console.log('login:', loginRes.status, loginRes.body.slice(0, 200));
      const setCookie = loginRes.headers['set-cookie'];
      console.log('set-cookie:', setCookie ? setCookie.join(' ; ') : '(none)');

      if (setCookie) {
        const cookieHeader = setCookie.map((c) => c.split(';')[0]).join('; ');
        const meRes = await request(`https://${host}:4010/api/auth/me`, {
          headers: { Cookie: cookieHeader },
        });
        console.log('me:', meRes.status, meRes.body.slice(0, 200));
      }

      const ssoRes = await request(`https://${host}:4010/api/auth/sso`, {
        method: 'GET',
      });
      const loc = ssoRes.headers.location || '';
      const u = loc ? new URL(loc) : null;
      console.log('sso status:', ssoRes.status);
      if (u) {
        console.log('sso redirect_uri ->', u.searchParams.get('redirect_uri'));
        console.log('sso client_id    ->', u.searchParams.get('client_id'));
      }
    } catch (e) {
      console.log('ERR:', e.message);
    }
  }
})();
