// The stable-client-id scope of one voucher section's condition. SectionCondition
// mints the condition id under it before the server or a phone draft has one;
// anything else that must address the same condition (the pre-open action-item
// photos, the pre-open sign's queue scoping) reads the same scope, so every
// caller agrees on the id from the first render.
export const conditionClientIdScope = (voucherId: string | number, sectionKey: string): string =>
  `condition:${voucherId}:${sectionKey}`;
