-- AlterTable: thêm portraitImage và đổi default isOnline thành false
-- SQLite không hỗ trợ ALTER COLUMN trực tiếp, cần tạo bảng tạm rồi copy.

PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_WorkerProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "identityNumber" TEXT NOT NULL,
    "idImageFront" TEXT NOT NULL,
    "idImageBack" TEXT NOT NULL,
    "portraitImage" TEXT,
    "bio" TEXT,
    "specialty" TEXT,
    "kycStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "avgRating" REAL NOT NULL DEFAULT 5.0,
    "balance" REAL NOT NULL DEFAULT 0,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "bankName" TEXT,
    "bankAccountNumber" TEXT,
    "bankAccountName" TEXT,
    CONSTRAINT "WorkerProfile_id_fkey" FOREIGN KEY ("id") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

INSERT INTO "new_WorkerProfile" (
    "id","identityNumber","idImageFront","idImageBack","bio","specialty",
    "kycStatus","avgRating","balance","isOnline","bankName","bankAccountNumber","bankAccountName"
)
SELECT
    "id","identityNumber","idImageFront","idImageBack","bio","specialty",
    "kycStatus","avgRating","balance","isOnline","bankName","bankAccountNumber","bankAccountName"
FROM "WorkerProfile";

DROP TABLE "WorkerProfile";
ALTER TABLE "new_WorkerProfile" RENAME TO "WorkerProfile";
CREATE UNIQUE INDEX "WorkerProfile_identityNumber_key" ON "WorkerProfile"("identityNumber");

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
