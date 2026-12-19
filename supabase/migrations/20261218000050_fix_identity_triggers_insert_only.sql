-- Fix: identity-binding triggers must only fire BEFORE INSERT, not BEFORE UPDATE,
-- so admin/workflow updates do not overwrite original finder/claimant/reporter identity
-- or reset claim_status to CLAIM_SUBMITTED.

DROP TRIGGER IF EXISTS trg_biet_bind_claim_identity ON public.claims;
CREATE TRIGGER trg_biet_bind_claim_identity
  BEFORE INSERT ON public.claims
  FOR EACH ROW
  EXECUTE FUNCTION public.biet_bind_claim_identity();

DROP TRIGGER IF EXISTS trg_biet_bind_found_item_identity ON public.found_items;
CREATE TRIGGER trg_biet_bind_found_item_identity
  BEFORE INSERT ON public.found_items
  FOR EACH ROW
  EXECUTE FUNCTION public.biet_bind_found_item_identity();

DROP TRIGGER IF EXISTS trg_biet_bind_lost_report_identity ON public.lost_reports;
CREATE TRIGGER trg_biet_bind_lost_report_identity
  BEFORE INSERT ON public.lost_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.biet_bind_lost_report_identity();
