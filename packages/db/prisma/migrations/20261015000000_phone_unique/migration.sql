-- Phone uniqueness for OTP login (buyer + partner). Postgres treats NULLs as
-- distinct, so users without a phone are unaffected.
ALTER TABLE "User" ADD CONSTRAINT "User_phone_key" UNIQUE (phone);
