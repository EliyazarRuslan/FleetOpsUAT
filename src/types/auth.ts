export type Role =
  | 'super_admin'
  | 'branch_manager'
  | 'customer_service'
  | 'rental_officer'
  | 'inspector'
  | 'driver'
  | 'finance'
  | 'recovery_team'
  | 'traffic_controller'
  | 'workshop_staff'
  | 'wash_vendor'
  | 'cce';

export interface AuthUser {
  userId: number;
  email: string;
  role: Role;
  branchId: number | null;
}

export interface User {
  id: number;
  email: string;
  full_name: string;
  phone: string | null;
  role: Role;
  branch_id: number | null;
  status: 'active' | 'inactive' | 'suspended';
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SafeUser {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  branch_id: number | null;
  status: string;
  must_change_password: boolean;
  last_login_at: string | null;
}
