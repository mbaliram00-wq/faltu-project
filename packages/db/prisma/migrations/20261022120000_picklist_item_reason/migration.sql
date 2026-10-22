-- T2, Swiggy dark-store evidence (IM Retails Tasks carries short / damage /
-- expiry reason tokens): name WHY a pick line ended short instead of leaving
-- pickedQty to conflate "not started" with "cannot pick". Nullable and NULL
-- everywhere today → expand-only; the statement can replay.
ALTER TABLE "PicklistItem" ADD COLUMN "reason" TEXT;
