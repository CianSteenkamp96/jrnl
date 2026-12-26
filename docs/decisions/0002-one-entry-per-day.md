# 2. The key is the chapter and the day

**Decision:** An entry is stored under `chapter/date` and has no id of its own.

**Why:** "One entry per chapter per day" then holds by itself, also when two devices each start today's entry before they sync. The merge sees one record with two versions, not two records.

**Consequence:** Giving an entry another date is a delete and a write. Deleted entries get an id of their own in the bin, since the day may be written again.
