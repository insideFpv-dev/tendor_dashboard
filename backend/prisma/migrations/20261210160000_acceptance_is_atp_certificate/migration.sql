-- The acceptance letter and the drone acceptance certificate are the same document: keep one type
UPDATE "TenderDocument" SET "type" = 'ATP_CERTIFICATE' WHERE "type" = 'ACCEPTANCE_LETTER';
