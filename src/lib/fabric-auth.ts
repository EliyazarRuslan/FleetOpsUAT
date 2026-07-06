import {
  ClientSecretCredential,
  DefaultAzureCredential,
  type TokenCredential,
} from '@azure/identity';
import type sql from 'mssql';

const FABRIC_SQL_SCOPE = 'https://database.windows.net/.default';

let credential: TokenCredential | undefined;

function getTenantId(): string | undefined {
  return process.env.AZURE_AD_TENANT_ID || process.env.AZURE_TENANT_ID;
}

function getClientId(): string | undefined {
  return process.env.AZURE_AD_CLIENT_ID || process.env.AZURE_CLIENT_ID;
}

function getFabricUsername(): string | undefined {
  const value = process.env.FABRIC_USERNAME || process.env.AZURE_AD_USERNAME;
  return value?.trim() || undefined;
}

function getFabricPassword(): string | undefined {
  const value = process.env.FABRIC_PASSWORD || process.env.AZURE_AD_PASSWORD;
  return value || undefined;
}

export function usesFabricPasswordAuth(): boolean {
  return !!(getFabricUsername() && getFabricPassword());
}

/**
 * Resolve Azure credentials for Fabric SQL token-based auth.
 * Skipped when FABRIC_USERNAME + FABRIC_PASSWORD are configured.
 */
function getCredential(): TokenCredential {
  if (credential) return credential;

  const tenantId = getTenantId();
  const clientId = getClientId();
  const clientSecret =
    process.env.AZURE_AD_CLIENT_SECRET || process.env.AZURE_CLIENT_SECRET;

  if (tenantId && clientId && clientSecret) {
    credential = new ClientSecretCredential(tenantId, clientId, clientSecret);
    return credential;
  }

  credential = new DefaultAzureCredential();
  return credential;
}

/**
 * Get an Azure AD access token for Fabric SQL endpoint (token-based auth only).
 */
export async function getFabricToken(): Promise<string> {
  if (usesFabricPasswordAuth()) {
    throw new Error('getFabricToken() is not used when FABRIC_USERNAME/FABRIC_PASSWORD are set');
  }

  const token = await getCredential().getToken(FABRIC_SQL_SCOPE);
  if (!token) {
    throw new Error('Failed to acquire Azure AD token for Fabric SQL');
  }
  return token.token;
}

export function getFabricServer(): string {
  const server = process.env.FABRIC_SQL_ENDPOINT;
  if (!server) {
    throw new Error(
      'FABRIC_SQL_ENDPOINT environment variable is not set. Get it from Fabric portal → Lakehouse → SQL analytics endpoint.',
    );
  }
  return server;
}

export function getFabricDatabase(): string {
  return process.env.FABRIC_MX_DATABASE || 'GBMXDB01V';
}

type FabricSqlConfig = Pick<sql.config, 'server' | 'database' | 'authentication' | 'options'>;

/**
 * Build mssql config for Fabric SQL.
 * Prefers FABRIC_USERNAME/FABRIC_PASSWORD (Entra user) when set; otherwise token auth.
 */
export async function buildFabricSqlConfig(): Promise<FabricSqlConfig> {
  const server = getFabricServer();
  const database = getFabricDatabase();
  const options = { encrypt: true, trustServerCertificate: false };

  const userName = getFabricUsername();
  const password = getFabricPassword();
  if (userName && password) {
    const tenantId = getTenantId();
    const clientId = getClientId();
    if (!tenantId || !clientId) {
      throw new Error(
        'FABRIC_USERNAME/FABRIC_PASSWORD auth requires AZURE_AD_TENANT_ID and AZURE_AD_CLIENT_ID',
      );
    }

    return {
      server,
      database,
      options,
      authentication: {
        type: 'azure-active-directory-password',
        options: { userName, password, tenantId, clientId },
      },
    };
  }

  const token = await getFabricToken();
  return {
    server,
    database,
    options,
    authentication: {
      type: 'azure-active-directory-access-token',
      options: { token },
    },
  };
}
