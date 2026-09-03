// --- Types ---

export interface InspectionPhoto {
  id: number;
  photo_type: string;
  file_path: string;
}

export interface InspectionDamage {
  id: number;
  diagram_view: string;
  diagram_x: number;
  diagram_y: number;
  damage_type: string;
  severity: string;
  description: string;
  is_pre_existing: boolean;
}

export interface InspectionData {
  id: number;
  vehicle_assetnum: string;
  vehicle_regno: string;
  inspection_type: string;
  status: string;
  inspector_name: string;
  inspection_date: string;
  booking_id: number | null;
  // Checklist
  exterior_condition: string | null;
  interior_condition: string | null;
  functionality_check: string | null;
  tire_condition: string | null;
  safety_equipment: string | null;
  cleanliness_interior: number | null;
  cleanliness_exterior: number | null;
  smell_condition: string | null;
  fuel_level: string | null;
  mileage_reading: number | null;
  overall_notes: string | null;
  // Signatures
  inspector_signature: string | null;
  customer_signature: string | null;
  customer_acknowledged: boolean;
  // Related
  damages: InspectionDamage[];
  photos: InspectionPhoto[];
}

// --- Constants ---

export const PHOTO_SLOTS = [
  { type: 'front', label: 'Front' },
  { type: 'rear', label: 'Rear' },
  { type: 'left', label: 'Left' },
  { type: 'right', label: 'Right' },
  { type: 'front_left', label: 'Front-Left' },
  { type: 'front_right', label: 'Front-Right' },
  { type: 'rear_left', label: 'Rear-Left' },
  { type: 'rear_right', label: 'Rear-Right' },
  { type: 'interior_front', label: 'Interior Front' },
  { type: 'interior_rear', label: 'Interior Rear' },
  { type: 'dashboard_odometer', label: 'Dashboard/Odometer' },
  { type: 'fuel_gauge', label: 'Fuel Gauge' },
];

export const damageTypeOptions = [
  { label: 'Scratch', value: 'scratch' },
  { label: 'Dent', value: 'dent' },
  { label: 'Crack', value: 'crack' },
  { label: 'Chip', value: 'chip' },
  { label: 'Stain', value: 'stain' },
  { label: 'Tear', value: 'tear' },
  { label: 'Missing Part', value: 'missing_part' },
  { label: 'Other', value: 'other' },
];

export const severityOptions = [
  { label: 'Minor', value: 'minor' },
  { label: 'Moderate', value: 'moderate' },
  { label: 'Severe', value: 'severe' },
];

export const smellOptions = [
  { label: 'None', value: 'none' },
  { label: 'Smoke', value: 'smoke' },
  { label: 'Food', value: 'food' },
  { label: 'Other', value: 'other' },
];

export const fuelLevelOptions = [
  { label: 'Empty', value: 'empty' },
  { label: 'Quarter', value: 'quarter' },
  { label: 'Half', value: 'half' },
  { label: 'Three Quarter', value: 'three_quarter' },
  { label: 'Full', value: 'full' },
];
