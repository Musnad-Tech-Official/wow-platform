#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
echo '== WOW V0.5 / V0.6 / V0.7 / V0.8 =='
node scripts/test-ui-v05.cjs
node scripts/test-ui-v06.cjs
node scripts/test-ui-v07.cjs
node scripts/test-ui-v08.cjs
node scripts/test-merchant-onboarding.cjs
node scripts/test-merchant-representative.cjs
node scripts/test-merchant-branches.cjs
node scripts/test-merchant-batch-01.cjs
node scripts/test-merchant-batch-02.cjs
node scripts/test-merchant-final-8.cjs
node --experimental-strip-types scripts/test-admin-batch-01.cjs
node --experimental-strip-types scripts/test-admin-batch-02.cjs
node scripts/test-storage-signed-url.cjs
node scripts/test-admin-w07.cjs
node scripts/test-admin-w08.cjs
node --experimental-strip-types scripts/test-merchant-access-boundary.cjs
node --experimental-strip-types scripts/test-merchant-business-selection.cjs
node scripts/test-stage4-ui-foundations.cjs
node scripts/test-stage4-breakpoints.cjs
node scripts/test-stage4-web-deep-links.cjs
node --experimental-strip-types scripts/test-stage4-theme-persistence.cjs
node scripts/test-stage4-clerk-redirects.cjs
node scripts/test-stage6-live-harness.cjs
node scripts/test-stage6-batch1-harness.cjs
node scripts/test-stage6-privacy-acceptance-harness.cjs
node scripts/test-stage6-positive-lifecycle-harness.cjs
echo '== Workspace type, lint, API and integration checks =='
pnpm --filter @wow/ui exec tsc --noEmit
pnpm typecheck
pnpm lint
pnpm test:query
pnpm test:integration
node scripts/test-customer-auth-completion.cjs
node scripts/test-customer-navigation-onboarding.cjs
node scripts/test-customer-account.cjs
node scripts/test-customer-business-details.cjs
node scripts/test-customer-offer-details.cjs
node scripts/test-customer-complaint.cjs
node scripts/test-customer-my-complaints.cjs
node scripts/test-customer-complaint-details.cjs
node scripts/test-customer-favorites.cjs
node scripts/test-customer-discovery.cjs
node scripts/test-customer-offer-ratings.cjs
printf '\nStatic tests passed. Web/native visual, keyboard, screen-reader, and physical-device acceptance are separate gates.\n'
