interface NamedAccount {
  first_name: string;
  last_name: string;
  company_name: string;
  account_code?: string | null;
}

/** An account as listed: its code, else company, else the person's name. */
export function accountDisplayName(a: NamedAccount): string {
  if (a.account_code || a.company_name) return a.account_code || a.company_name;
  const person = `${a.first_name} ${a.last_name}`.trim();
  return person;
}
