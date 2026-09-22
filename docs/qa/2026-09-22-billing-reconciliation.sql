-- Read-only pre/post-deployment reconciliation. Run only against an approved
-- environment; this file has not been executed by the remediation agent.
-- Retry submission in the bill drawer for each returned legacy orphan.
SELECT b.id, b.bill_ref, b.customer_code, b.submitted_at
FROM fc_customer_bills b
WHERE b.status = 'SUBMITTED'
  AND NOT EXISTS (
    SELECT 1 FROM fc_workflow_instances i
    WHERE i.object_type = 'CUSTOMER_BILL'
      AND i.object_id = CONVERT(nvarchar(100), b.id)
      AND i.status = 'pending'
  );

-- Existing duplicate reservations need financial review; do not auto-delete
-- already-approved or billed documents. New creates/attachments reject these.
SELECT l.claim_id, COUNT(DISTINCT b.id) AS active_bill_count
FROM fc_customer_bill_lines l
JOIN fc_customer_bills b ON b.id = l.bill_id
WHERE l.claim_id IS NOT NULL AND b.status NOT IN ('REJECTED', 'CANCELLED')
GROUP BY l.claim_id
HAVING COUNT(DISTINCT b.id) > 1;

SELECT l.charge_id, COUNT(DISTINCT b.id) AS active_bill_count
FROM fc_customer_bill_lines l
JOIN fc_customer_bills b ON b.id = l.bill_id
WHERE l.charge_id IS NOT NULL AND b.status NOT IN ('REJECTED', 'CANCELLED')
GROUP BY l.charge_id
HAVING COUNT(DISTINCT b.id) > 1;
