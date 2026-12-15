/**
 * Service Breakdown Form — what an SRT signs when a recovery ends Fixed on
 * site or Outsourced (spec 2026-11-30). Follows Goldbell's paper form: what
 * broke, the customer's vehicle, the response (times, action, replacement),
 * then Done by (staff) and Acknowledged by (customer). No damage drawing.
 *
 * Opened from the recovery job only (JOB_ONLY_VOUCHER_TYPES), one template
 * for every vehicle class.
 *
 * Client-safe module: pure data, no DB/server imports.
 */

import {
  dateField,
  selectDetailField,
  selectField,
  textareaField,
  textField,
  timeField,
} from './rows';
import type { VoucherField, VoucherTemplate } from './types';

export const SERVICE_BREAKDOWN_TYPE = 'service-breakdown' as const;

export const BREAKDOWN_NATURES: readonly string[] = [
  'Tyre punctured',
  'Tyre damaged',
  'Accident',
  'AdBlue',
  'Wiper',
  'Towing (outsource)',
  'Tyre / battery (outsource)',
  'Others',
];

export const BREAKDOWN_ACTIONS: readonly string[] = ['Fixed on site', 'Swap vehicle', 'Towed to workshop', 'Others'];

const mileageField = (): VoucherField => ({
  key: 'mileage',
  label: 'Mileage (km)',
  kind: 'number',
  prefill: 'currentMileage',
  half: true,
});

export const SERVICE_BREAKDOWN_TEMPLATE: VoucherTemplate = {
  id: SERVICE_BREAKDOWN_TYPE,
  title: 'Service Breakdown Form',
  shortTitle: 'Service breakdown',
  category: 'BREAKDOWN',
  vehicleClass: null,
  legs: 'sequential',
  footnotes: [],
  screenFootnotes: [],
  sections: [
    {
      key: 'breakdown',
      title: 'Breakdown',
      fields: [
        dateField('activationDate', 'Activation date', { prefill: 'dispatchDate', required: true, half: true }),
        timeField('activationTime', 'Activation time', { prefill: 'dispatchTime', required: true, half: true }),
        selectDetailField('nature', 'Nature of breakdown', BREAKDOWN_NATURES, 'Please state', {
          flagged: ['Others'],
          detailOn: 'flagged',
          required: true,
        }),
        textareaField('details', 'Breakdown details'),
        textField('location', 'Breakdown location', { prefill: 'address', required: true }),
      ],
      signatures: [],
    },
    {
      key: 'vehicle',
      title: 'Customer & vehicle',
      fields: [
        textField('vehicleNo', 'Vehicle no. (user)', { prefill: 'vehicleNumber', required: true, half: true }),
        textField('model', 'Model', { prefill: 'vehicleModel' }),
        mileageField(),
        textField('customerName', 'Customer name', { prefill: 'userName', required: true }),
        textField('contact', 'Contact number', { prefill: 'contactNumber', half: true }),
        textField('agreementNo', 'Agreement no.', { prefill: 'agreementNo', half: true }),
      ],
      signatures: [],
    },
    {
      key: 'response',
      title: 'Response',
      fields: [
        timeField('arrivedTime', 'Arrived on site', { prefill: 'arrivedTime', required: true, half: true }),
        timeField('completedTime', 'Completed', { prefill: 'timeNow', required: true, half: true }),
        selectField('actionTaken', 'Action taken', BREAKDOWN_ACTIONS, { prefill: 'actionTaken', required: true }),
        textField('actionDetails', 'Action details', { prefill: 'actionDetails' }),
        textField('replacementNo', 'Vehicle no. (replacement)', { prefill: 'replacementVehicle', half: true }),
        textField('replacementModel', 'Make & model', { prefill: 'replacementModel', half: true }),
      ],
      signatures: [],
    },
    {
      key: 'signoff',
      title: 'Sign-off',
      fields: [textField('staffName', 'Staff name', { prefill: 'ccrName', required: true })],
      signatures: [
        { key: 'breakdown-staff', label: 'Done by', signer: 'STAFF', required: true },
        { key: 'breakdown-customer', label: 'Acknowledged by', signer: 'CUSTOMER', required: true },
      ],
    },
  ],
};
