-- CreateTable
CREATE TABLE "Organisation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Outlet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "state" TEXT NOT NULL DEFAULT '',
    "stateCode" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "gstin" TEXT NOT NULL DEFAULT '',
    "fssaiNo" TEXT NOT NULL DEFAULT '',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "upiVpa" TEXT NOT NULL DEFAULT '',
    "googleReviewUrl" TEXT NOT NULL DEFAULT '',
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "setupComplete" BOOLEAN NOT NULL DEFAULT false,
    "clockOffsetMs" REAL NOT NULL DEFAULT 0,
    "qrSecret" TEXT NOT NULL,
    "settings" JSONB NOT NULL,
    "features" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Outlet_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "passwordHash" TEXT,
    "isPlatformAdmin" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "pinHash" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Membership_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "outletId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OtpChallenge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "phone" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" DATETIME NOT NULL,
    "usedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "FileAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "sensitive" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "JobRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Area" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0
);

-- CreateTable
CREATE TABLE "DiningTable" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "areaId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "seats" INTEGER NOT NULL DEFAULT 4,
    "tokenVersion" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "state" TEXT NOT NULL DEFAULT 'vacant_clean',
    "stateSince" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stateSource" TEXT NOT NULL DEFAULT 'system',
    CONSTRAINT "DiningTable_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "Area" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TableStateChange" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "fromState" TEXT NOT NULL,
    "toState" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "confidence" REAL,
    "isOverride" BOOLEAN NOT NULL DEFAULT false,
    "aiState" TEXT,
    "actorId" TEXT,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "TableSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "tableId" TEXT,
    "type" TEXT NOT NULL DEFAULT 'dine_in',
    "label" TEXT NOT NULL DEFAULT '',
    "token" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "covers" INTEGER NOT NULL DEFAULT 2,
    "waiterStaffId" TEXT,
    "customerId" TEXT,
    "couponId" TEXT,
    "cart" JSONB NOT NULL,
    "openedAt" DATETIME NOT NULL,
    "closedAt" DATETIME,
    CONSTRAINT "TableSession_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "DiningTable" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "TableSession_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameHi" TEXT NOT NULL DEFAULT '',
    "nameTe" TEXT NOT NULL DEFAULT '',
    "sort" INTEGER NOT NULL DEFAULT 0
);

-- CreateTable
CREATE TABLE "MenuItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameHi" TEXT NOT NULL DEFAULT '',
    "nameTe" TEXT NOT NULL DEFAULT '',
    "descEn" TEXT NOT NULL DEFAULT '',
    "descHi" TEXT NOT NULL DEFAULT '',
    "descTe" TEXT NOT NULL DEFAULT '',
    "pricePaise" INTEGER NOT NULL,
    "gstBp" INTEGER NOT NULL DEFAULT 500,
    "hsn" TEXT NOT NULL DEFAULT '996331',
    "diet" TEXT NOT NULL DEFAULT 'veg',
    "allergens" JSONB NOT NULL,
    "tags" JSONB NOT NULL,
    "menuPeriods" JSONB NOT NULL,
    "spiceLevel" INTEGER NOT NULL DEFAULT 0,
    "photoFileId" TEXT,
    "art" TEXT NOT NULL DEFAULT 'bowl',
    "available" BOOLEAN NOT NULL DEFAULT true,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MenuItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Variant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    "recipeMult" REAL NOT NULL DEFAULT 1,
    "sort" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Variant_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "MenuItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AddOn" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    CONSTRAINT "AddOn_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "MenuItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RecipeLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "qty" REAL NOT NULL,
    CONSTRAINT "RecipeLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "MenuItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RecipeLine_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "idempotencyKey" TEXT,
    "placedAt" DATETIME NOT NULL,
    "confirmedAt" DATETIME,
    "confirmedByStaffId" TEXT,
    CONSTRAINT "Order_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TableSession" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "variantId" TEXT,
    "variantName" TEXT NOT NULL DEFAULT '',
    "addOns" JSONB NOT NULL,
    "qty" INTEGER NOT NULL,
    "unitPricePaise" INTEGER NOT NULL,
    "gstBp" INTEGER NOT NULL,
    "hsn" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'active',
    "voidReason" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Ticket" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "dayKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "createdAt" DATETIME NOT NULL,
    "preparingAt" DATETIME,
    "readyAt" DATETIME,
    "servedAt" DATETIME,
    CONSTRAINT "Ticket_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Alert" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "tableId" TEXT,
    "sessionId" TEXT,
    "orderId" TEXT,
    "targetStaffId" TEXT,
    "targetRole" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "ringing" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'open',
    "level" INTEGER NOT NULL DEFAULT 0,
    "triedStaffIds" JSONB NOT NULL,
    "dueAt" DATETIME,
    "ackAt" DATETIME,
    "ackByStaffId" TEXT,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Counter" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "invoiceNo" TEXT NOT NULL,
    "fy" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "subtotalPaise" INTEGER NOT NULL,
    "discountPaise" INTEGER NOT NULL DEFAULT 0,
    "discountReason" TEXT NOT NULL DEFAULT '',
    "couponId" TEXT,
    "serviceChargePaise" INTEGER NOT NULL DEFAULT 0,
    "taxablePaise" INTEGER NOT NULL,
    "cgstPaise" INTEGER NOT NULL,
    "sgstPaise" INTEGER NOT NULL,
    "roundOffPaise" INTEGER NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "taxBreakup" JSONB NOT NULL,
    "issuedAt" DATETIME NOT NULL,
    "paidAt" DATETIME,
    "cancelledAt" DATETIME,
    "cancelReason" TEXT NOT NULL DEFAULT '',
    "reprints" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Bill_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TableSession" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BillLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hsn" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "unitPricePaise" INTEGER NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "gstBp" INTEGER NOT NULL,
    CONSTRAINT "BillLine_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "amountPaise" INTEGER NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "provider" TEXT NOT NULL DEFAULT 'mock',
    "providerRef" TEXT,
    "payUrl" TEXT NOT NULL DEFAULT '',
    "token" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL,
    "paidAt" DATETIME,
    CONSTRAINT "Payment_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "Refund_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DailyClosing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "openingCashPaise" INTEGER NOT NULL,
    "countedCashPaise" INTEGER NOT NULL,
    "expectedCashPaise" INTEGER NOT NULL,
    "differencePaise" INTEGER NOT NULL,
    "summary" JSONB NOT NULL,
    "closedById" TEXT,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "birthday" TEXT NOT NULL DEFAULT '',
    "consentTransactional" BOOLEAN NOT NULL DEFAULT false,
    "consentMarketing" BOOLEAN NOT NULL DEFAULT false,
    "consentAt" DATETIME,
    "optedOutAt" DATETIME,
    "lastVisitAt" DATETIME,
    "visits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Feedback" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "customerId" TEXT,
    "overall" INTEGER,
    "staffRating" INTEGER,
    "cleanliness" INTEGER,
    "comment" TEXT NOT NULL DEFAULT '',
    "sentiment" TEXT NOT NULL DEFAULT '',
    "topics" JSONB NOT NULL,
    "submittedAt" DATETIME,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ItemRating" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "feedbackId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rating" INTEGER,
    CONSTRAINT "ItemRating_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "Feedback" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MessageTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "waTemplateId" TEXT NOT NULL DEFAULT ''
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'transactional',
    "recipient" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL DEFAULT '',
    "lang" TEXT NOT NULL DEFAULT 'en',
    "template" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL,
    "link" TEXT NOT NULL DEFAULT '',
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "provider" TEXT NOT NULL DEFAULT 'mock',
    "providerRef" TEXT NOT NULL DEFAULT '',
    "error" TEXT NOT NULL DEFAULT '',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" DATETIME,
    "sentAt" DATETIME,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Ingredient" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "reorderLevel" REAL NOT NULL DEFAULT 0,
    "costPaise" REAL NOT NULL DEFAULT 0,
    "archived" BOOLEAN NOT NULL DEFAULT false
);

-- CreateTable
CREATE TABLE "StockBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "batchNo" TEXT NOT NULL DEFAULT '',
    "qtyIn" REAL NOT NULL,
    "qtyLeft" REAL NOT NULL,
    "costPaise" REAL NOT NULL DEFAULT 0,
    "expiresOn" TEXT,
    "supplier" TEXT NOT NULL DEFAULT '',
    "labelFileId" TEXT,
    "receivedAt" DATETIME NOT NULL,
    CONSTRAINT "StockBatch_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "batchId" TEXT,
    "type" TEXT NOT NULL,
    "qty" REAL NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "costPaise" REAL NOT NULL DEFAULT 0,
    "orderId" TEXT,
    "actorId" TEXT,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "StockMovement_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Staff" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "joiningDate" TEXT NOT NULL DEFAULT '',
    "salaryType" TEXT NOT NULL DEFAULT 'monthly',
    "salaryPaise" INTEGER NOT NULL DEFAULT 0,
    "allowancePaise" INTEGER NOT NULL DEFAULT 0,
    "bankEnc" TEXT NOT NULL DEFAULT '',
    "isFoodHandler" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Shift" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startMin" INTEGER NOT NULL,
    "endMin" INTEGER NOT NULL
);

-- CreateTable
CREATE TABLE "ShiftAssignment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    CONSTRAINT "ShiftAssignment_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ShiftAssignment_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SectionAssignment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    CONSTRAINT "SectionAssignment_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Attendance" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'present',
    "checkInAt" DATETIME,
    "checkOutAt" DATETIME,
    "overtimeMin" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'self',
    CONSTRAINT "Attendance_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LeaveType" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "paid" BOOLEAN NOT NULL DEFAULT true,
    "annualDays" REAL NOT NULL DEFAULT 12
);

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "fromDay" TEXT NOT NULL,
    "toDay" TEXT NOT NULL,
    "days" REAL NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decidedById" TEXT,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "LeaveRequest_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LeaveRequest_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "LeaveType" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Advance" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "dayKey" TEXT NOT NULL,
    "payrollRunId" TEXT,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "Advance_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PayrollRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" DATETIME NOT NULL,
    "finalAt" DATETIME
);

-- CreateTable
CREATE TABLE "Payslip" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "breakdown" JSONB NOT NULL,
    "netPaise" INTEGER NOT NULL,
    "fileId" TEXT,
    CONSTRAINT "Payslip_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Payslip_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Obligation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "frequencyDays" INTEGER NOT NULL,
    "templateVer" TEXT NOT NULL,
    "nextDueOn" TEXT,
    "lastDoneOn" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "ComplianceDocument" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "issuer" TEXT NOT NULL DEFAULT '',
    "issuedOn" TEXT,
    "expiresOn" TEXT,
    "staffId" TEXT,
    "fileId" TEXT,
    "replaced" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ChecklistTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cadence" TEXT NOT NULL DEFAULT 'daily',
    "weekday" INTEGER,
    "dueMin" INTEGER NOT NULL,
    "graceMin" INTEGER NOT NULL DEFAULT 60,
    "items" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "ChecklistRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "answers" JSONB NOT NULL,
    "clientTime" TEXT NOT NULL DEFAULT '',
    "submittedAt" DATETIME NOT NULL,
    "late" BOOLEAN NOT NULL,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "staffName" TEXT NOT NULL DEFAULT '',
    "staffId" TEXT,
    CONSTRAINT "ChecklistRun_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Task" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL DEFAULT '',
    "severity" TEXT NOT NULL DEFAULT 'medium',
    "status" TEXT NOT NULL DEFAULT 'open',
    "dueAt" DATETIME,
    "assigneeId" TEXT,
    "resolution" TEXT NOT NULL DEFAULT '',
    "fileId" TEXT,
    "createdAt" DATETIME NOT NULL,
    "resolvedAt" DATETIME
);

-- CreateTable
CREATE TABLE "ImprovementNotice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "refNo" TEXT NOT NULL,
    "authority" TEXT NOT NULL DEFAULT '',
    "issuedOn" TEXT NOT NULL,
    "deadline" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ReadinessSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "breakdown" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Camera" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceEnc" TEXT NOT NULL,
    "fps" REAL NOT NULL DEFAULT 1,
    "width" INTEGER NOT NULL DEFAULT 0,
    "height" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "detections" JSONB NOT NULL,
    "suitability" JSONB,
    "health" TEXT NOT NULL DEFAULT 'unknown',
    "lastSeenAt" DATETIME,
    "snapshotFileId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "CameraZone" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "cameraId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'table',
    "label" TEXT NOT NULL DEFAULT '',
    "tableId" TEXT,
    "polygon" JSONB NOT NULL,
    CONSTRAINT "CameraZone_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CameraHealthIncident" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "cameraId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "startedAt" DATETIME NOT NULL,
    "endedAt" DATETIME
);

-- CreateTable
CREATE TABLE "VisionEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "cameraId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "zone" TEXT NOT NULL DEFAULT '',
    "confidence" REAL NOT NULL,
    "model" TEXT NOT NULL DEFAULT '',
    "experimental" BOOLEAN NOT NULL DEFAULT false,
    "evidenceFileId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'needs_review',
    "reviewNote" TEXT NOT NULL DEFAULT '',
    "reviewedBy" TEXT NOT NULL DEFAULT '',
    "reviewedAt" DATETIME,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Forecast" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "hour" INTEGER NOT NULL,
    "orders" REAL NOT NULL,
    "covers" REAL NOT NULL,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ForecastAccuracy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "mape" REAL NOT NULL,
    "detail" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SpecialDay" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "multiplier" REAL NOT NULL DEFAULT 1
);

-- CreateTable
CREATE TABLE "AiRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "latencyMs" INTEGER NOT NULL,
    "fallbackUsed" BOOLEAN NOT NULL,
    "error" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Coupon" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "minBillPaise" INTEGER NOT NULL DEFAULT 0,
    "maxRedemptions" INTEGER,
    "validFrom" TEXT,
    "validTo" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "campaignId" TEXT
);

-- CreateTable
CREATE TABLE "CouponRedemption" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "couponId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "discountPaise" INTEGER NOT NULL,
    "revenuePaise" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "CouponRedemption_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "audience" INTEGER NOT NULL DEFAULT 0,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL,
    "sentAt" DATETIME
);

-- CreateTable
CREATE TABLE "InstagramPost" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "menuItemId" TEXT,
    "lang" TEXT NOT NULL DEFAULT 'en',
    "caption" TEXT NOT NULL,
    "hashtags" JSONB NOT NULL,
    "couponId" TEXT,
    "campaignId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scheduledAt" DATETIME,
    "publishedAt" DATETIME,
    "provider" TEXT NOT NULL DEFAULT 'mock',
    "externalId" TEXT NOT NULL DEFAULT '',
    "error" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Membership_outletId_idx" ON "Membership"("outletId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_userId_outletId_key" ON "Membership"("userId", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "AuthSession_tokenHash_key" ON "AuthSession"("tokenHash");

-- CreateIndex
CREATE INDEX "OtpChallenge_phone_idx" ON "OtpChallenge"("phone");

-- CreateIndex
CREATE INDEX "AuditLog_outletId_createdAt_idx" ON "AuditLog"("outletId", "createdAt");

-- CreateIndex
CREATE INDEX "FileAsset_outletId_kind_idx" ON "FileAsset"("outletId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "JobRun_outletId_name_key_key" ON "JobRun"("outletId", "name", "key");

-- CreateIndex
CREATE INDEX "Area_outletId_idx" ON "Area"("outletId");

-- CreateIndex
CREATE UNIQUE INDEX "DiningTable_outletId_number_key" ON "DiningTable"("outletId", "number");

-- CreateIndex
CREATE INDEX "TableStateChange_outletId_tableId_createdAt_idx" ON "TableStateChange"("outletId", "tableId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TableSession_token_key" ON "TableSession"("token");

-- CreateIndex
CREATE INDEX "TableSession_outletId_status_idx" ON "TableSession"("outletId", "status");

-- CreateIndex
CREATE INDEX "TableSession_tableId_status_idx" ON "TableSession"("tableId", "status");

-- CreateIndex
CREATE INDEX "Category_outletId_idx" ON "Category"("outletId");

-- CreateIndex
CREATE INDEX "MenuItem_outletId_categoryId_idx" ON "MenuItem"("outletId", "categoryId");

-- CreateIndex
CREATE INDEX "Variant_itemId_idx" ON "Variant"("itemId");

-- CreateIndex
CREATE INDEX "AddOn_itemId_idx" ON "AddOn"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "RecipeLine_itemId_ingredientId_key" ON "RecipeLine"("itemId", "ingredientId");

-- CreateIndex
CREATE INDEX "Order_outletId_placedAt_idx" ON "Order"("outletId", "placedAt");

-- CreateIndex
CREATE INDEX "Order_sessionId_idx" ON "Order"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_outletId_idempotencyKey_key" ON "Order"("outletId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "OrderItem_outletId_createdAt_idx" ON "OrderItem"("outletId", "createdAt");

-- CreateIndex
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");

-- CreateIndex
CREATE INDEX "OrderItem_menuItemId_idx" ON "OrderItem"("menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_orderId_key" ON "Ticket"("orderId");

-- CreateIndex
CREATE INDEX "Ticket_outletId_status_idx" ON "Ticket"("outletId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_outletId_dayKey_number_key" ON "Ticket"("outletId", "dayKey", "number");

-- CreateIndex
CREATE INDEX "Alert_outletId_status_idx" ON "Alert"("outletId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Counter_outletId_key_key" ON "Counter"("outletId", "key");

-- CreateIndex
CREATE INDEX "Bill_outletId_paidAt_idx" ON "Bill"("outletId", "paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_outletId_fy_seq_key" ON "Bill"("outletId", "fy", "seq");

-- CreateIndex
CREATE INDEX "BillLine_billId_idx" ON "BillLine"("billId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_token_key" ON "Payment"("token");

-- CreateIndex
CREATE INDEX "Payment_billId_idx" ON "Payment"("billId");

-- CreateIndex
CREATE INDEX "Refund_outletId_createdAt_idx" ON "Refund"("outletId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DailyClosing_outletId_dayKey_key" ON "DailyClosing"("outletId", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_outletId_phone_key" ON "Customer"("outletId", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_billId_key" ON "Feedback"("billId");

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_token_key" ON "Feedback"("token");

-- CreateIndex
CREATE INDEX "Feedback_outletId_submittedAt_idx" ON "Feedback"("outletId", "submittedAt");

-- CreateIndex
CREATE INDEX "ItemRating_outletId_menuItemId_idx" ON "ItemRating"("outletId", "menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "MessageTemplate_outletId_type_lang_key" ON "MessageTemplate"("outletId", "type", "lang");

-- CreateIndex
CREATE INDEX "Message_outletId_createdAt_idx" ON "Message"("outletId", "createdAt");

-- CreateIndex
CREATE INDEX "Message_status_nextAttemptAt_idx" ON "Message"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "Ingredient_outletId_name_key" ON "Ingredient"("outletId", "name");

-- CreateIndex
CREATE INDEX "StockBatch_outletId_ingredientId_idx" ON "StockBatch"("outletId", "ingredientId");

-- CreateIndex
CREATE INDEX "StockBatch_outletId_expiresOn_idx" ON "StockBatch"("outletId", "expiresOn");

-- CreateIndex
CREATE INDEX "StockMovement_outletId_createdAt_idx" ON "StockMovement"("outletId", "createdAt");

-- CreateIndex
CREATE INDEX "Staff_outletId_idx" ON "Staff"("outletId");

-- CreateIndex
CREATE UNIQUE INDEX "Staff_outletId_userId_key" ON "Staff"("outletId", "userId");

-- CreateIndex
CREATE INDEX "Shift_outletId_idx" ON "Shift"("outletId");

-- CreateIndex
CREATE INDEX "ShiftAssignment_outletId_dayKey_idx" ON "ShiftAssignment"("outletId", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "ShiftAssignment_staffId_shiftId_dayKey_key" ON "ShiftAssignment"("staffId", "shiftId", "dayKey");

-- CreateIndex
CREATE INDEX "SectionAssignment_outletId_tableId_idx" ON "SectionAssignment"("outletId", "tableId");

-- CreateIndex
CREATE UNIQUE INDEX "SectionAssignment_staffId_tableId_key" ON "SectionAssignment"("staffId", "tableId");

-- CreateIndex
CREATE INDEX "Attendance_outletId_dayKey_idx" ON "Attendance"("outletId", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "Attendance_staffId_dayKey_key" ON "Attendance"("staffId", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_outletId_name_key" ON "LeaveType"("outletId", "name");

-- CreateIndex
CREATE INDEX "LeaveRequest_outletId_status_idx" ON "LeaveRequest"("outletId", "status");

-- CreateIndex
CREATE INDEX "Advance_outletId_idx" ON "Advance"("outletId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_outletId_month_key" ON "PayrollRun"("outletId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "Payslip_runId_staffId_key" ON "Payslip"("runId", "staffId");

-- CreateIndex
CREATE UNIQUE INDEX "Obligation_outletId_code_key" ON "Obligation"("outletId", "code");

-- CreateIndex
CREATE INDEX "ComplianceDocument_outletId_type_idx" ON "ComplianceDocument"("outletId", "type");

-- CreateIndex
CREATE INDEX "ChecklistTemplate_outletId_idx" ON "ChecklistTemplate"("outletId");

-- CreateIndex
CREATE INDEX "ChecklistRun_outletId_dayKey_idx" ON "ChecklistRun"("outletId", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistRun_templateId_dayKey_key" ON "ChecklistRun"("templateId", "dayKey");

-- CreateIndex
CREATE INDEX "Task_outletId_status_idx" ON "Task"("outletId", "status");

-- CreateIndex
CREATE INDEX "ImprovementNotice_outletId_idx" ON "ImprovementNotice"("outletId");

-- CreateIndex
CREATE UNIQUE INDEX "ReadinessSnapshot_outletId_dayKey_key" ON "ReadinessSnapshot"("outletId", "dayKey");

-- CreateIndex
CREATE INDEX "Camera_outletId_idx" ON "Camera"("outletId");

-- CreateIndex
CREATE INDEX "CameraZone_cameraId_idx" ON "CameraZone"("cameraId");

-- CreateIndex
CREATE INDEX "CameraHealthIncident_outletId_cameraId_idx" ON "CameraHealthIncident"("outletId", "cameraId");

-- CreateIndex
CREATE INDEX "VisionEvent_outletId_status_idx" ON "VisionEvent"("outletId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Forecast_outletId_dayKey_hour_key" ON "Forecast"("outletId", "dayKey", "hour");

-- CreateIndex
CREATE UNIQUE INDEX "ForecastAccuracy_outletId_dayKey_key" ON "ForecastAccuracy"("outletId", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "SpecialDay_outletId_dayKey_key" ON "SpecialDay"("outletId", "dayKey");

-- CreateIndex
CREATE INDEX "AiRun_outletId_createdAt_idx" ON "AiRun"("outletId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Coupon_outletId_code_key" ON "Coupon"("outletId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CouponRedemption_billId_key" ON "CouponRedemption"("billId");

-- CreateIndex
CREATE INDEX "CouponRedemption_outletId_idx" ON "CouponRedemption"("outletId");

-- CreateIndex
CREATE INDEX "Campaign_outletId_idx" ON "Campaign"("outletId");

-- CreateIndex
CREATE INDEX "InstagramPost_outletId_status_idx" ON "InstagramPost"("outletId", "status");

-- Audit log and issued invoices are append-only (TC-PLT-04, PRD §13).
CREATE TRIGGER "AuditLog_no_update" BEFORE UPDATE ON "AuditLog" BEGIN SELECT RAISE(ABORT, 'AuditLog is immutable'); END;
CREATE TRIGGER "AuditLog_no_delete" BEFORE DELETE ON "AuditLog" BEGIN SELECT RAISE(ABORT, 'AuditLog is immutable'); END;
CREATE TRIGGER "Bill_no_delete" BEFORE DELETE ON "Bill" BEGIN SELECT RAISE(ABORT, 'Bills cannot be deleted'); END;
