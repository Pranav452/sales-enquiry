-- ============================================================
-- Rate Promotions — custom rate sheets, email campaigns, tracking
-- Run on BOTH manilal and LinksDB20 databases
-- Compatible with SQL Server 2008 R2. Safe to run more than once.
-- Only creates new tables; no existing table is altered.
-- ============================================================

-- A customised rate sheet. ITEMS_JSON is a frozen copy of the liner rates:
-- FREIGHT_RATES rows are deleted once they expire, sheets must survive that.
IF OBJECT_ID('dbo.TBL_PROMO_SHEETS', 'U') IS NULL
BEGIN
  CREATE TABLE [dbo].[TBL_PROMO_SHEETS] (
    ID            INT IDENTITY(1,1) NOT NULL,
    TITLE         NVARCHAR(150)  NOT NULL,
    VALID_FROM    VARCHAR(10)    NULL,          -- YYYY-MM-DD
    VALID_TO      VARCHAR(10)    NULL,          -- YYYY-MM-DD
    ITEM_COUNT    INT            NOT NULL DEFAULT 0,
    SHEET_JSON    NVARCHAR(MAX)  NOT NULL,      -- includes buy rates and margin: internal only
    CREATED_BY    VARCHAR(100)   NOT NULL,      -- Supabase user ID
    CREATED_NAME  NVARCHAR(100)  NULL,
    CREATED_AT    DATETIME       NOT NULL DEFAULT GETUTCDATE(),
    UPDATED_AT    DATETIME       NOT NULL DEFAULT GETUTCDATE(),
    CONSTRAINT PK_TBL_PROMO_SHEETS PRIMARY KEY CLUSTERED (ID)
  )
  CREATE INDEX IX_PS_CREATED_BY ON [dbo].[TBL_PROMO_SHEETS] (CREATED_BY)
  PRINT 'TBL_PROMO_SHEETS created.'
END
GO

-- One round of emails, sent from the user's own mail app. The PDF is kept with it.
IF OBJECT_ID('dbo.TBL_PROMO_CAMPAIGNS', 'U') IS NULL
BEGIN
  CREATE TABLE [dbo].[TBL_PROMO_CAMPAIGNS] (
    ID              INT IDENTITY(1,1) NOT NULL,
    SHEET_ID        INT            NULL,
    SHEET_TITLE     NVARCHAR(150)  NOT NULL,
    VALID_TO        VARCHAR(10)    NULL,
    SUBJECT         NVARCHAR(250)  NOT NULL,
    BODY            NVARCHAR(MAX)  NOT NULL,
    FOLLOW_UP_DATE  VARCHAR(10)    NULL,
    SENDER_NAME     NVARCHAR(100)  NULL,
    SALES_PERSON    VARCHAR(15)    NULL,
    BRANCH          VARCHAR(10)    NULL,
    PDF_NAME        NVARCHAR(150)  NOT NULL,
    PDF_DATA        VARBINARY(MAX) NOT NULL,
    CREATED_BY      VARCHAR(100)   NOT NULL,
    CREATED_AT      DATETIME       NOT NULL DEFAULT GETUTCDATE(),
    CONSTRAINT PK_TBL_PROMO_CAMPAIGNS PRIMARY KEY CLUSTERED (ID)
  )
  CREATE INDEX IX_PC_CREATED_BY ON [dbo].[TBL_PROMO_CAMPAIGNS] (CREATED_BY)
  PRINT 'TBL_PROMO_CAMPAIGNS created.'
END
GO

-- STATUS: PENDING -> SENT when the email is opened in the user's mail app.
IF OBJECT_ID('dbo.TBL_PROMO_RECIPIENTS', 'U') IS NULL
BEGIN
  CREATE TABLE [dbo].[TBL_PROMO_RECIPIENTS] (
    ID              INT IDENTITY(1,1) NOT NULL,
    CAMPAIGN_ID     INT            NOT NULL,
    CLIENT_NAME     NVARCHAR(200)  NOT NULL,
    TITLE           VARCHAR(10)    NULL,
    CONTACT_PERSON  NVARCHAR(100)  NULL,
    EMAIL           VARCHAR(200)   NOT NULL,
    CONTACT_ID      INT            NULL,
    LEAD_ID         INT            NULL,
    STATUS          VARCHAR(10)    NOT NULL DEFAULT 'PENDING',
    SENT_AT         DATETIME       NULL,
    ACTIVITY_ID     INT            NULL,        -- TBL_CALLS_VISITS.ID
    CONSTRAINT PK_TBL_PROMO_RECIPIENTS PRIMARY KEY CLUSTERED (ID),
    CONSTRAINT FK_PR_CAMPAIGN FOREIGN KEY (CAMPAIGN_ID) REFERENCES [dbo].[TBL_PROMO_CAMPAIGNS] (ID),
    CONSTRAINT UX_PR_CAMPAIGN_EMAIL UNIQUE (CAMPAIGN_ID, EMAIL)
  )
  CREATE INDEX IX_PR_CONTACT ON [dbo].[TBL_PROMO_RECIPIENTS] (CONTACT_ID)
  CREATE INDEX IX_PR_LEAD    ON [dbo].[TBL_PROMO_RECIPIENTS] (LEAD_ID)
  CREATE INDEX IX_PR_EMAIL   ON [dbo].[TBL_PROMO_RECIPIENTS] (EMAIL, SENT_AT)
  CREATE INDEX IX_PR_SENT_AT ON [dbo].[TBL_PROMO_RECIPIENTS] (SENT_AT)
  PRINT 'TBL_PROMO_RECIPIENTS created.'
END
GO

-- Remembered salutation and opt-out, per email address.
IF OBJECT_ID('dbo.TBL_PROMO_PEOPLE', 'U') IS NULL
BEGIN
  CREATE TABLE [dbo].[TBL_PROMO_PEOPLE] (
    EMAIL           VARCHAR(200)   NOT NULL,
    TITLE           VARCHAR(10)    NULL,
    CONTACT_PERSON  NVARCHAR(100)  NULL,
    OPTED_OUT       BIT            NOT NULL DEFAULT 0,
    UPDATED_BY      VARCHAR(100)   NULL,
    UPDATED_AT      DATETIME       NOT NULL DEFAULT GETUTCDATE(),
    CONSTRAINT PK_TBL_PROMO_PEOPLE PRIMARY KEY CLUSTERED (EMAIL)
  )
  PRINT 'TBL_PROMO_PEOPLE created.'
END
GO
