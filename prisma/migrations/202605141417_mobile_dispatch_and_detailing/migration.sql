-- MobileDispatch + DetailingReport + DetailingReportPhoto

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'fc_mobile_dispatches')
BEGIN
    CREATE TABLE fc_mobile_dispatches (
        id NVARCHAR(100) NOT NULL PRIMARY KEY,
        case_type NVARCHAR(32) NOT NULL,
        case_id NVARCHAR(100) NOT NULL,
        mobile_user_id NVARCHAR(100) NOT NULL,
        status NVARCHAR(32) NOT NULL DEFAULT 'DISPATCHED',
        dispatched_by_user_id INT NULL,
        dispatched_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        acknowledged_at DATETIME2 NULL,
        completed_at DATETIME2 NULL,
        cancelled_at DATETIME2 NULL,
        notes NVARCHAR(1000) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT fk_mobile_dispatches_user FOREIGN KEY (mobile_user_id) REFERENCES mobile_users(id)
    );

    CREATE UNIQUE INDEX uq_mobile_dispatches_case_user
        ON fc_mobile_dispatches(case_type, case_id, mobile_user_id);

    CREATE INDEX idx_mobile_dispatches_user_status
        ON fc_mobile_dispatches(mobile_user_id, status);

    CREATE INDEX idx_mobile_dispatches_case
        ON fc_mobile_dispatches(case_type, case_id);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'detailing_reports')
BEGIN
    CREATE TABLE detailing_reports (
        id NVARCHAR(100) NOT NULL PRIMARY KEY,
        detailing_job_id NVARCHAR(100) NULL,
        mobile_user_id NVARCHAR(100) NOT NULL,

        detail_no NVARCHAR(100) NULL,
        vehicle_number NVARCHAR(50) NULL,
        vehicle_model NVARCHAR(255) NULL,
        address_of_detail NVARCHAR(500) NULL,
        purpose_of_detail NVARCHAR(255) NULL,
        job_pic NVARCHAR(255) NULL,
        replacement_vehicle NVARCHAR(50) NULL,
        replacement_vehicle_model NVARCHAR(255) NULL,

        detail_date DATE NULL,
        start_time NVARCHAR(10) NULL,
        time_slot NVARCHAR(20) NULL,

        reference NVARCHAR(255) NULL,
        user_name NVARCHAR(255) NULL,
        contact_number NVARCHAR(50) NULL,

        obu_number NVARCHAR(100) NULL,
        fuel_type NVARCHAR(50) NULL,
        company NVARCHAR(255) NULL,

        signature_url NVARCHAR(500) NULL,
        remarks NVARCHAR(2000) NULL,

        submitted_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        client_report_id NVARCHAR(100) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),

        CONSTRAINT fk_detailing_reports_user FOREIGN KEY (mobile_user_id) REFERENCES mobile_users(id)
    );

    CREATE INDEX idx_detailing_reports_job ON detailing_reports(detailing_job_id);
    CREATE INDEX idx_detailing_reports_user ON detailing_reports(mobile_user_id);
    CREATE INDEX idx_detailing_reports_submitted ON detailing_reports(submitted_at);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'detailing_report_photos')
BEGIN
    CREATE TABLE detailing_report_photos (
        id NVARCHAR(100) NOT NULL PRIMARY KEY,
        detailing_report_id NVARCHAR(100) NOT NULL,
        url NVARCHAR(500) NOT NULL,
        mime_type NVARCHAR(100) NULL,
        size_bytes INT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),

        CONSTRAINT fk_detailing_report_photos_report
            FOREIGN KEY (detailing_report_id) REFERENCES detailing_reports(id) ON DELETE CASCADE
    );

    CREATE INDEX idx_detailing_report_photos_report
        ON detailing_report_photos(detailing_report_id);
END;
