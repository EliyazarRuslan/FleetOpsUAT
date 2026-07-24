/* eslint-disable @typescript-eslint/no-require-imports -- operational CommonJS script (not part of the Next.js bundle) */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

async function main() {
  const tenantId = process.env.AZURE_AD_TENANT_ID;
  const clientId = process.env.AZURE_AD_CLIENT_ID;
  const clientSecret = process.env.AZURE_AD_CLIENT_SECRET;

  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        scope: 'https://api.fabric.microsoft.com/.default',
        grant_type: 'client_credentials',
      }),
    },
  );
  const tokenJson = await tokenRes.json();
  if (!tokenRes.ok) {
    console.error('Token error:', tokenJson);
    process.exit(1);
  }
  console.log('Fabric API token OK');

  const wsRes = await fetch('https://api.fabric.microsoft.com/v1/workspaces', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const wsJson = await wsRes.json();
  console.log('Workspaces status:', wsRes.status);
  if (wsRes.ok) {
    const items = wsJson.value || [];
    console.log('Workspace count:', items.length);
    for (const w of items.slice(0, 10)) {
      console.log(' -', w.displayName, w.id);
    }
  } else {
    console.log('Workspaces error:', JSON.stringify(wsJson).slice(0, 500));
  }
}

main().catch((e) => {
  console.error('Fatal:', e.message);
  process.exit(1);
});
