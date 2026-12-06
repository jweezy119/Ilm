-- Link a license to the Square subscription that pays for it, so webhook
-- events can extend or expire it without matching on email.
ALTER TABLE "licenses" ADD COLUMN "square_subscription_id" TEXT;
ALTER TABLE "licenses" ADD COLUMN "square_customer_id" TEXT;
CREATE UNIQUE INDEX "licenses_square_subscription_id_key" ON "licenses"("square_subscription_id");
