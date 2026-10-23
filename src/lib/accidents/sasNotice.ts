/**
 * The GIA SAS (vJun2022) "Important notice", PDPA consent and declaration,
 * reproduced verbatim (spec 2026-10-23 §2.2): the driver signs against these
 * words on the phone and they print unchanged on the PDF. Do not edit the
 * wording; only the GIA can.
 */
export const SAS_FORM_VERSION = 'vJun2022';

export const SAS_IMPORTANT_NOTICE: readonly string[] = [
  'Please report correctly the details of the accident to speed up the claims process.',
  'This Form must be completed by the Policyholder and/or the Actual Driver.',
  'Information provided must be as truthful and accurate as possible. Any wilful misrepresentation or withholding of material facts may allow insurance companies to repudiate policy liability.',
  'The issue and acceptance of this Form by insurance companies is not an admission of policy liability on the part of the insurance companies.',
  'Any false reporting may be referred to the Traffic Police Department for investigation.',
  'This report will be forwarded by the insurers to the GIA Records Management Centre established by the General Insurance Association of Singapore (GIA) for archiving and that copies of this report will for a fee be made available upon application by interested parties.',
  'By the lodgement of this report to the insurers, you hereby consent to the archiving of this report at the centre and to copies of the report being made available aforesaid.',
];

export const SAS_PDPA_TITLE = 'Consent under the Personal Data Protection Act (PDPA)';

export const SAS_PDPA_LEAD = 'I understand, acknowledge, agree and consent that:';

export const SAS_PDPA_CLAUSE_A =
  '(a) My insurer, my workshop and the General Insurance Association of Singapore (“GIA”) may/are permitted to collect, use, disclose and/or process my personal data/personal information set out in this [form] and any other personal information provided by me or possessed by my insurer (collectively the “Personal Information”) and disclose and transfer such Personal Information to all insurer(s) who have insured vehicle(s) involved in this accident (all insurer(s) who have insured vehicle(s) involved in this accident shall be collectively referred to as the “Insurers”), the Insurers’ lawyers/law firms, the Monetary Authority of Singapore and any relevant government agency/authority (such as the police), for the purpose(s) of:';

export const SAS_PDPA_PURPOSES: readonly string[] = [
  '(i) processing, handling and/or dealing with my claims including the settlement of the claims and any necessary investigations relating to the claims;',
  '(ii) investigating the accident and/or my claims;',
  '(iii) carrying out and/or dealing with my instructions or responding to any enquiries by me;',
  '(iv) administering my claims (including the mailing of correspondence, statements, invoices, reports or notices to me, which could involve disclosure of certain personal data about me to bring about delivery of the same as well as on the external cover of envelopes/mail packages); and/or',
  '(v) complying with applicable law in administering, processing, handling and/or dealing with my claims.',
];

export const SAS_PDPA_PURPOSES_TAIL = '(collectively the “Purposes”)';

export const SAS_PDPA_CLAUSES_BC: readonly string[] = [
  '(b) all insurer(s) who have insured vehicle(s) involved in this accident and the Insurers’ lawyers/law firms, may/are permitted to collect, use, disclose and/or process my Personal Information for one or more of the above Purposes; and',
  '(c) my Personal Information may/can be disclosed by any of the Insurers and/or GIA to their third-party service providers or agents (including their lawyers/law firms), which may be sited outside of Singapore, for one or more of the above Purposes.',
];

export const SAS_DECLARATION = 'I/We declare the foregoing particulars are true in every respect.';

/** Every paragraph of the notice in reading order (numbered 1–8 as on the paper form). */
export function sasNoticeParagraphs(): string[] {
  return [
    ...SAS_IMPORTANT_NOTICE.map((p, i) => `${i + 1}. ${p}`),
    `8. ${SAS_PDPA_TITLE}`,
    SAS_PDPA_LEAD,
    SAS_PDPA_CLAUSE_A,
    ...SAS_PDPA_PURPOSES,
    SAS_PDPA_PURPOSES_TAIL,
    ...SAS_PDPA_CLAUSES_BC,
  ];
}
