-- Clarify daily 10-minute grace entry + monthly 2-late grace in terms-v1.0.
update public.terms_versions
set content = replace(
  content,
  $old$3. ATTENDANCE, GRACE TIME & LATE ARRIVALS
3.1 Monthly Grace: 2 late arrivals (within 10 minutes of shift start) are allowed free per month.
3.2 Late Penalty: For every 2 late arrivals beyond the 2 free grace lates, 0.5 day's per-day salary is deducted.
    • Example (₹500/day):
      – 2 lates in a month → ₹0 deduction (covered by grace).
      – 4 lates in a month → 2 chargeable lates → 0.5 day deducted (₹250).
      – 6 lates in a month → 4 chargeable lates → 1.0 day deducted (₹500).$old$,
  $new$3. ATTENDANCE, 10-MINUTE GRACE ENTRY & LATE ARRIVALS
3.1 Daily 10-Minute Grace Entry: Up to 10 minutes after your scheduled shift start time is allowed without being marked late (e.g., if shift starts at 9:00 AM, arriving up to 9:10 AM is on time).
3.2 Monthly Late Grace: Arriving more than 10 minutes late (e.g., 9:11 AM or later) counts as 1 late arrival. Two (2) such late arrivals are allowed free per month.
3.3 Late Penalty: For every 2 late arrivals beyond the 2 free monthly lates, 0.5 day's per-day salary is deducted.
    • Example (9:00 AM shift, ₹500/day):
      – Arriving at 9:08 AM → within 10-minute grace (not counted as late).
      – 2 lates (after 9:10 AM) in a month → ₹0 deduction (covered by monthly grace).
      – 4 lates in a month → 2 chargeable lates → 0.5 day deducted (₹250).
      – 6 lates in a month → 4 chargeable lates → 1.0 day deducted (₹500).$new$
),
content_hash = 'hash_v1_topclues_2026_examples_10min'
where id = 'terms-v1.0';
