/**
 * Vehicle Voucher Forms — template registry.
 *
 * The 9 Goldbell paper vouchers expressed as data. Each entry mirrors the
 * printed form: sections in page order, fields in printed order, the
 * acknowledgement paragraph, and the signature slots at the foot of the block.
 * The mobile renderer, API validation and the PDF generator all read from here,
 * so a change to a paper form is a change to exactly one object below.
 *
 * Client-safe module: pure data, no DB/server imports.
 */

import type {
  SignatureSlot,
  VehicleClass,
  VoucherField,
  VoucherSection,
  VoucherTemplate,
  VoucherTypeId,
} from './types';

import { TENANT } from '@/lib/tenant';
/* ── Field builders ────────────────────────────────────────────────────────
 * Every builder returns a fresh object so that checklists reused across the
 * open/close sections of a voucher never share references.
 */

type FieldExtra = Omit<Partial<VoucherField>, 'key' | 'label' | 'kind'>;

const text = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'text',
  ...extra,
});

const textarea = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'textarea',
  ...extra,
});

const dateField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'date',
  ...extra,
});

const timeField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'time',
  ...extra,
});

const num = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'number',
  ...extra,
});

const sel = (
  key: string,
  label: string,
  options: readonly string[],
  extra: FieldExtra = {},
): VoucherField => ({ key, label, kind: 'select', options, ...extra });

const selD = (
  key: string,
  label: string,
  options: readonly string[],
  detailLabel: string,
  extra: FieldExtra = {},
): VoucherField => ({ key, label, kind: 'selectDetail', options, detailLabel, ...extra });

const fuelField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'fuel',
  ...extra,
});

const evField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'ev',
  ...extra,
});

const qtyField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'qty',
  ...extra,
});

const checkbox = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'checkbox',
  ...extra,
});

/* ── Shared option scales ──────────────────────────────────────────────── */

const YES_NO = ['YES', 'NO'] as const;
const NA_YES_MISSING = ['NA', 'YES', 'MISSING'] as const;
const OK_DAMAGE = ['OK', 'DAMAGE'] as const;
const OK_BROKEN = ['OK', 'BROKEN'] as const;
const OK_TORN_STAIN = ['OK', 'TORN', 'STAIN'] as const;
const OK_CRACK_SCRATCHES_STAIN = ['OK', 'CRACK', 'SCRATCHES', 'STAIN'] as const;

/* ── Footnotes & acknowledgements (printed copy — keep verbatim) ────────── */

const FOOTNOTE_SURCHARGE =
  'A service surcharge of $25 + GST (along with the top-up of the fuel charges) is applicable for failure to return with the same level of fuel / EV battery is less than 80% charged that was given during open rental. Please top up with premium grade fuel / EV charge > 80%.';

const FOOTNOTE_PARKING = 'Hirer will be liable for any parking charges incurred.';

const FOOTNOTE_FAIR_WEAR = 'No charges for fair wear & tear condition.';

const RENTAL_FOOTNOTES: string[] = [FOOTNOTE_SURCHARGE, FOOTNOTE_PARKING];

const OPEN_ACK =
  'I acknowledge & confirm that I have examined the above said vehicle and that the same is in good condition and to my satisfaction in every respect together with the accessories/items listed above. This voucher is used in conjunction with the rental agreement terms and conditions.';

const CLOSE_ACK =
  'A final inspection on the above said vehicle will be carried out at our Service Centre. We will inform you accordingly should we discover any additional damages on the vehicle. This voucher is used in conjunction with the rental agreement terms and conditions.';

const SWOP_ACK =
  `I acknowledge & confirm that I have examined the above said vehicle and that the same is in the condition stated, together with the accessories/items listed. 1. Fuel/EV level incurred during maintenance process will be at the hirer's expenses. 2. I have been reminded to remove all personal belongings or other items from the vehicle and agree that ${TENANT.tradingName} will not be responsible for loss or damage to any of the Hirer's belongings or other items left in the vehicle.`;

const SPARE_KEY_ACK =
  'We are agreeable to the provision of an additional vehicle key subject to your acceptance of the following: 1) The hirer shall be liable for all associated recovery/repair/replacement costs in the event that the key is misplaced, damaged or locked inside the vehicle.';

/* ── Signature slots ───────────────────────────────────────────────────── */

const rentalSignatures = (sectionKey: string): SignatureSlot[] => [
  {
    key: `${sectionKey}-hirer`,
    label: 'Hirer / On behalf of the Hirer',
    signer: 'CUSTOMER',
    required: true,
  },
  { key: `${sectionKey}-ccr`, label: 'Checked by (CCR)', signer: 'STAFF' },
];

/* ── Rental voucher blocks ─────────────────────────────────────────────── */

const openHeaderFields = (): VoucherField[] => [
  text('hirer', 'Hirer', { prefill: 'hirerName', required: true }),
  text('agreementNo', 'Agreement No.', { prefill: 'agreementNo' }),
  text('makeModel', 'Make / Model', { prefill: 'vehicleModel', required: true }),
  text('vehicleRegNo', 'Vehicle Reg No.', { prefill: 'vehicleNumber', required: true }),
  dateField('dateOut', 'Date Out', { prefill: 'dateToday', half: true, required: true }),
  timeField('timeOut', 'Time Out', { prefill: 'timeNow', half: true, required: true }),
  num('mileageOut', 'Mileage Out', { half: true, required: true }),
  fuelField('fuelLevelOut', 'Fuel Level Out'),
  evField('evLevelOut', 'EV Level Out'),
];

const closeHeaderFields = (): VoucherField[] => [
  text('makeModel', 'Make / Model', { prefill: 'vehicleModel' }),
  text('vehicleRegNo', 'Vehicle Reg No.', { prefill: 'vehicleNumber' }),
  dateField('dateIn', 'Date In', { prefill: 'dateToday', half: true }),
  timeField('timeIn', 'Time In', { prefill: 'timeNow', half: true }),
  num('mileageIn', 'Mileage In', { half: true }),
  fuelField('fuelLevelIn', 'Fuel Level In'),
  evField('evLevelIn', 'EV Level In'),
];

/** Short-term voucher exterior checklist. Passenger drops the wheel cap row
 *  and inspects mirror folding rather than mirror damage. */
const stExteriorFields = (vehicleClass: VehicleClass): VoucherField[] => {
  const fields: VoucherField[] = [
    selD('remoteKeySet', 'Remote / Key Set / Digital Card', YES_NO, 'Qty'),
    selD('digitalCard', 'Digital Card', YES_NO, 'Qty'),
    sel('spareTyre', 'Spare Tyre / Doughnut', YES_NO),
    selD('carJackTools', 'Car Jack / Wrench / Tools', YES_NO, 'Missing pcs'),
    sel('breakdownSign', 'Breakdown Sign / Patch Kit', YES_NO),
    selD(
      'sideMirror',
      vehicleClass === 'PASSENGER' ? 'Side Mirror Folding' : 'Side Mirror Condition',
      ['OK', 'DAMAGED'],
      'Damage cover if any',
    ),
  ];
  if (vehicleClass === 'COMMERCIAL') {
    fields.push(selD('wheelCap', 'Wheel Cap', YES_NO, 'Missing/Damage pcs'));
  }
  fields.push(textarea('exteriorRemarks', 'Exterior Remarks'));
  return fields;
};

/** Short-term voucher interior checklist. Passenger drops the cargo rows. */
const stInteriorFields = (vehicleClass: VehicleClass): VoucherField[] => {
  const fields: VoucherField[] = [
    selD('floorMats', 'All Floor Mats', ['YES', 'MISSING'], 'Missing pcs'),
    sel('cleanliness', 'Cleanliness', YES_NO),
    sel('inCarCamera', 'In Car Camera', ['FRONT ONLY', 'FRONT & REAR', 'NO']),
    sel('sdCard', 'SD Card', ['OK', 'MISSING']),
    sel('airconDuct', 'Aircon Duct', OK_BROKEN),
    selD('leatherSeat', 'Leather Seat', OK_TORN_STAIN, 'Which side'),
  ];
  if (vehicleClass === 'COMMERCIAL') {
    fields.push(
      sel('rearCargoBoard', 'Rear Cargo Board', ['OK', 'DAMAGE', 'STAIN']),
      sel('lRearCargoPanel', 'L Rear Cargo Side Panel', OK_DAMAGE),
      sel('rRearCargoPanel', 'R Rear Cargo Side Panel', OK_DAMAGE),
    );
  }
  fields.push(textarea('interiorRemarks', 'Interior Remarks'));
  return fields;
};

/** Long-term voucher exterior checklist (16 rows + remarks). */
const ltExteriorFields = (): VoucherField[] => [
  selD('remoteKeySet', 'Remote / Key Set / Digital Card', YES_NO, 'Qty'),
  sel('headlampFogLamp', 'Headlamp / Fog Lamp', ['OK', 'DAMAGED']),
  sel('frontRearWiper', 'Front / Rear Wiper', YES_NO),
  sel('spareTyre', 'Spare Tyre / Doughnut', YES_NO),
  selD('carJackTools', 'Car Jack / Wrench / Tools', YES_NO, 'Missing pcs'),
  sel('breakdownSign', 'Breakdown Sign / Patch Kit', YES_NO),
  sel('doorLockHandle', 'Door Lock / Handle', YES_NO),
  sel('badSmell', 'Bad / Cigarette / Chemical Smell', YES_NO),
  sel('cleanliness', 'Cleanliness', YES_NO),
  sel('multimedia', 'In Car Multi Media / Radio & Player', YES_NO),
  sel('inCarCamera', 'In Car Camera', ['FRONT ONLY', 'FRONT & REAR', 'NO']),
  selD('sideMirror', 'Side Mirror Condition', ['OK', 'DAMAGED'], 'Damage cover if any'),
  selD('wheelCap', 'Wheel Cap', YES_NO, 'Missing/Damage pcs'),
  selD('mudguard', 'MudGuard', YES_NO, 'Missing/Damage pcs'),
  sel('forwardSensor', 'Forward Sensor', YES_NO),
  sel('reverseSensor', 'Reverse Sensor', YES_NO),
  textarea('exteriorRemarks', 'Exterior Remarks'),
];

/** Long-term voucher interior checklist (18 rows + remarks). */
const ltInteriorFields = (): VoucherField[] => [
  selD('floorMats', 'All Floor Mats', ['YES', 'MISSING'], 'Missing pcs'),
  sel('dashboard', 'DashBoard', OK_CRACK_SCRATCHES_STAIN),
  sel('gearKnob', 'Gear Knob', ['OK', 'MISSING', 'DAMAGE']),
  sel('doorTrimboard', 'Door Trimboard', OK_CRACK_SCRATCHES_STAIN),
  sel('sunVisorMirror', 'Sun Visor & Mirror', ['OK', 'DAMAGE', 'DIRTY', 'MISSING']),
  sel('rearViewMirror', 'Rear View Mirror', ['OK', 'DAMAGE', 'DROPPING']),
  sel('seatBeltBuckle', 'Seat Belt / Buckle', ['OK', 'BROKEN', 'MISSING']),
  sel('reverseCamera', 'Reverse Camera', ['OK', 'BROKEN', 'MISSING', 'NA']),
  sel('rearCargoBoard', 'Rear Cargo Board', ['OK', 'DAMAGE', 'STAIN']),
  sel('airconDuct', 'Aircon Duct', OK_BROKEN),
  sel('seatLever', 'Seat Lever', OK_BROKEN),
  sel('gloveCompartment', 'Glove Compartment', OK_BROKEN),
  sel('sdCard', 'SD Card', ['OK', 'MISSING']),
  sel('leatherSeat', 'Leather Seat', OK_TORN_STAIN),
  sel('steeringLeather', 'Steering Leather', OK_TORN_STAIN),
  sel('corrosiveParts', 'Corrosive Parts', ['OK', 'DAMAGED']),
  sel('lRearCargoPanel', 'L Rear Cargo Side Panel', ['OK', 'DAMAGED']),
  sel('rRearCargoPanel', 'R Rear Cargo Side Panel', ['OK', 'DAMAGED']),
  textarea('interiorRemarks', 'Interior Remarks'),
];

interface RentalTemplateSpec {
  id: VoucherTypeId;
  title: string;
  shortTitle: string;
  vehicleClass: VehicleClass;
  exterior: () => VoucherField[];
  interior: () => VoucherField[];
}

const rentalTemplate = (spec: RentalTemplateSpec): VoucherTemplate => ({
  id: spec.id,
  title: spec.title,
  shortTitle: spec.shortTitle,
  category: 'RENTAL',
  vehicleClass: spec.vehicleClass,
  footnotes: [...RENTAL_FOOTNOTES],
  sections: [
    {
      key: 'open',
      title: 'Open Rental',
      fields: [...openHeaderFields(), ...spec.exterior(), ...spec.interior()],
      acknowledgement: OPEN_ACK,
      signatures: rentalSignatures('open'),
      condition: { role: 'CHECK_OUT', vehicle: 'PRIMARY' },
    },
    {
      key: 'close',
      title: 'Close Rental',
      fields: [...closeHeaderFields(), ...spec.exterior(), ...spec.interior()],
      acknowledgement: CLOSE_ACK,
      signatures: rentalSignatures('close'),
      condition: { role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' },
    },
  ],
});

/* ── Vehicle exchange (SWOP) ───────────────────────────────────────────── */

const swopHeaderSection = (): VoucherSection => ({
  key: 'header',
  title: 'Details',
  fields: [
    text('companyName', 'Company Name', { prefill: 'company', required: true }),
    text('agreementNo', 'Agreement No.', { prefill: 'agreementNo' }),
    text('driverContact', 'Driver / Contact', { prefill: 'contactNumber' }),
    text('jobCard', 'Job Card', { prefill: 'jobCard' }),
    text('address', 'Address', { prefill: 'address' }),
  ],
  signatures: [],
});

/** Form 1 — the vehicle the customer hands over: checked in, then released. */
const customerVehicleSection = (): VoucherSection => ({
  key: 'customer-vehicle',
  title: "Form 1 — Customer's Vehicle",
  condition: { role: 'CHECK_IN', vehicle: 'PRIMARY' },
  fields: [
    text('model', 'Model', { prefill: 'vehicleModel' }),
    text('regNo', 'Reg No.', { prefill: 'vehicleNumber' }),
    dateField('dateIn', 'Date In', { prefill: 'dateToday', half: true }),
    timeField('timeIn', 'Time In', { prefill: 'timeNow', half: true }),
    num('mileageIn', 'Mileage In', { half: true }),
    fuelField('petrolLvlIn', 'Petrol Level In'),
    evField('evLvlIn', 'EV Level In'),
    sel('cashcard', 'Cashcard', YES_NO),
    textarea('belongings', "Customer's Belongings / Others"),
    textarea('remarksIn', 'Remarks (Check-In)'),
    checkbox('personalReminder', 'Customer reminded to remove all personal belongings'),
    text('checkInBy', 'Check In By', { prefill: 'ccrName' }),
    dateField('dateOut', 'Date Out', { half: true }),
    timeField('timeOut', 'Time Out', { half: true }),
    num('mileageOut', 'Mileage Out', { half: true }),
    fuelField('fuelLvlOut', 'Fuel Level Out'),
    evField('evLvlOut', 'EV Level Out'),
    textarea('belongingsOut', "Customer's Belongings (Check-Out)"),
    textarea('remarksOut', 'Remarks (Check-Out)'),
    text('checkOutBy', 'Check Out By'),
  ],
  acknowledgement: SWOP_ACK,
  signatures: [
    {
      key: 'cust-veh-signature',
      label: 'Customer Signature (Customer Vehicle)',
      signer: 'CUSTOMER',
      required: true,
    },
  ],
});

/** Form 2 — the replacement vehicle: released first, returned later. */
const replacementVehicleSection = (): VoucherSection => ({
  key: 'replacement-vehicle',
  title: 'Form 2 — Replacement Vehicle',
  condition: { role: 'CHECK_OUT', vehicle: 'REPLACEMENT' },
  fields: [
    text('model', 'Model', { prefill: 'vehicleModel' }),
    text('regNo', 'Reg No.', { prefill: 'vehicleNumber' }),
    dateField('dateOut', 'Date Out', { prefill: 'dateToday', half: true }),
    timeField('timeOut', 'Time Out', { prefill: 'timeNow', half: true }),
    num('mileageOut', 'Mileage Out', { half: true }),
    fuelField('fuelLvlOut', 'Fuel Level Out'),
    evField('evLvlOut', 'EV Level Out'),
    sel('cashcard', 'Cashcard', YES_NO),
    textarea('belongings', "Customer's Belongings / Others"),
    textarea('remarksOut', 'Remarks (Check-Out)'),
    checkbox('personalReminder', 'Customer reminded to remove all personal belongings'),
    text('checkOutBy', 'Check Out By', { prefill: 'ccrName' }),
    dateField('dateIn', 'Date In', { half: true }),
    timeField('timeIn', 'Time In', { half: true }),
    num('mileageIn', 'Mileage In', { half: true }),
    fuelField('petrolLvlIn', 'Petrol Level In'),
    evField('evLvlIn', 'EV Level In'),
    textarea('belongingsIn', "Customer's Belongings (Check-In)"),
    textarea('remarksIn', 'Remarks (Check-In)'),
    text('checkInBy', 'Check In By'),
  ],
  acknowledgement: SWOP_ACK,
  signatures: [
    {
      key: 'repl-veh-signature',
      label: 'Customer Signature (Replacement Vehicle)',
      signer: 'CUSTOMER',
      required: true,
    },
  ],
});

const swopTemplate = (
  id: VoucherTypeId,
  shortTitle: string,
  vehicleClass: VehicleClass,
): VoucherTemplate => ({
  id,
  title: 'Vehicle Exchange Form (SWOP)',
  shortTitle,
  category: 'EXCHANGE',
  vehicleClass,
  footnotes: [...RENTAL_FOOTNOTES, FOOTNOTE_FAIR_WEAR],
  sections: [swopHeaderSection(), customerVehicleSection(), replacementVehicleSection()],
});

/* ── CCE final checklist / QC ──────────────────────────────────────────── */

const cceVehicleSection = (vehicleClass: VehicleClass): VoucherSection => ({
  key: 'vehicle',
  title: 'Vehicle / QC',
  condition: { role: 'CHECKLIST', vehicle: 'PRIMARY' },
  fields: [
    text('companyName', 'Company Name', { prefill: 'company' }),
    text('vehicleNo', 'Vehicle No.', { prefill: 'vehicleNumber', required: true }),
    text('makeModel', 'Make / Model', { prefill: 'vehicleModel' }),
    text('iuNo', 'IU No.'),
    dateField('date', 'Date', { prefill: 'dateToday', half: true }),
    timeField('time', 'Time', { prefill: 'timeNow', half: true }),
    num('mileage', 'Mileage', { half: true }),
    qtyField('masterKeys', 'No. of Master Key(s) Given'),
    qtyField('serviceKeys', 'No. of Service Key(s) Given'),
    qtyField('digitalCardKeys', 'No. of Digital Card Key'),
    sel('spareTyre', 'Spare Tyre', NA_YES_MISSING),
    sel('runFlat', 'Run Flat', YES_NO),
    sel('doughnut', 'Doughnut', NA_YES_MISSING),
    text('sizeFront', 'Size Front', { half: true }),
    text('sizeRear', 'Size Rear', { half: true }),
    sel('carJack', 'Car Jack', NA_YES_MISSING),
    sel('wrench', 'Wrench', NA_YES_MISSING),
    sel('tools', 'Tools', NA_YES_MISSING),
    sel('patchKit', 'Patch Kit', NA_YES_MISSING),
    sel('breakdownSign', 'Breakdown Sign', NA_YES_MISSING),
    sel(
      'mudguard',
      'MudGuard',
      vehicleClass === 'PASSENGER' ? NA_YES_MISSING : ['YES', 'MISSING'],
    ),
    sel('badSmell', 'Bad / Cigarette / Chemical Smell', YES_NO),
    sel('cleanliness', 'Cleanliness', YES_NO),
    sel('multimedia', 'In Car Multi Media / Radio & Player', YES_NO),
    sel('inCarCamera', 'In Car Camera', ['FRONT ONLY', 'F/R', 'DAMAGE', 'NO']),
    sel('fogLamps', 'Fog Lamps', YES_NO),
    sel('sideMirror', 'Side Mirror Condition / Damage Cover', OK_DAMAGE),
    sel('wheelCap', 'Wheel Cap', YES_NO),
    sel('forwardSensor', 'Forward Sensor', YES_NO),
    sel('reverseSensor', 'Reverse Sensor', YES_NO),
    sel('livery', 'Livery / Sticker', ['NOT INSTALLED', 'NEED REMOVE']),
    sel('carTrack', 'Car Track / VETA / Blinker', ['NOT INSTALLED', 'NEED REMOVE']),
    fuelField('fuel', 'Fuel'),
    evField('evBattery', 'EV Battery'),
    text('tyreYearFL', 'Tyre Year — Front Left', { half: true }),
    text('tyreSizeFL', 'Tyre Size — Front Left', { half: true }),
    text('tyreYearFR', 'Tyre Year — Front Right', { half: true }),
    text('tyreSizeFR', 'Tyre Size — Front Right', { half: true }),
    text('tyreYearRL', 'Tyre Year — Rear Left', { half: true }),
    text('tyreSizeRL', 'Tyre Size — Rear Left', { half: true }),
    text('tyreYearRR', 'Tyre Year — Rear Right', { half: true }),
    text('tyreSizeRR', 'Tyre Size — Rear Right', { half: true }),
    text('nextSvc', 'Next Service Date / Mileage'),
    textarea('remarks', 'Remarks'),
    sel('billDamages', 'Bill Damages (Admin)', YES_NO),
    sel('billPetrol', 'Bill Petrol (Admin)', YES_NO),
    sel('serviceNeeded', 'Service Needed (Asset)', YES_NO),
    sel('parkedZone', 'Parked Zone', ['SPOTTI', 'HQ']),
  ],
  signatures: [],
});

const cceInteriorSection = (vehicleClass: VehicleClass): VoucherSection => {
  const fields: VoucherField[] = [
    sel('floorMat', 'All Floor Mat', ['OK', 'TORN', 'DIRTY', 'MISSING']),
    sel('dashboard', 'Dashboard', OK_CRACK_SCRATCHES_STAIN),
    sel('gearKnob', 'Gear Knob', ['OK', 'MISSING', 'DAMAGE', 'SCRATCHES']),
    sel('airconDuct', 'Aircon Duct', OK_BROKEN),
    sel('seatLever', 'Seat Lever / Adjustment', OK_BROKEN),
    sel('gloveCompartment', 'Glove Compartment', ['OK', 'BROKEN', 'MISSING']),
    sel('doorTrimboard', 'Door Trimboard', OK_CRACK_SCRATCHES_STAIN),
    sel('sunVisor', 'Sun Visor', ['OK', 'TORN', 'DIRTY', 'MISSING']),
    sel('leatherSeat', 'Leather Seat', OK_TORN_STAIN),
    sel('steeringLeather', 'Steering Leather', OK_TORN_STAIN),
    sel('rearViewMirror', 'Rear View Mirror', ['OK', 'DAMAGE', 'DROPPING']),
    sel('seatBeltBuckle', 'Seat Belt / Buckle', ['OK', 'BROKEN', 'MISSING']),
    sel('reverseCamera', 'Reverse Camera', ['OK', 'DAMAGE', 'NOT WORKING']),
    sel('rearCargoFloorboard', 'Rear Cargo Floorboard', ['OK', 'NA', 'DAMAGE', 'STAIN']),
    sel('rearCargoSidePanel', 'Rear Cargo Side Panel', ['OK', 'NA', 'DAMAGE', 'CORRODED']),
    sel('corrosiveParts', 'Corrosive Parts', ['OK', 'CORROSIVE', 'DAMAGE', 'SCRATCHES']),
    sel('doorLockHandle', 'Door Lock / Handle', ['OK', 'NOT WORKING', 'DAMAGE']),
    sel('cleanlinessInterior', 'Cleanliness', ['OK', 'PESTS', 'DIRTY', 'PET FUR']),
    sel('aircon', 'Aircon', ['OK', 'NOT COLD']),
    sel('sideMirrorMotor', 'Side Mirror Motor', ['OK', 'DAMAGE', 'NOT WORKING']),
    sel('doorSteeringSwitch', 'Door / Steering Switch', ['OK', 'DAMAGE', 'NOT WORKING']),
    sel('sdCard', 'SD Card', ['OK', 'NA', 'MISSING', 'NOT WORKING']),
    sel('wiperSpray', 'Wiper / Spray', ['OK', 'DIRTY', 'NOT WORKING']),
    sel('speaker', 'Speaker', ['OK', 'NO SOUND', 'BUZZING']),
    sel('powerWindow', 'Power Window', ['OK', 'NOT WORKING']),
    sel('roofBoard', 'Roof Board', OK_TORN_STAIN),
    sel('lighting', 'Lighting', ['OK', 'DAMAGE', 'MODIFIED', 'NO LIGHT']),
    sel('airconPanelLeft', 'Left Aircon Panels', OK_DAMAGE),
    sel('airconPanelCentral', 'Central Aircon Panels', OK_DAMAGE),
    sel('airconPanelRight', 'Right Aircon Panels', OK_DAMAGE),
  ];
  if (vehicleClass === 'PASSENGER') {
    fields.push(sel('airconPanelRear', 'Rear Aircon Panels', OK_DAMAGE));
  }
  fields.push(
    textarea('interiorRemarks', 'Remarks / Any Billing Required?'),
    sel('billDamagesInterior', 'Bill Damages (Admin)', YES_NO),
  );
  return {
    key: 'interior',
    title: 'Interior / CCE Checks',
    fields,
    signatures: [
      { key: 'cce-signature', label: 'Last Check By (CCE)', signer: 'STAFF', required: true },
    ],
  };
};

const cceTemplate = (
  id: VoucherTypeId,
  title: string,
  shortTitle: string,
  vehicleClass: VehicleClass,
): VoucherTemplate => ({
  id,
  title,
  shortTitle,
  category: 'CHECKLIST',
  vehicleClass,
  footnotes: [],
  sections: [cceVehicleSection(vehicleClass), cceInteriorSection(vehicleClass)],
});

/* ── Spare key undertaking ─────────────────────────────────────────────── */

const spareKeyTemplate = (): VoucherTemplate => ({
  id: 'spare-key-undertaking',
  title: 'Request for Vehicle Additional Key',
  shortTitle: 'Spare Key Undertaking',
  category: 'UNDERTAKING',
  vehicleClass: null,
  footnotes: [],
  sections: [
    {
      key: 'undertaking',
      title: 'Undertaking',
      fields: [
        text('vehicleNumber', 'Vehicle Number', { prefill: 'vehicleNumber', required: true }),
        dateField('issueDate', 'Issue Date', { prefill: 'dateToday', required: true }),
        text('ccrName', 'CCR Name', { prefill: 'ccrName', required: true }),
        text('hirerName', 'Hirer Name', { prefill: 'hirerName', required: true }),
        dateField('dateReceived', 'Date Received', { prefill: 'dateToday' }),
      ],
      acknowledgement: SPARE_KEY_ACK,
      signatures: [
        { key: 'hirer-signature', label: 'Hirer Signature', signer: 'CUSTOMER', required: true },
      ],
    },
  ],
});

/* ── The registry ──────────────────────────────────────────────────────── */

export const VOUCHER_TEMPLATES: readonly VoucherTemplate[] = [
  rentalTemplate({
    id: 'ccr-st-rental-commercial',
    title: 'Short Term Commercial Vehicle Rental Voucher',
    shortTitle: 'ST Rental · Commercial',
    vehicleClass: 'COMMERCIAL',
    exterior: () => stExteriorFields('COMMERCIAL'),
    interior: () => stInteriorFields('COMMERCIAL'),
  }),
  rentalTemplate({
    id: 'ccr-st-rental-passenger',
    title: 'Short Term Passenger Vehicle Rental Voucher',
    shortTitle: 'ST Rental · Passenger',
    vehicleClass: 'PASSENGER',
    exterior: () => stExteriorFields('PASSENGER'),
    interior: () => stInteriorFields('PASSENGER'),
  }),
  rentalTemplate({
    id: 'ccr-lt-rental-commercial',
    title: 'Long Term Commercial Vehicle Rental Voucher',
    shortTitle: 'LT Rental · Commercial',
    vehicleClass: 'COMMERCIAL',
    exterior: ltExteriorFields,
    interior: ltInteriorFields,
  }),
  rentalTemplate({
    id: 'ccr-lt-rental-passenger',
    title: 'Long Term Passenger Vehicle Rental Voucher',
    shortTitle: 'LT Rental · Passenger',
    vehicleClass: 'PASSENGER',
    exterior: ltExteriorFields,
    interior: ltInteriorFields,
  }),
  swopTemplate('swop-commercial', 'SWOP / Exchange · Commercial', 'COMMERCIAL'),
  swopTemplate('swop-passenger', 'SWOP / Exchange · Passenger', 'PASSENGER'),
  spareKeyTemplate(),
  cceTemplate(
    'cce-checklist-van',
    'Final Vehicle Checklist In / QC Form (Van)',
    'CCE Final Checklist · Van',
    'COMMERCIAL',
  ),
  cceTemplate(
    'cce-checklist-passenger',
    'Final Vehicle Checklist In / QC Form (Passenger)',
    'CCE Final Checklist · Passenger',
    'PASSENGER',
  ),
];

const TEMPLATES_BY_ID = new Map<VoucherTypeId, VoucherTemplate>(
  VOUCHER_TEMPLATES.map((template) => [template.id, template]),
);

export function getVoucherTemplate(id: VoucherTypeId): VoucherTemplate {
  const template = TEMPLATES_BY_ID.get(id);
  if (!template) {
    throw new Error(`Unknown voucher template: ${id}`);
  }
  return template;
}

/* ── Damage billing additions (spec 2026-10-26 §4) ─────────────────────── */

export const WARNING_LIGHTS_FIELD_KEY = 'warningLights';
export const WARNING_LIGHTS_ON = 'ON';

/**
 * Close-rental question. "ON" needs a note (which lights) before the leg is
 * signed — enforced by the mobile sign gate; there is no photo field kind, so
 * the photo is the walk-around Dashboard shot (or a mark photo).
 */
const warningLightsField = (): VoucherField =>
  selD(WARNING_LIGHTS_FIELD_KEY, 'Warning Lights on Dashboard', ['NONE', WARNING_LIGHTS_ON], 'Which lights');

/**
 * The template as damage billing sees it: with `enabled`, a rental's Close
 * leg gains the warning-lights question (appended, so existing keys and
 * order are untouched). Off → the very same object. VOUCHER_TEMPLATES itself
 * never changes; issued PDFs are stored files and are never re-rendered.
 */
export function withDamageBillingFields(template: VoucherTemplate, enabled: boolean): VoucherTemplate {
  if (!enabled || template.category !== 'RENTAL') return template;
  return {
    ...template,
    sections: template.sections.map((s) =>
      s.key === 'close' && !s.fields.some((f) => f.key === WARNING_LIGHTS_FIELD_KEY)
        ? { ...s, fields: [...s.fields, warningLightsField()] }
        : s,
    ),
  };
}

/** Form-data key for a field value: `${sectionKey}.${fieldKey}`. */
export function voucherFieldValueKey(sectionKey: string, fieldKey: string): string {
  return `${sectionKey}.${fieldKey}`;
}
