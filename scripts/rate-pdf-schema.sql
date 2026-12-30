-- ============================================================
-- Rate PDF: customer rate sheets built from liner rates
-- Run on BOTH manilal and LinksDB20 databases
-- Compatible with SQL Server 2008 R2. Safe to run more than once.
-- Only creates a new table; no existing table is altered.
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
