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
  | 'cce'
  | 'ccr'
  | 'sales_exec';

export interface AuthUser {
  userId: number;
  email: string;
  role: Role;
  branchId: number | null;
}

