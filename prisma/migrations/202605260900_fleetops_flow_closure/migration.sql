-- FleetOps Flow Closure: CallIntake + TowVendor + TowDispatch + Voucher + CustomerCharge + CceFollowUp
-- Plus jobs ALTER for self-collect / open-rental handoff / sales exec assignment

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'fc_call_intakes')
BEGIN
    CREATE TABLE fc_call_intakes (
        id NVARCHAR(100) NOT NULL PRIMARY KEY,
        received_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        cce_user_id INT NOT NULL,
        customer_code NVARCHAR(50) NULL,
        customer_name NVARCHAR(255) NULL,
        customer_phone NVARCHAR(50) NULL,
        vehicle_id NVARCHAR(100) NULL,
        classification NVARCHAR(32) NULL,
        urgency NVARCHAR(32) NULL,
        summary NVARCHAR(1000) NULL,
        outcome_job_id NVARCHAR(100) NULL,
        outcome_breakdown_id NVARCHAR(100) NULL,
        status NVARCHAR(32) NOT NULL DEFAULT 'OPEN',
        closed_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT fk_fc_call_intakes_cce FOREIGN KEY (cce_user_id) REFERENCES users(id)
    );

    CREATE INDEX idx_fc_call_intakes_status_time
        ON fc_call_intakes(status, received_at);

    CREATE INDEX idx_fc_call_intakes_cce
        ON fc_call_intakes(cce_user_id, received_at);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'fc_tow_vendors')
BEGIN
    CREATE TABLE fc_tow_vendors (
        id NVARCHAR(100) NOT NULL PRIMARY KEY,
        name NVARCHAR(255) NOT NULL UNIQUE,
        phone NVARCHAR(50) NULL,
        email NVARCHAR(255) NULL,
        coverage_area NVARCHAR(500) NULL,
        rate_notes NVARCHAR(1000) NULL,
        active BIT NOT NULL DEFAULT 1,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'fc_tow_dispatches')
BEGIN
    CREATE TABLE fc_tow_dispatches (
        id NVARCHAR(100) NOT NULL PRIMARY KEY,
        breakdown_id NVARCHAR(100) NOT NULL,
        vendor_id NVARCHAR(100) NOT NULL,
        requested_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        arrived_at DATETIME2 NULL,
        completed_at DATETIME2 NULL,
        status NVARCHAR(32) NOT NULL DEFAULT 'REQUESTED',
        cost_amount DECIMAL(12,2) NULL,
        destination NVARCHAR(255) NULL,
        requested_by_user_id INT NOT NULL,
        notes NVARCHAR(1000) NULL,
        CONSTRAINT fk_fc_tow_dispatches_vendor FOREIGN KEY (vendor_id) REFERENCES fc_tow_vendors(id),
        CONSTRAINT fk_fc_tow_dispatches_requester FOREIGN KEY (requested_by_user_id) REFERENCES users(id)
    );

    CREATE INDEX idx_fc_tow_dispatches_breakdown
        ON fc_tow_dispatches(breakdown_id);

    CREATE INDEX idx_fc_tow_dispatches_vendor_status
        ON fc_tow_dispatches(vendor_id, status);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'fc_vouchers')
BEGIN
    CREATE TABLE fc_vouchers (
        id NVARCHAR(100) NOT NULL PRIMARY KEY,
        voucher_ref NVARCHAR(50) NOT NULL UNIQUE,
        type NVARCHAR(32) NOT NULL,
        status NVARCHAR(32) NOT NULL DEFAULT 'ISSUED',
        breakdown_id NVARCHAR(100) NULL,
        job_id NVARCHAR(100) NULL,
        customer_code NVARCHAR(50) NULL,
        customer_name NVARCHAR(255) NULL,
        vehicle_id NVARCHAR(100) NULL,
        amount DECIMAL(12,2) NULL,
        valid_until DATETIME2 NULL,
        issued_by_user_id INT NOT NULL,
        issued_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        sent_at DATETIME2 NULL,
        redeemed_at DATETIME2 NULL,
        pdf_url NVARCHAR(500) NULL,
        notes NVARCHAR(1000) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT fk_fc_vouchers_issuer FOREIGN KEY (issued_by_user_id) REFERENCES users(id)
    );

    CREATE INDEX idx_fc_vouchers_type_status
        ON fc_vouchers(type, status);

    CREATE INDEX idx_fc_vouchers_breakdown
        ON fc_vouchers(breakdown_id);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'fc_customer_charges')
BEGIN
    CREATE TABLE fc_customer_charges (
        id NVARCHAR(100) NOT NULL PRIMARY KEY,
        charge_ref NVARCHAR(50) NOT NULL UNIQUE,
        source_type NVARCHAR(32) NOT NULL,
        breakdown_id NVARCHAR(100) NULL,
        job_id NVARCHAR(100) NULL,
        quotation_id INT NULL,
        customer_code NVARCHAR(50) NOT NULL,
        customer_name NVARCHAR(255) NOT NULL,
        vehicle_id NVARCHAR(100) NULL,
        category NVARCHAR(50) NOT NULL,
        amount DECIMAL(12,2) NOT NULL,
        tax_amount DECIMAL(12,2) NULL,
        status NVARCHAR(32) NOT NULL DEFAULT 'DRAFT',
        description NVARCHAR(1000) NULL,
        created_by_user_id INT NOT NULL,
        approved_by_user_id INT NULL,
        sent_at DATETIME2 NULL,
        paid_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT fk_fc_customer_charges_creator FOREIGN KEY (created_by_user_id) REFERENCES users(id)
    );

    CREATE INDEX idx_fc_customer_charges_status
        ON fc_customer_charges(status, created_at);

    CREATE INDEX idx_fc_customer_charges_customer
        ON fc_customer_charges(customer_code);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'fc_cce_followups')
BEGIN
    CREATE TABLE fc_cce_followups (
        id NVARCHAR(100) NOT NULL PRIMARY KEY,
        cce_user_id INT NOT NULL,
        job_id NVARCHAR(100) NULL,
        breakdown_id NVARCHAR(100) NULL,
        customer_code NVARCHAR(50) NULL,
        reason NVARCHAR(64) NOT NULL,
        due_at DATETIME2 NOT NULL,
        status NVARCHAR(32) NOT NULL DEFAULT 'OPEN',
        closed_at DATETIME2 NULL,
        notes NVARCHAR(1000) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT fk_fc_cce_followups_cce FOREIGN KEY (cce_user_id) REFERENCES users(id)
    );

    CREATE INDEX idx_fc_cce_followups_owner_due
        ON fc_cce_followups(cce_user_id, status, due_at);
END;

-- jobs ALTER: self-collect + open-rental handoff + sales exec assignment
IF COL_LENGTH('jobs', 'is_self_collect') IS NULL
    ALTER TABLE jobs ADD is_self_collect BIT NOT NULL DEFAULT 0;

IF COL_LENGTH('jobs', 'self_collect_ready_at') IS NULL
    ALTER TABLE jobs ADD self_collect_ready_at DATETIME2 NULL;

IF COL_LENGTH('jobs', 'self_collected_at') IS NULL
    ALTER TABLE jobs ADD self_collected_at DATETIME2 NULL;

IF COL_LENGTH('jobs', 'assigned_sales_exec_id') IS NULL
    ALTER TABLE jobs ADD assigned_sales_exec_id INT NULL;

IF COL_LENGTH('jobs', 'open_rental_accepted_at') IS NULL
    ALTER TABLE jobs ADD open_rental_accepted_at DATETIME2 NULL;
