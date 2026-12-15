-- ============================================================
-- Freehand Shipment Tracking — checklist from booking to sailing
--   TBL_FH_SHIPMENTS : one row per booking (header / shipment data)
--   TBL_FH_CHECKLIST : one row per checkpoint per shipment (16 rows,
--                      keys in lib/constants/freehand.ts FH_ITEMS)
--
-- Run on BOTH databases (safe to re-run):
--   npx tsx scripts/run-sql-file.ts --company=manilal --file=scripts/freehand-schema.sql
--   npx tsx scripts/run-sql-file.ts --company=links   --file=scripts/freehand-schema.sql
-- ============================================================

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name = 'TBL_FH_SHIPMENTS' AND xtype = 'U')
BEGIN
  CREATE TABLE [dbo].[TBL_FH_SHIPMENTS] (
    ID                INT            IDENTITY(1,1) NOT NULL,
    SHIPMENT_STATUS   VARCHAR(12)    NOT NULL CONSTRAINT DF_FHS_STATUS DEFAULT 'ONGOING', -- ONGOING | COMPLETED | CANCELLED
    ENQ_ID            INT            NULL,      -- TBL_ADMIN_SALESENQUIRY.PK_ID (optional link)
    ENQ_REF_NO        VARCHAR(50)    NULL,
    JOB_NO            VARCHAR(50)    NULL,
    SHIPPER           VARCHAR(200)   NULL,
    CONSIGNEE         VARCHAR(200)   NULL,
    SALES_PERSON      VARCHAR(50)    NULL,
    BRANCH            VARCHAR(20)    NULL,
    -- 1. Booking & initial shipment details
    SHIPPING_LINE     VARCHAR(100)   NULL,
    BOOKING_NO        VARCHAR(50)    NOT NULL,
    VESSEL            VARCHAR(100)   NULL,
    VOYAGE            VARCHAR(30)    NULL,
    ETD               VARCHAR(10)    NULL,      -- YYYY-MM-DD
    ETA               VARCHAR(10)    NULL,      -- YYYY-MM-DD
    POL               VARCHAR(100)   NULL,
    POD               VARCHAR(100)   NULL,
    CONTAINER_TYPE    VARCHAR(30)    NULL,
    CONTAINER_QTY     INT            NULL,
    -- 2. Empty container & stuffing
    CONTAINER_NOS     VARCHAR(500)   NULL,      -- comma / newline separated
    STUFFING_LOCATION VARCHAR(200)   NULL,
    -- 3. Documentation & customs
    SB_NO             VARCHAR(50)    NULL,      -- Shipping Bill number
    -- 4. VGM & container movement
    GATE_IN_AT        VARCHAR(10)    NULL,      -- PORT | CFS
    NOTES             VARCHAR(1000)  NULL,
    CREATED_BY        VARCHAR(100)   NULL,      -- Supabase user id
    CREATED_BY_NAME   VARCHAR(100)   NULL,
    CREATED_AT        DATETIME       NULL,
    UPDATED_AT        DATETIME       NULL,
    CONSTRAINT PK_TBL_FH_SHIPMENTS PRIMARY KEY CLUSTERED (ID ASC)
  )

  CREATE INDEX IX_FHS_STATUS     ON [dbo].[TBL_FH_SHIPMENTS] (SHIPMENT_STATUS, ID)
  CREATE INDEX IX_FHS_BOOKING    ON [dbo].[TBL_FH_SHIPMENTS] (BOOKING_NO)
  CREATE INDEX IX_FHS_CREATED_BY ON [dbo].[TBL_FH_SHIPMENTS] (CREATED_BY)
  CREATE INDEX IX_FHS_PERSON     ON [dbo].[TBL_FH_SHIPMENTS] (SALES_PERSON)
  CREATE INDEX IX_FHS_ETD        ON [dbo].[TBL_FH_SHIPMENTS] (ETD)

  PRINT 'TBL_FH_SHIPMENTS created.'
END
ELSE PRINT 'TBL_FH_SHIPMENTS already exists — skipping.'
GO

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name = 'TBL_FH_CHECKLIST' AND xtype = 'U')
BEGIN
  CREATE TABLE [dbo].[TBL_FH_CHECKLIST] (
    ID                INT            IDENTITY(1,1) NOT NULL,
    SHIPMENT_ID       INT            NOT NULL,
    ITEM_KEY          VARCHAR(30)    NOT NULL,  -- FH_ITEMS key, e.g. SI_SUBMISSION
    SORT_ORDER        INT            NOT NULL,
    STATUS            VARCHAR(12)    NOT NULL CONSTRAINT DF_FHC_STATUS DEFAULT 'PENDING', -- PENDING | IN_PROGRESS | COMPLETED | NA
    DONE_DATE         VARCHAR(10)    NULL,      -- YYYY-MM-DD, when the activity was completed
    DUE_AT            VARCHAR(16)    NULL,      -- 'YYYY-MM-DD HH:mm' IST — cut-off / deadline
    ASSIGNED_TO_ID    VARCHAR(100)   NULL,      -- Supabase user id of the responsible person
    ASSIGNED_TO_NAME  VARCHAR(100)   NULL,
    REMARKS           VARCHAR(1000)  NULL,
    UPDATED_BY        VARCHAR(100)   NULL,
    UPDATED_AT        DATETIME       NULL,
    CONSTRAINT PK_TBL_FH_CHECKLIST PRIMARY KEY CLUSTERED (ID ASC),
    CONSTRAINT FK_FHC_SHIPMENT FOREIGN KEY (SHIPMENT_ID)
      REFERENCES [dbo].[TBL_FH_SHIPMENTS] (ID) ON DELETE CASCADE,
    CONSTRAINT UQ_FHC_SHIPMENT_ITEM UNIQUE (SHIPMENT_ID, ITEM_KEY)
  )

  -- Reminder / overdue scans: open items ordered by deadline
  CREATE INDEX IX_FHC_STATUS_DUE ON [dbo].[TBL_FH_CHECKLIST] (STATUS, DUE_AT) INCLUDE (SHIPMENT_ID, ASSIGNED_TO_ID)
  CREATE INDEX IX_FHC_ASSIGNED   ON [dbo].[TBL_FH_CHECKLIST] (ASSIGNED_TO_ID)

  PRINT 'TBL_FH_CHECKLIST created.'
END
ELSE PRINT 'TBL_FH_CHECKLIST already exists — skipping.'
GO
