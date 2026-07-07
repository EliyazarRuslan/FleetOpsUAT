-- Running detail number for Open Rental jobs dispatched to CCR/SRT (CRRTL#####).
IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE name = 'seq_crrtl_job_ref')
  CREATE SEQUENCE seq_crrtl_job_ref AS INT START WITH 1 INCREMENT BY 1;
