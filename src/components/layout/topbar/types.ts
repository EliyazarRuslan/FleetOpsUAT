import type { Role } from '@/types/auth';

export interface TopBarUser {
  full_name: string;
  email: string;
  role: string;
  roles?: Role[];
}
