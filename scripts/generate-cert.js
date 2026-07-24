/* eslint-disable @typescript-eslint/no-require-imports -- operational CommonJS script (not part of the Next.js bundle) */
/**
 * Generate a self-signed cert covering the hostnames we demo on.
 * Writes certs/fleetops.cert.pem and certs/fleetops.key.pem.
 * Idempotent — does nothing if files already exist.
 */
const fs = require('fs');
const path = require('path');
const selfsigned = require('selfsigned');

const CERT_DIR = path.join(__dirname, '..', 'certs');
const CERT_PATH = path.join(CERT_DIR, 'fleetops.cert.pem');
const KEY_PATH = path.join(CERT_DIR, 'fleetops.key.pem');

const HOSTS = [
  'fleetops.goldbell.com.sg',
  'fleetopsuat.goldbell.com.sg',
  'portal.goldbell.com.sg',
  'localhost',
  '10.88.0.69',
  '127.0.0.1',
];

async function main() {
  if (!fs.existsSync(CERT_DIR)) fs.mkdirSync(CERT_DIR, { recursive: true });

  const force = process.argv.includes('--force');
  if (!force && fs.existsSync(CERT_PATH) && fs.existsSync(KEY_PATH)) {
    console.log('Cert already exists. Pass --force to regenerate.');
    return;
  }

  const attrs = [
    { name: 'commonName', value: 'fleetopsuat.goldbell.com.sg' },
    { name: 'organizationName', value: 'Goldbell' },
    { shortName: 'OU', value: 'FleetOps Demo' },
    { name: 'countryName', value: 'SG' },
  ];

  const extensions = [
    { name: 'basicConstraints', cA: false },
    {
      name: 'keyUsage',
      keyCertSign: false,
      digitalSignature: true,
      nonRepudiation: true,
      keyEncipherment: true,
      dataEncipherment: true,
    },
    {
      name: 'extKeyUsage',
      serverAuth: true,
      clientAuth: true,
    },
    {
      name: 'subjectAltName',
      altNames: HOSTS.map((h) =>
        /^\d+\.\d+\.\d+\.\d+$/.test(h) ? { type: 7, ip: h } : { type: 2, value: h }
      ),
    },
  ];

  const pems = await selfsigned.generate(attrs, {
    algorithm: 'sha256',
    keySize: 2048,
    days: 825,
    extensions,
  });

  fs.writeFileSync(CERT_PATH, pems.cert, { encoding: 'utf8' });
  fs.writeFileSync(KEY_PATH, pems.private, { encoding: 'utf8' });

  console.log('Generated:');
  console.log(' cert:', CERT_PATH);
  console.log(' key: ', KEY_PATH);
  console.log(' SANs:', HOSTS.join(', '));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
