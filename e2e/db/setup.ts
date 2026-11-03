import dotenv from 'dotenv';

dotenv.config({ path: '.env.local', quiet: true });
// Mail and the portal switch stay off: release() then sends nothing.
delete process.env.VENDOR_PORTAL_ENABLED;
