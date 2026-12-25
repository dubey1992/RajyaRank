-- A demo lead can be saved from a mobile number alone, and step 2 of the form
-- adds more. Only relaxes one column and adds new ones, so an API or website
-- from before this change keeps working.
ALTER TABLE "demo_requests" ALTER COLUMN "email" DROP NOT NULL,
ADD COLUMN "audience" TEXT,
ADD COLUMN "student_range" TEXT,
ADD COLUMN "preferred_call_time" TEXT,
ADD COLUMN "interests" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "whatsapp_opt_in" BOOLEAN NOT NULL DEFAULT false;
