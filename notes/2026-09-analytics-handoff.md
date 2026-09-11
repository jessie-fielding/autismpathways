# Analytics & Safe Space — handoff
**Date:** 2026-09-11 · **Baseline:** `main` @ `6bfce5c` · **Live build:** v1.2.1 / build 686

Context: a separate session reviewed 12 months of Mixpanel data against this codebase to
decide which of the nine tools to retire, enhance, or pause. The analysis kept hitting the
same wall — every tool reports only that it was *opened* — so most of this document is about
closing that gap. There is a patch (`autism-pathways-analytics.patch`) that implements
everything in §3; if it has gone stale, §3 is written so you can reimplement from scratch.

---

## 1. The headline finding

**The Diagnosis step funnel was written but never shipped.**

- `trackPathwayStep()` exists in `lib/analytics.ts`, wired into 7 Diagnosis screens.
- Landed in `3d860f0` on **6 Aug**.
- Last version bump was `282f4fb` (v1.2.1, build 686) on **4 Aug** — two days earlier.
- Nothing has bumped since, and **there is no `expo-updates` dependency**, so there is no OTA
  path either. Only a new store build gets this code onto a device.

Mixpanel is not broken. The events have never been sent. Everything downstream of this —
every retire/keep decision — is blocked until a build goes out.

### The bug that would have made it unreadable

`app/diagnosis/help-me-decide/index.tsx` and `app/diagnosis/eval-type.tsx` **both reported
`step: 3`**. Mixpanel would have silently merged two stages into one bar.

The spine was already numbered correctly. The actual flow is:

```
index (1 hub) → why-diagnosis (2) → eval-type (3) → evaluator-list (4)
                                       ↓ optional
                                  help-me-decide          → appointment-date (5)
                                                          → how-did-it-go (6)
```

`help-me-decide` is an **optional detour**, not a spine step — it was given a spine number by
mistake. Fix is in §3.1.

---

## 2. Corrections — do not repeat these assumptions

The first pass of this analysis got two things wrong. Both are worth knowing before you touch
`lib/analytics.ts`.

### 2.1 The Profound Pathway is NOT uninstrumented

A naive grep for unused `track*` helpers suggests 28 dead events, including all the Profound
ones. That reading is wrong. **Eleven screens under `app/profound-autism/` call
`logEvent('tool_opened', { tool })` inline**, plus `sos_plus_quiz_started`,
`sos_plus_serious_screen_viewed`, `sos_plus_episode_logged`, `smear_tracker_entry_saved`.

The real problem is **two parallel naming systems**: typed helpers in `lib/analytics.ts`, and
ad-hoc inline `logEvent` calls that do not match them. That is why Mixpanel looks patchy.

> **Convention going forward:** when a helper and an inline call disagree, **the inline name
> wins** — it has the history. `trackProfoundToolOpened` was changed to emit `tool_opened`
> rather than `profound_tool_opened` for exactly this reason. Do not "fix" it back without
> migrating the existing data first.

Same situation with `trackProfoundAutismOpened`: dead helper, but
`app/profound-autism/index.tsx` fires `logEvent('profound_pathway_opened')` inline. The event
works; the helper is orphaned.

### 2.2 Services Tracker is not broken

Zero unique users opened it in the first 11 days of September, which initially read as a bug —
there is a suggestive history (`61e468a` fixed a time picker that "was always 9am", urgent
enough to trigger its own point release two days later).

**Jessie tested it on 11 Sep and it works.** So the zero is discovery or value, not a defect.
Caveat to carry: she tests as the founder — excluded from analytics via `DEV_EMAILS`, premium,
and she knows exactly where the feature is. That rules out a hard bug, not a discoverability
problem.

---

## 3. What the patch changes

14 files. **Typecheck parity: 203 pre-existing `tsc` errors before and after, none new.**
(This project does not typecheck clean and builds through Babel — `tsc` is not a gate. The
number is there so you can confirm you did not add to it.)

### 3.1 Diagnosis funnel

- New `trackPathwayBranch(pathway, branch, fromStep)` → `pathway_branch` event.
- `help-me-decide` now calls `trackPathwayBranch('diagnosis', 'help_me_decide', 3)` instead of
  occupying spine step 3.
- Spine is a clean, unique 1–6. Verify with:
  ```
  grep -rhoE "trackPathwayStep\('diagnosis', [0-9]+, '[a-z_]+'\)" app/diagnosis/ | sort -t, -k2 -n
  ```
- Docstring on `trackPathwayStep` now states that spine numbers must be unique per pathway.

**When you instrument the other pathways, use the same split:** linear spine gets
`pathway_step` with unique ascending numbers; optional detours get `pathway_branch`.

### 3.2 Events wired for the first time

| Event | Where | Why it matters |
|---|---|---|
| `service_added`, `service_edited` | `app/services-tracker/index.tsx` `handleSave` | Open-to-add is the ratio that decides whether this tool lives. Split because a repeat *edit* is the real retention signal. |
| `service_limit_reached` | same file, `openAdd` | Separate from `paywall_viewed` so we can tell whether 3 free services is the right cap. |
| `safe_space_post_created` | `safe-space/index.tsx` `shareToForum`, `prompt-thread.tsx` `submitResponse` | The first real community post did not register at all. |
| `safe_space_post_viewed` | `safe-space/post-detail.tsx` | Mount-only, not `useFocusEffect` — refocusing after a reply would double-count. |
| `safe_space_comment_added` | `post-detail.tsx` `submitComment`, `prompt-thread.tsx` `submitReply` | |
| `tool_tapped` | `app/(tabs)/explore.tsx` `IN_APP_TOOLS` grid | What people *reach for*. Against each tool's own opened event, the gap = tapped but never loaded. |
| `provider_profile_viewed` | `provider-directory/detail.tsx` | The missing middle of the directory funnel. |
| `provider_submitted` | `provider-directory/submit.tsx` | |
| `provider_directory_searched` | `provider-directory/index.tsx` | Debounced 900ms, min 3 chars. |
| `provider_search_no_results` | same | |
| `is_it_pain_completed` | `profound-autism/is-it-pain/index.tsx` | Fires on unmount with the final flagged count, via a ref so the cleanup does not close over stale state. |

### 3.3 Privacy rules baked into these events — please preserve

These are deliberate and they matter legally, not just stylistically.

- **Safe Space events carry NO post id and NO content.** Recording "this account read that
  specific post" re-links an identified user to community activity inside Mixpanel, which
  undoes the anonymity the app promises. Counts plus `anonymous` / `via` give the full funnel
  without it. `trackSafeSpacePostViewed()` deliberately takes no arguments now — it used to
  take `postId`.
- **Directory search sends shape, not text** — `{ length, has_results }`. A query like "ABA
  near me" becomes a health-adjacent inference once attached to an identified account.
  The exception is `provider_search_no_results`, which *does* carry the query, because unmet
  demand is the single most actionable thing the directory can report.
- **Email consent records the decision, never the address**, and records *how many* topics
  someone picked, never which ones.

### 3.4 Email updates consent

- New `email_updates` `ConsentPurpose` in `lib/consent.ts`, using the existing just-in-time
  pattern. Copy is specific about what is sent, how often, and how to leave — "want to stay
  up to date" is not specific enough to count as consent under the FTC Health Breach
  Notification Rule or Washington's My Health My Data Act.
- New `components/EmailUpdatesSheet.tsx`: ask → address (pre-filled from `authUserEmail`,
  editable) + self-selected topic checkboxes → confirm. Declining lands on a real
  reassurance rather than a dead end.
- `EMAIL_TOPICS` / `getEmailTopics` / `setEmailTopics` in `lib/consent.ts`.
- Settings row added under PRIVACY & CONSENT. Turning ON opens the sheet; turning OFF is
  immediate and clears stored topics.

> **The rule this encodes:** mailing-list segments must come from these checkboxes, never
> from Mixpanel behaviour. A segment built from a ticked box is a stated preference. The same
> segment derived from "opened the Profound Autism pathway" is a health inference about a
> child sitting in a third-party system. Never sync either to an ad platform.

---

## 4. Known issues NOT fixed

1. **`tool_opened` double-counts.** It fires on the dashboard card `onPress` in
   `app/profound-autism/index.tsx` *and* again on each destination screen's mount. Left alone
   because fixing it breaks series continuity. Decide before trusting the absolute number —
   the cleanest fix is dropping the `onPress` call and keeping the mount.
2. **`app/_layout.tsx:45`** calls `trackAppOpened('foreground')`, which is not in the union
   `'background' | 'cold_start'`. Runtime-harmless, types wrong. Either widen the union or
   fix the call.
3. **`EmailUpdatesSheet` is not wired into onboarding** — only Settings. It needs one mount
   *after* the account exists (never bundled into the sign-up screen; consent bundled into
   account creation is the specific thing regulators look for):
   ```tsx
   <EmailUpdatesSheet visible={askEmail} source="onboarding" onClose={() => setAskEmail(false)} />
   ```
   Left un-wired deliberately — `app/onboarding/index.tsx` has a pre-existing Animated.FlatList
   type error and I did not want to destabilize the carousel sight-unseen.
4. **Do not ship the email ask as a push notification to all users.** It was the original plan.
   A push whose only purpose is harvesting an email is the shape of thing `lib/consent.ts`
   explicitly says this app avoids, and it burns push permission that Safe Space reply
   notifications will need.

---

## 5. Priority order

1. **Fix the step-3 bug and cut a build.** Everything else is blocked on this. Two weeks of
   real funnel data is worth more than any feature in this list.
2. **Run the paywall funnel in Mixpanel** — see §6. Could reframe the entire roadmap; costs
   an afternoon and zero code.
3. Wire `EmailUpdatesSheet` into onboarding (§4.3).
4. Safe Space engagement work (§7).
5. Instrument the Medicaid and Waiver pathways as **one** funnel (§8).

---

## 6. Open hypothesis: the decline may be paywall friction

Eight of nine tools spike in July and fall in August, which reads as a marketing event working
through. But there is a competing explanation nobody has tested:

- **Provider Directory is hard-gated.** Every provider detail view and every submission checks
  `effectivePremium` and bounces to `/paywall`. Users open the directory, then hit a wall on
  every single provider tap.
- **Services Tracker caps free users at 3 services** (`FREE_SERVICES`).
- **`1239e78` (4 Aug) corrected displayed pricing from $9.99 to $14.99** — right at the
  July-to-August cliff.

The paywall funnel has been instrumented for months and nobody has looked at it:
`paywall_viewed` → `paywall_subscribe_tapped` → `purchase_completed` / `purchase_failed`,
each with a `source`. Segment by `source` to see which surface is losing people.

**Do this before building anything new.**

---

## 7. Safe Space

### The seed content already exists
`notes/safe-space-seeds.md` — written 2026-07-09, seven threads with founder replies and
drafted peer responses, plus suggested heart counts. **It has never been inserted.** This is
the single highest-leverage unshipped thing in the repo for community engagement.

Why it matters: at ~11 monthly users, the standard 90-9-1 split predicts ~0.11 original
posters. One post is on-trend, not a failure. The lever is **density**, not persuasion — a
forum with one post looks abandoned, and looking abandoned is what prevents the second post.

**Two things to settle before inserting**, both judgement calls for Jessie rather than
blockers:
- These are founder-written posts. Decide how they are attributed. Seeded content presented
  as organic from other parents is an authenticity risk in a community built on trust.
- **Seed #2 is a "my son would be better off with someone else" post.** A real user may reply
  to it in crisis, to a person who does not exist. If it goes in, the caregiver-support
  resource the note itself suggests should ship at the same time, not later.

### Product work
- Make `prompt-thread.tsx` the default view below ~3 posts. Never render an empty list — an
  empty feed actively teaches people not to post.
- Reactions / one-tap replies. People cross the lurk-to-participate line on a low-stakes
  action, then write later — rarely the other way round.
- Anonymity line **at the compose box**, not only in the consent modal they dismissed
  minutes earlier: "You're posting as `seedling_42`. Other families can't see your name."
- Per-reply notification, **in-app or push only — never email.** An email saying "someone
  replied to your post" permanently ties an identified address to community participation
  inside the mail provider's logs.
- Crisis resources inside Safe Space. `tel:988` is already linked from the Profound pathway;
  it belongs here too.

### Governance gap
**The live Terms of Service does not mention Safe Space at all** — no community rules, no
moderation policy, no takedown process, no anonymity terms, for a public forum with anonymous
posting serving families discussing children's medical needs. A full draft set (community
guidelines, ToS addendum, moderation policy, product checklist) was produced separately — ask
Jessie for the "Safe Space Ground Rules" document.

Already built: `reportPost` in `app/safe-space/community.tsx`.
Missing: block user, a moderator view of reports, guidelines at the compose box, self-delete.

---

## 8. Reading the Mixpanel data — caveats that constrain any conclusion

1. **Founder-device exclusion only landed `933cf5f` on 2026-07-08.** Everything before that
   includes Jessie's own testing. The Medicaid pathway's June figure of 17 — which looks like
   a standout — is the most likely to be founder traffic. Do not build on June.
2. **Unique-user counts cannot be summed across months**, and a partial month cannot be scaled
   up: a person counted once in 11 days is still counted once across 30. Linear extrapolation
   gives an upper bound, not a forecast.
3. **July is an event, not a baseline.** Measuring against it makes healthy tools look dying.
4. **The sample is tiny** — best month was 27 unique users on one tool. At n=5–15 a swing of
   three people is noise. These are attention-allocation decisions, not verdicts.

### Determinations as they stand (Sept 2026)
Nothing retired — the sample cannot support it.

- **Investigate:** Services Tracker (bug ruled out; needs the open-to-add ratio).
- **Enhance:** Medicaid, Waiver, Diagnosis, Safe Space, Profound, Provider Directory.
- **Hold, no work:** Transition and IEP. Both are seasonal (school year), and Transition is
  the *only* tool that grew through the post-July decline — 1 → 3 → 5, still climbing in
  September. Re-read both on 1 December. Do not retire the one curve pointing up because its
  absolute number is small.

### The four-door problem
`Waiver Pathway`, `Medicaid Pathway`, `waiver_journey_opened` and `waiver_utilization_opened`
are four separate surfaces for what a parent experiences as one topic. Some portion of that
traffic is one person bouncing between doors looking for the right room, and today it is
invisible. Instrument D and E as a **single** funnel before deciding whether they merge.
