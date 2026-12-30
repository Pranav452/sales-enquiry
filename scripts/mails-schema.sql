-- ============================================================
-- Mails: log of emails written in Sales Bridge and sent from the
-- user's own mail app.
-- Run on BOTH manilal and LinksDB20 databases.
-- Compatible with SQL Server 2008 R2. Safe to run more than once.
-- Only creates new tables; no existing table is altered.
-- ============================================================

IF OBJECT_ID('dbo.TBL_MAILS', 'U') IS NULL
BEGIN
  CREATE TABLE [dbo].[TBL_MAILS] (
    ID            INT IDENTITY(1,1) NOT NULL,
    SUBJECT       NVARCHAR(250)  NOT NULL,
    BODY          NVARCHAR(MAX)  NOT NULL,
    SENDER_NAME   NVARCHAR(100)  NULL,
    SENDER_EMAIL  VARCHAR(200)   NOT NULL,
    CREATED_BY    VARCHAR(100)   NOT NULL,      -- Supabase user ID
    CREATED_AT    DATETIME       NOT NULL DEFAULT GETUTCDATE(),
    CONSTRAINT PK_TBL_MAILS PRIMARY KEY CLUSTERED (ID)
  )
  CREATE INDEX IX_MAILS_CREATED_BY ON [dbo].[TBL_MAILS] (CREATED_BY)
  PRINT 'TBL_MAILS created.'
END
GO

IF OBJECT_ID('dbo.TBL_MAIL_RECIPIENTS', 'U') IS NULL
BEGIN
  CREATE TABLE [dbo].[TBL_MAIL_RECIPIENTS] (
    ID            INT IDENTITY(1,1) NOT NULL,
    MAIL_ID       INT            NOT NULL,
    CLIENT_NAME   NVARCHAR(200)  NULL,
    EMAIL         VARCHAR(200)   NOT NULL,
    CONTACT_ID    INT            NULL,          -- TBL_CONTACTS.ID
    LEAD_ID       INT            NULL,          -- TBL_SALES_LEADS.ID
    CONSTRAINT PK_TBL_MAIL_RECIPIENTS PRIMARY KEY CLUSTERED (ID),
    CONSTRAINT FK_MR_MAIL FOREIGN KEY (MAIL_ID) REFERENCES [dbo].[TBL_MAILS] (ID) ON DELETE CASCADE,
    CONSTRAINT UX_MR_MAIL_EMAIL UNIQUE (MAIL_ID, EMAIL)
  )
  CREATE INDEX IX_MR_CONTACT ON [dbo].[TBL_MAIL_RECIPIENTS] (CONTACT_ID)
  CREATE INDEX IX_MR_LEAD    ON [dbo].[TBL_MAIL_RECIPIENTS] (LEAD_ID)
  PRINT 'TBL_MAIL_RECIPIENTS created.'
END
GO
