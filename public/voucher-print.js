// Print button on the exchange voucher (/api/vouchers/[id]). External so the
// strict CSP needs no inline event handler.
document.getElementById('voucher-print')?.addEventListener('click', () => window.print());
