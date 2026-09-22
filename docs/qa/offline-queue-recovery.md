# Recovering older mobile offline captures

Queue entries created before owner binding have no verifiable owner. They remain in the device's `fleetops-offline` IndexedDB `queue` store. The Sync page reports their count but does not disclose their payloads, retry them, assign them to the current login, or delete them through Clear/Discard.

The operator should keep the same phone, app, and browser storage intact and contact office support. Reinstalling the app or clearing site storage may destroy the only copy.

Authorized support should preserve a complete device-local backup (including photo Blobs) before any repair, verify the original operator and job against office dispatch/claim records and the operator's evidence, and check whether the client report/claim/photo ID was already accepted on the server. Recover only records with independently established ownership, retaining their original client IDs and contents. Unknown ownership remains quarantined. Do not infer ownership from whoever happens to be logged in or batch-assign legacy records to that account.

This change does not perform a data repair or live database write. Recovery requires a separately reviewed, explicitly authorized repair for that device; ordinary operators are not given an ownership override.

New captures carry the JWT's mobile subject as `ownerId`. Their contents, retries and deletion are restricted to that owner. Stable form IDs, deterministic check-in/start/voucher queue IDs, and voucher draft mirrors are owner-namespaced. Signing back in as the original operator restores access to their retained queue. A same-ID collision is rejected without replacing the existing capture.
