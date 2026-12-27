# Meridian affiliate programme — Staging implementation

## Current defaults
- 25% commission for 12 months, recorded against the affiliate's accepted programme version.
- 30-day last-click attribution window.
- Two successful, non-zero paid recurring subscription invoices unlock accrued commissions.
- €50 minimum payout and a 30-day review hold are initial configurable defaults; confirm these commercial terms before public launch.
- Eligible revenue uses Stripe invoice total excluding tax (which is already net of invoice discounts); partial refunds reduce commission proportionally, full refunds and disputes create negative adjustment ledger entries.
- International affiliate registration is open, but payout availability is country/provider dependent.

## Important operational setup
1. Set Railway **Staging** environment variable `ADMIN_USER_IDS` to the comma-separated Supabase Auth UUID(s) allowed to administer the affiliate programme. The admin page is `/admin/affiliates`; authorization fails closed if the variable is missing.
2. Add these event types to the existing Stripe webhook endpoint used by Staging: `invoice.paid`, `charge.refunded`, and `charge.dispute.created`. Existing subscription and checkout event subscriptions must remain enabled.
3. Deploy the feature branch only after CI passes and the PR is approved. Production is not part of this rollout.
4. Choose and configure an international payout provider before enabling payouts. The current payout-request endpoint deliberately refuses requests until a verified provider/account reference exists; it does not send money.
5. Have the affiliate terms, privacy/cookie disclosures, tax and advertising disclosures reviewed by counsel before public recruitment.

## Admin controls
- `/admin/affiliates` versions commission, duration, attribution, unlock, minimum payout, review hold and recruitment settings.
- A new settings version affects new affiliates. Existing affiliates retain the version they accepted until they explicitly accept updated terms in `/affiliates`.
- Pricing scenarios are stored separately and only drive the margin simulator. They do not create Stripe Prices, update Stripe products, alter checkout configuration, or migrate existing subscriptions.
- The simulator estimates contribution after assumed VAT, processing, affiliate commission and AI costs, plus break-even subscribers and monthly contribution after fixed costs. It is not a full accounting forecast.

## Referral and commission flow
- `/r/{code}` opens an explicit referral-tracking consent page. No attribution cookie is set unless the visitor accepts.
- A random token is stored as a SHA-256 hash in the click ledger; the raw token is held in an HTTP-only, secure, SameSite=Lax first-party cookie.
- A new customer is attributed at their first checkout attempt, before the billing customer record is created. Existing billing customers/subscribers are excluded; self-referrals are rejected.
- Only recurring, non-zero paid invoices are counted. The second successful paid invoice unlocks commissions already accrued. This supports annual billing: the first annual commission can remain locked until the second annual payment.
- Commission and refund processing is idempotent by invoice ID. Adjustments are append-only; paid commissions are not silently rewritten.
- Payout requests are staged for review and require provider onboarding; no automated payout adapter is active.

## Staging database
The affiliate schema and migrations are applied to Meridian Staging only. Tables have RLS enabled; financial writes use server-side service-role operations and restricted RPC grants. GDPR export includes affiliate and ledger records. On account deletion, partner/customer identifiers are pseudonymized while financial history is retained; referral click data and payout contact references are cleared.

## Partner application and review workflow (2026-12-27)
- The public `/affiliate-program` page is a standalone partner-facing landing page, separate from the career-agent workspace. It explains partner fit, application steps, consent-based attribution, current commission settings, payout constraints and programme FAQs. Commercial figures are loaded from the active versioned programme settings rather than hard-coded.
- `/affiliates/join` is a three-step application: applicant identity and partner type; audience profile and public channels; promotion approach, work examples and policy commitments.
- Application fields include partner type, optional organization/brand and website, required primary public channel, additional channel URLs, audience description, audience regions, optional audience-size and site-traffic ranges, promotion methods, promotion plan, and optional content examples.
- Audience size and traffic are optional; there is no follower-count threshold. Applications are judged on relevance, public presence, channel quality, authenticity and the quality of the proposed promotion.
- Applicants confirm clear affiliate disclosure, truthful claims (including no job/interview/salary guarantees), and compliance with applicable promotion and privacy rules.
- Application details are stored in affiliates.application_profile JSONB. Both the bounded account-data export route and the SECURITY DEFINER gdpr_export_user RPC include this profile. The account-deletion anonymization trigger clears application profile details while retaining pseudonymized financial history; the RPC remains restricted to service_role.
- `/admin/affiliates` shows the full submitted profile, channel and work-example links, audience fit, promotion methods, plan and confirmations. Admins can approve, reject or suspend. Referral links remain inactive unless status is approved/active.
- No bank account, payment card, IBAN, tax identifier or payout credentials are requested in the application. If a payout provider is integrated in the future, identity/tax and payout onboarding must happen through the provider's secure flow, after provider and country coverage are confirmed.
- The application schema is shared between client and server. Server-side Zod validation rejects malformed URLs, invalid choice values, missing channel/audience/plan information, and absent policy confirmations.