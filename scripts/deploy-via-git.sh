#!/usr/bin/env bash
# Деплой на прод через git. Запускать на сервере.
#
# ── Почему на сервере снова просят пароль, хотя «ключ уже в GitHub» ─────────
# В GitHub хранится только ПУБЛИЧНАЯ часть ключа. Работать с репо может только та машина,
# где лежит соответствующая ПРИВАТНАЯ часть. Ключ, созданный на Mac, на VPS сам не появится.
# Варианты: (1) сгенерировать на СЕРВЕРЕ новую пару, публичную строку вставить в
#   GitHub → репозиторий → Settings → Deploy keys; remote: git@github.com:USER/REPO.git
# (2) или HTTPS + «credential helper store» и один раз ввести PAT.
#
# Первый раз на пустом VPS (часто НЕТ каталога /var/www) — сначала:
#   sudo bash scripts/ensure-var-www.sh
#   # или: sudo mkdir -p /var/www && sudo chown "$USER":"$USER" /var/www
#   cd /var/www && git clone <url> pokupka-biletov
#
# Дальше: git pull, затем ./scripts/deploy-via-git.sh
# Использование:
#   ssh user@91.229.9.229 "cd /var/www/pokupka-biletov && ./scripts/deploy-via-git.sh main"
# или на сервере:
#   cd /var/www/pokupka-biletov && ./scripts/deploy-via-git.sh [main|feature/...]

set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_ROOT"

BRANCH="${1:-main}"

echo "🚀 Деплой через git (ветка: $BRANCH)"
echo ""

# Keep concurrent releases from spending the same disk reserve. Close the lock
# descriptor in the child so PM2 workers cannot retain it after the build.
if [[ "${BILETVSEM_LOCKED:-}" != 1 ]]; then
  exec flock -n -E 75 --close /run/lock/biletvsem-deploy.lock env BILETVSEM_LOCKED=1 bash "$PROJECT_ROOT/scripts/deploy-via-git.sh" "$@"
fi
python3 scripts/release-storage.py prepare

# Chat, seating or venue copy release. Run after a fast-forward to the reviewed main commit.
# Keep the current site live while building. No migrations, seeds or monitor restarts.
if [[ "${2:-}" == "--admin-only" || "${2:-}" == "--chat-only" || "${2:-}" == "--halls-only" || "${2:-}" == "--venue-copy-only" || "${2:-}" == "--funnel-only" ]]; then
  scope=chat
  if [[ "$2" == "--admin-only" ]]; then scope=admin; fi
  if [[ "$2" == "--funnel-only" ]]; then scope=funnel; fi
  if [[ "$2" == "--halls-only" ]]; then scope=halls; fi
  if [[ "$2" == "--venue-copy-only" ]]; then scope=venue-copy; fi
  base="${3:?previous commit required}"
  [[ "$BRANCH" == main && "$(git branch --show-current)" == main ]]
  [[ "$base" =~ ^[0-9a-f]{40}$ ]]
  git fetch origin main
  test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"
  git merge-base --is-ancestor "$base" HEAD
  while IFS= read -r file; do
    if [[ "$scope" == admin ]]; then
      case "$file" in
        backend/routes/getbiletAdmin.js) node --check "$file" ;;
        frontend/src/components/admin/SniperDesk.tsx|frontend/src/pages/DashboardPage.tsx|frontend/src/pages/admin/AdminsManagePage.tsx|\
        frontend/src/pages/admin/AdsMediaplanPage.tsx|frontend/src/pages/admin/ManagerDashboardPage.tsx|frontend/src/pages/admin/OrdersAdminPage.tsx|\
        frontend/src/pages/admin/ReferralAgentsPage.tsx|frontend/src/pages/admin/SalesAnalyticsPage.tsx|frontend/src/pages/admin/TicketsVitrinePage.tsx|\
        frontend/src/pages/chat/ChatViewPage.tsx|frontend/src/pages/chat/ChatsListPage.tsx|frontend/src/pages/getbilet/GetbiletCompetitorPricesPage.tsx|frontend/src/pages/getbilet/GetbiletEventsListPage.tsx|\
        frontend/src/pages/getbilet/GetbiletMarkupPage.tsx|frontend/src/pages/getbilet/GetbiletPromoPopupPage.tsx|frontend/src/pages/getbilet/GetbiletPromosPage.tsx|\
        frontend/src/pages/getbilet/GetbiletStageMapsPage.tsx|\
        frontend/src/components/getbilet/StadiumCategoryCheckoutPanel.tsx|frontend/src/components/common/NotificationsBell.tsx|frontend/src/components/tasks/TaskPlannerEnhanced.tsx|frontend/src/pages/clients/ClientEditorPage.tsx|\
        frontend/src/pages/clients/ClientsListPage.tsx|frontend/src/pages/funnels/DocumentsSection.tsx|frontend/src/pages/funnels/FunnelViewPage.tsx|\
        frontend/src/pages/funnels/FunnelsListPage.tsx|frontend/src/pages/funnels/PaymentsSection.tsx|frontend/src/pages/funnels/TasksListPage.tsx|\
        frontend/src/pages/getbilet/GetbiletEventEditPage.tsx|frontend/src/pages/public/OrderDetailPage.tsx|\
        frontend/src/components/layout/AppLayout.tsx|frontend/src/components/focus/*|frontend/public/fonts/geologica-*.woff2|frontend/public/fonts/Geologica-OFL.txt|scripts/deploy-via-git.sh) ;;
        *) echo "Unexpected release file: $file"; exit 1 ;;
      esac
      git diff --quiet HEAD -- "$file"
      continue
    fi
    if [[ "$scope" == funnel ]]; then
      case "$file" in
        backend/analytics/funnel.js|backend/analytics/funnel.sql|backend/analytics/funnel.test.js|backend/routes/biletTicketCheckout.js|backend/routes/metrics.js|backend/routes/productAnalytics.js|\
        frontend/src/components/tickets/TicketHallInteractiveBlock.tsx|frontend/src/components/tickets/TicketPurchaseDialog.tsx|frontend/src/context/TicketCartContext.tsx|frontend/src/pages/DashboardPage.tsx|frontend/src/pages/TicketFunnel.tsx|frontend/src/pages/public/TicketCheckoutPage.tsx|\
        frontend/src/services/biletPublicApi.ts|frontend/src/services/cmsApi.ts|frontend/src/utils/ticketFunnel.ts|scripts/deploy-via-git.sh) ;;
        *) echo "Unexpected release file: $file"; exit 1 ;;
      esac
      git diff --quiet HEAD -- "$file"
      continue
    fi
    if [[ "$scope" == venue-copy ]]; then
      case "$file" in
        backend/tests/venueProgram.test.js|backend/lib/venue-program.js|backend/lib/venue-landing-seo.js|backend/lib/ticket-ssr-html.js|backend/middleware/seoRenderer.js|frontend/src/pages/public/VenueLandingPage.tsx|frontend/src/utils/venueLandingCopy.ts|scripts/deploy-via-git.sh) ;;
        *) echo "Unexpected release file: $file"; exit 1 ;;
      esac
      git diff --quiet HEAD -- "$file"
      continue
    fi
    if [[ "$scope" == halls ]]; then
      case "$file" in
        .cursor/rules/git-sync.mdc|.cursor/rules/vps-deploy-auto.mdc|backend/routes/bilet.js|backend/services/repertoirePublicContext.js|backend/services/stageMapLookup.js|backend/services/vakhtangovMainStageMap.js|backend/services/liveArenaLyube.js|backend/services/concertAndIceSeats.js|backend/services/chamberSeats.js|backend/services/winterHallSeats.js|backend/services/additionalHallPlans.js|backend/tests/additionalHallPlans.test.js|backend/services/shalomMainStage.js|backend/tests/shalomMainStage.test.js|backend/services/vakhtangovAdditionalStages.js|backend/tests/vakhtangovAdditionalStages.test.js|\
        frontend/src/components/tickets/SeatPin.tsx|frontend/src/components/tickets/trial/MapCanvas.tsx|frontend/src/components/tickets/TicketHallInteractiveBlock.module.css|frontend/scripts/check-unmapped-seats.mjs|frontend/src/components/tickets/TicketHallInteractiveBlock.tsx|frontend/src/components/tickets/UnmappedSeats.tsx|frontend/src/components/tickets/UnmappedSeats.module.css|\
        frontend/src/components/tickets/trial/Trial.tsx|frontend/src/components/tickets/trial/choices.ts|frontend/src/pages/public/TicketCheckoutPage.tsx|frontend/src/utils/svgNativeSeatLayout.ts|\
        frontend/src/utils/hallSeatLabels.ts|frontend/src/utils/hallSeatPins.ts|frontend/src/utils/hallSeatPins.test.ts|frontend/src/utils/hallIntegrity.test.ts|frontend/src/utils/mhtSeatAliases.ts|frontend/src/utils/mhtSeatAliases.test.ts|frontend/src/utils/performanceHall.ts|frontend/src/utils/performanceHall.test.ts|\
        frontend/src/utils/vakhtangovSeats.ts|frontend/src/utils/vakhtangovSeats.test.ts|scripts/deploy-via-git.sh) ;;
        *) echo "Unexpected release file: $file"; exit 1 ;;
      esac
      git diff --quiet HEAD -- "$file"
      continue
    fi
    case "$file" in
      backend/lib/theatreAI.js|backend/lib/theatreExamples.js|backend/lib/theatreEncoder.js|backend/lib/theatreKnowledge.js|backend/lib/theatreRepertoire.js|backend/lib/nutcrackerPreorder.js|backend/services/repertoirePublicContext.js|frontend/src/components/tickets/trial/Trial.tsx|backend/lib/chatSalesReply.js|backend/lib/ticketConsultant.js|backend/services/chatTicketInventory.js|backend/routes/chat.js|backend/scripts/ticket-consultant.test.mjs|frontend/src/components/chat/ChatWidget.tsx|frontend/src/pages/chat/ChatViewPage.tsx|frontend/src/services/chatApi.ts|frontend/src/ssr/PublicTicketsShell.tsx|frontend/src/utils/nutcrackerPreorder.ts|frontend/src/pages/public/TicketCheckoutPage.tsx|frontend/src/components/tickets/TicketHallInteractiveBlock.tsx|frontend/src/components/tickets/TicketPurchaseDialog.tsx|frontend/src/components/tickets/TicketHoldTimer.tsx|frontend/src/components/tickets/TicketCartStickyBar.tsx|scripts/deploy-via-git.sh) ;;
      *) echo "Unexpected release file: $file"; exit 1 ;;
    esac
    git diff --quiet HEAD -- "$file"
  done < <(git diff --name-only "$base" HEAD)
  if [[ "$scope" == funnel ]]; then
    for route in biletTicketCheckout productAnalytics metrics; do node --check "backend/routes/$route.js"; done
    node --test backend/analytics/funnel.test.js
  elif [[ "$scope" == halls ]]; then
    node --test backend/tests/vakhtangovAdditionalStages.test.js backend/tests/shalomMainStage.test.js backend/tests/additionalHallPlans.test.js
  elif [[ "$scope" == venue-copy ]]; then
    node --check backend/lib/venue-landing-seo.js
    node --check backend/lib/venue-program.js
    node --check backend/lib/ticket-ssr-html.js
    node --check backend/middleware/seoRenderer.js
  elif [[ "$scope" == chat ]]; then
    node --test backend/scripts/ticket-consultant.test.mjs
  fi
  stage=$(mktemp -d "/var/lib/biletvsem-releases/$scope-XXXXXXXX")
  # Only discard build inputs before the first move. Preserve partial swaps.
  trap 'if [[ ! -e "$stage/dist" && ! -e "$stage/dist-ssr" ]]; then rm -rf -- "$stage/frontend"; rmdir "$stage" || true; fi' EXIT
  echo "$scope release backup: $stage"
  git archive HEAD frontend | tar -xf - -C "$stage"
  ln -s "$PROJECT_ROOT/frontend/node_modules" "$stage/frontend/node_modules"
  for config in .env .env.local .env.production .env.production.local; do
    if [ -f "frontend/$config" ]; then ln -s "$PROJECT_ROOT/frontend/$config" "$stage/frontend/$config"; fi
  done
  (cd "$stage/frontend" && npm run build && npm run build:ssr)
  test -s "$stage/frontend/dist-ssr/renderTickets.js"
  grep -qE '/assets/[^"]+\.js' "$stage/frontend/dist/index.html"
  test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"
  if [[ "$scope" == funnel ]]; then
    # Add only the analytics table and indexes. Abort before the swap on lock contention.
    (cd backend && node --input-type=module <<'JS'
import pool from './db.js';
import { readFile } from 'node:fs/promises';
try {
  const ddl = await readFile('analytics/funnel.sql','utf8');
  await pool.query("BEGIN; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s';" + ddl + "COMMIT;");
} finally {
  await pool.end();
}
JS
    )
  fi
  # Retain old lazy chunks for tabs opened before the release.
  cp -an frontend/dist/assets/. "$stage/frontend/dist/assets/"
  python3 scripts/release-storage.py before-swap
  chown -R www-data:www-data "$stage/frontend/dist" "$stage/frontend/dist-ssr"
  for bundle in dist-ssr dist; do
    mv "frontend/$bundle" "$stage/$bundle"
    mv "$stage/frontend/$bundle" "frontend/$bundle"
  done
  trap - EXIT
  rm -rf -- "$stage/frontend"
  pm2 restart bilet-backend
  printf '%s\n' "$base" > "$stage/.ready"
  python3 scripts/release-storage.py rotate
  echo "$scope release ready: $(git rev-parse --short HEAD)"
  exit 0
fi

# Сохранить .env backend
BACKEND_ENV="$PROJECT_ROOT/backend/.env"
ENV_BACKUP=""
if [ -f "$BACKEND_ENV" ]; then
  ENV_BACKUP=$(mktemp)
  cp "$BACKEND_ENV" "$ENV_BACKUP"
  echo "✅ .env сохранён"
fi

# Editor bundle + SVG (git reset --hard затирает hand/* и /tools/*.svg из репо)
LUZHNIKI_EDITOR_BUNDLE="$PROJECT_ROOT/backend/data/luzhniki-geodesy/hand/bundle-luzhniki-gray-cloud-labeled-seats.json"
LUZHNIKI_HAND_SVG="$PROJECT_ROOT/backend/data/luzhniki-geodesy/hand/luzhniki-gray-cloud-enriched.svg"
LUZHNIKI_PUBLIC_SVG="$PROJECT_ROOT/frontend/public/tools/luzhniki-gray-cloud-enriched.svg"
LUZHNIKI_BUNDLE_BACKUP=""
LUZHNIKI_HAND_SVG_BACKUP=""
LUZHNIKI_PUBLIC_SVG_BACKUP=""
LUZHNIKI_BUNDLE_BACKUP_SEAT_COUNT=0
if [ -f "$LUZHNIKI_EDITOR_BUNDLE" ]; then
  LUZHNIKI_BUNDLE_BACKUP=$(mktemp)
  cp "$LUZHNIKI_EDITOR_BUNDLE" "$LUZHNIKI_BUNDLE_BACKUP"
  LUZHNIKI_BUNDLE_BACKUP_SEAT_COUNT=$(node -e "const j=require(process.argv[1]);process.stdout.write(String(j.seatCount||j.seats?.length||0))" "$LUZHNIKI_BUNDLE_BACKUP" 2>/dev/null || echo 0)
  echo "✅ Luzhniki editor bundle сохранён"
fi
if [ -f "$LUZHNIKI_HAND_SVG" ]; then
  LUZHNIKI_HAND_SVG_BACKUP=$(mktemp)
  cp "$LUZHNIKI_HAND_SVG" "$LUZHNIKI_HAND_SVG_BACKUP"
  echo "✅ Luzhniki hand SVG сохранён"
fi
if [ -f "$LUZHNIKI_PUBLIC_SVG" ]; then
  LUZHNIKI_PUBLIC_SVG_BACKUP=$(mktemp)
  cp "$LUZHNIKI_PUBLIC_SVG" "$LUZHNIKI_PUBLIC_SVG_BACKUP"
  echo "✅ Luzhniki public SVG сохранён"
fi

restore_luzhniki_editor_assets() {
  restore_luzhniki_svg_if_larger_backup() {
    local target="$1"
    local backup="$2"
    local label="$3"
    if [ -z "$backup" ] || [ ! -f "$backup" ]; then return 0; fi
    local cur=0 bak=0
    if [ -f "$target" ]; then
      cur=$(wc -c < "$target" | tr -d ' ')
    fi
    bak=$(wc -c < "$backup" | tr -d ' ')
    if [ "${bak:-0}" -gt "${cur:-0}" ] 2>/dev/null; then
      mkdir -p "$(dirname "$target")"
      cp "$backup" "$target"
      echo "✅ Luzhniki $label SVG восстановлен из deploy-backup (${bak} bytes, было ${cur})"
    fi
  }

  if [ -n "$LUZHNIKI_BUNDLE_BACKUP" ] && [ -f "$LUZHNIKI_BUNDLE_BACKUP" ]; then
    CURRENT_SEAT_COUNT=0
    if [ -f "$LUZHNIKI_EDITOR_BUNDLE" ]; then
      CURRENT_SEAT_COUNT=$(node -e "try{const j=require(process.argv[1]);process.stdout.write(String(j.seatCount||j.seats?.length||0))}catch{process.stdout.write('0')}" "$LUZHNIKI_EDITOR_BUNDLE" 2>/dev/null || echo 0)
    fi
    if [ "${LUZHNIKI_BUNDLE_BACKUP_SEAT_COUNT:-0}" -gt 0 ] 2>/dev/null \
      && [ "${LUZHNIKI_BUNDLE_BACKUP_SEAT_COUNT:-0}" -ge "${CURRENT_SEAT_COUNT:-0}" ] 2>/dev/null; then
      mkdir -p "$(dirname "$LUZHNIKI_EDITOR_BUNDLE")"
      cp "$LUZHNIKI_BUNDLE_BACKUP" "$LUZHNIKI_EDITOR_BUNDLE"
      echo "✅ Luzhniki editor bundle восстановлен ($LUZHNIKI_BUNDLE_BACKUP_SEAT_COUNT мест, git had $CURRENT_SEAT_COUNT)"
    else
      echo "ℹ️ Luzhniki editor bundle backup пустой или не лучше текущего — bundle не трогаем"
    fi
  fi

  restore_luzhniki_svg_if_larger_backup "$LUZHNIKI_HAND_SVG" "$LUZHNIKI_HAND_SVG_BACKUP" "hand"
  restore_luzhniki_svg_if_larger_backup "$LUZHNIKI_PUBLIC_SVG" "$LUZHNIKI_PUBLIC_SVG_BACKUP" "public"

  if [ -f "$LUZHNIKI_EDITOR_BUNDLE" ]; then
    POST_COUNT=$(node -e "try{const j=require(process.argv[1]);process.stdout.write(String(j.seatCount||j.seats?.length||0))}catch{process.stdout.write('0')}" "$LUZHNIKI_EDITOR_BUNDLE" 2>/dev/null || echo 0)
    if [ "${POST_COUNT:-0}" -lt 1 ] 2>/dev/null; then
      echo "⚠️  Luzhniki bundle на диске пустой — checkout будет без manualBundleFast. Сохраните hover.html или: cd backend && node scripts/restore-luzhniki-editor-from-bak.js"
    fi
  fi

  # Если после pull SVG без manual — попробовать .bak от 💾 Сохранить (не enrich!)
  if [ -f "$PROJECT_ROOT/backend/scripts/restore-luzhniki-editor-from-bak.js" ]; then
    MANUAL_NOW=$(node -e "
      const fs=require('fs');
      const p=['$LUZHNIKI_HAND_SVG','$LUZHNIKI_PUBLIC_SVG'];
      for (const f of p) {
        if (!fs.existsSync(f)) continue;
        const n=(fs.readFileSync(f,'utf8').match(/data-source=\\\"manual/g)||[]).length;
        process.stdout.write(String(n)); process.exit(0);
      }
      process.stdout.write('0');
    " 2>/dev/null || echo 0)
    if [ "${MANUAL_NOW:-0}" -lt 1 ] 2>/dev/null; then
      echo "🔎 Luzhniki SVG без manual-разметки — ищем .bak на диске…"
      (cd "$PROJECT_ROOT/backend" && node scripts/restore-luzhniki-editor-from-bak.js) \
        || echo "⚠️  .bak не найден — ручная разметка только если есть бэкап на VPS"
    fi
  fi
}

# Git pull (жёстко на origin/$BRANCH — иначе после экспериментов остаётся старый код)
echo "📥 git fetch + checkout $BRANCH"
git fetch origin
if ! git checkout -f "$BRANCH"; then
  echo "❌ git checkout $BRANCH failed"
  exit 1
fi
git pull origin "$BRANCH" || { echo "❌ git pull failed"; exit 1; }
git reset --hard "origin/$BRANCH" || { echo "❌ git reset --hard origin/$BRANCH failed"; exit 1; }

# Восстановить .env
if [ -n "$ENV_BACKUP" ] && [ -f "$ENV_BACKUP" ]; then
  if [ ! -f "$BACKEND_ENV" ] || ! diff -q "$BACKEND_ENV" "$ENV_BACKUP" > /dev/null 2>&1; then
    cp "$ENV_BACKUP" "$BACKEND_ENV"
    echo "✅ .env восстановлен"
  fi
  rm -f "$ENV_BACKUP"
fi

restore_luzhniki_editor_assets

# Frontend (Vite тяжёлый; на VPS 1–2 GB без swap часто OOM — нужен swap и/или лимит ниже)
echo ""
echo "📦 Сборка frontend..."
FRONTEND_OK=1
(
  set -euo pipefail
  cd "$PROJECT_ROOT/frontend"
  # На VPS часто NODE_ENV=production → npm ci без devDependencies → vite: not found
  unset NODE_ENV
  export NPM_CONFIG_PRODUCTION=false
  npm ci --include=dev --prefer-offline --no-audit 2>/dev/null \
    || npm install --include=dev --no-audit
  command -v npx >/dev/null
  : "${NODE_OPTIONS:=--max-old-space-size=4096}"
  export NODE_OPTIONS
  # Не rm -rf dist до успеха: при падении сборки прод оставался без /assets/*.js (404 → пустая страница).
  rm -rf dist.prev dist-ssr.prev
  if [ -d dist ]; then mv dist dist.prev; fi
  if [ -d dist-ssr ]; then mv dist-ssr dist-ssr.prev; fi
  npm run build
  test -x node_modules/.bin/vite || test -f node_modules/vite/bin/vite.js
  # React SSR bundle for / and /ticket/* (seoRenderer → renderToString + hydrate)
  echo "📦 Сборка frontend SSR (build:ssr)..."
  npm run build:ssr
  test -f dist-ssr/renderTickets.js
  printf '%s\n' 'google-site-verification: google878cb9d84aaaf0e5.html' > "$PROJECT_ROOT/frontend/dist/google878cb9d84aaaf0e5.html"
  chown -R www-data:www-data dist dist-ssr 2>/dev/null || true
  rm -rf dist.prev dist-ssr.prev
) || FRONTEND_OK=0

DIST_INDEX="$PROJECT_ROOT/frontend/dist/index.html"
if [ ! -f "$DIST_INDEX" ]; then
  echo "❌ dist/index.html отсутствует"
  FRONTEND_OK=0
elif grep -q '%PUBLIC_URL%' "$DIST_INDEX" 2>/dev/null; then
  echo "❌ dist/index.html содержит %PUBLIC_URL% — удалите frontend/public/index.html и пересоберите"
  FRONTEND_OK=0
elif ! grep -qE '/assets/[^"]+\.js' "$DIST_INDEX" 2>/dev/null; then
  echo "❌ dist/index.html без /assets/*.js — SPA не загрузится"
  FRONTEND_OK=0
fi

if [ "$FRONTEND_OK" != 1 ]; then
  echo "⚠️ Откат frontend/dist из dist.prev (если был)…"
  (
    cd "$PROJECT_ROOT/frontend"
    if [ -d dist.prev ]; then
      rm -rf dist
      mv dist.prev dist
    fi
    if [ -d dist-ssr.prev ]; then
      rm -rf dist-ssr
      mv dist-ssr.prev dist-ssr
    fi
    chown -R www-data:www-data dist dist-ssr 2>/dev/null || true
  ) || true
fi

if [ "$FRONTEND_OK" = 1 ]; then
  echo "✅ Frontend собран"
  if [ -f "$PROJECT_ROOT/luzhniki.txt" ] && [ -f "$PROJECT_ROOT/tickets.json" ]; then
    echo "🗺️  Диагностика Лужников → frontend/dist/tools/..."
    (
      cd "$PROJECT_ROOT/backend"
      npm run render:luzhniki-seat-grid
    ) || echo "⚠️ render:luzhniki-seat-grid — пропуск"
    chown -R www-data:www-data "$PROJECT_ROOT/frontend/dist/tools" 2>/dev/null || true
  fi
else
  echo "❌ Frontend/dist сломан или не собран (предыдущий dist восстановлен, если был)"
  echo "   swap: sudo bash scripts/setup-vps-swap.sh"
  echo "   или с Mac: ./scripts/rsync-spa-hotfix.sh root@91.229.9.229"
  exit 1
fi

# Backend
echo ""
echo "📦 Backend зависимости..."
cd "$PROJECT_ROOT/backend"
npm ci --prefer-offline --no-audit 2>/dev/null || npm install --no-audit

if [ -f "scripts/apply-migrations-to-db.js" ]; then
  echo "🔄 Миграции (CRM)..."
  node scripts/apply-migrations-to-db.js 2>/dev/null || echo "⚠️ Миграции: проверьте вручную"
fi

if [ -f "scripts/ensure-getbilet-stage-maps-columns.js" ]; then
  echo "🎭 Колонки getbilet_stage_maps (если миграция 074 не доехала)..."
  node scripts/ensure-getbilet-stage-maps-columns.js 2>/dev/null || true
fi

if [ -f "scripts/ensure-getbilet-storefront-hidden-column.js" ]; then
  echo "🎫 Колонка getbilet_events.storefront_hidden..."
  node scripts/ensure-getbilet-storefront-hidden-column.js 2>/dev/null || true
fi

if [ -f "scripts/apply-ticket-migrations.js" ]; then
  echo "🎫 Миграции ticket DB..."
  node scripts/apply-ticket-migrations.js 2>/dev/null || echo "⚠️ Ticket DB: задайте TICKET_* в .env и примените migrate:tickets"
fi

if [ -f "scripts/backfill-public-slugs.js" ]; then
  echo "🔗 ЧПУ событий (public_slug, без дат)..."
  node scripts/backfill-public-slugs.js 2>/dev/null || echo "⚠️ public_slug: проверьте ticket DB"
fi

if [ -f "scripts/seed-tbank-demo-event.js" ]; then
  echo "🧪 Демо-мероприятие T-Bank (тест интернет-эквайринга)..."
  node scripts/seed-tbank-demo-event.js 2>/dev/null || echo "⚠️ seed T-Bank demo: проверьте TICKET_* и ticket DB"
fi

# МХТ: сид только вручную / FORCE — иначе старый seed с git затирает theater sectorMode.
if [ -f "backend/scripts/seed-mht-main-hall-stage-map.js" ]; then
  if [ "${FORCE_MHT_STAGE_MAP_SEED:-}" = "1" ]; then
    echo "🎭 Схема зала МХТ (FORCE_MHT_STAGE_MAP_SEED=1)..."
    (cd backend && node scripts/seed-mht-main-hall-stage-map.js) 2>/dev/null || echo "⚠️ seed MHT stage map: проверьте TICKET_* и ticket DB"
  else
    echo "🎭 Схема МХТ: автосид выключен (сохраняем theater-layout в БД). FORCE_MHT_STAGE_MAP_SEED=1 — перезаписать."
  fi
fi

if [ -f "scripts/seed-mht-main-hall-stage-map.js" ] && [ ! -f "backend/scripts/seed-mht-main-hall-stage-map.js" ]; then
  if [ "${FORCE_MHT_STAGE_MAP_SEED:-}" = "1" ]; then
    echo "🎭 Схема зала МХТ (legacy path, FORCE=1)..."
    node scripts/seed-mht-main-hall-stage-map.js 2>/dev/null || echo "⚠️ seed MHT stage map"
  fi
fi

if [ -f "scripts/ensure-luzhniki-football-stage-map.js" ] && [ -f "$PROJECT_ROOT/tickets.json" ] && [ -f "$PROJECT_ROOT/luzhniki.txt" ]; then
  echo "⚽ Схема Лужников (футбол, luzhniki-football)..."
  node scripts/ensure-luzhniki-football-stage-map.js 2>/dev/null \
    || echo "⚠️ luzhniki-football: проверьте TICKET_* в backend/.env и файлы tickets.json + luzhniki.txt в корне репо"
fi

if [ -f "scripts/ensure-supercup-nn-football-stage-map.js" ]; then
  echo "⚽ Суперкубок NN (supercup-nn-football, pbilet layout 488)..."
  node scripts/ensure-supercup-nn-football-stage-map.js 2>/dev/null \
    || echo "⚠️ supercup-nn: проверьте TICKET_* в backend/.env и npm run seed:supercup-nn-2026"
fi

if [ -f "scripts/sync-supercup-nn-bundle-to-db.js" ]; then
  echo "⚽ Суперкубок NN — sync bundle разметки → ticket DB..."
  node scripts/sync-supercup-nn-bundle-to-db.js 2>/dev/null \
    || echo "⚠️ sync supercup bundle: проверьте backend/data/supercup-nn/hand/*.bundle.json"
fi

if [ -f "scripts/add-travel-cases.js" ]; then
  echo "📝 Кейсы (travel)..."
  node scripts/add-travel-cases.js 2>/dev/null || true
fi

if [ -f "scripts/update-travel-cases-content.js" ]; then
  echo "🔄 Обновление travel-кейсов (цвета, шрифты, показатели)..."
  node scripts/update-travel-cases-content.js 2>/dev/null || true
fi

# Некоторые build/seed шаги зеркалят frontend/public/tools или hand/*.svg из git.
# Повторно восстанавливаем runtime-разметку перед PM2, иначе checkout снова видит пустой bundle.
restore_luzhniki_editor_assets
rm -f "$LUZHNIKI_BUNDLE_BACKUP" "$LUZHNIKI_HAND_SVG_BACKUP" "$LUZHNIKI_PUBLIC_SVG_BACKUP"

# T-Bank / securepay.tinkoff.ru подписан Russian Trusted CA (Минцифры).
# Node не доверяет ей из коробки → checkout падает с "fetch failed" без NODE_EXTRA_CA_CERTS.
CA_BUNDLE="$PROJECT_ROOT/backend/certs/russian-trusted-ca-bundle.pem"
if [ -f "$CA_BUNDLE" ]; then
  export NODE_EXTRA_CA_CERTS="$CA_BUNDLE"
  if [ -f "$BACKEND_ENV" ] && ! grep -q '^NODE_EXTRA_CA_CERTS=' "$BACKEND_ENV"; then
    echo "NODE_EXTRA_CA_CERTS=$CA_BUNDLE" >> "$BACKEND_ENV"
  fi
  echo "✅ NODE_EXTRA_CA_CERTS=$CA_BUNDLE"
else
  echo "⚠️ Нет $CA_BUNDLE — оплата T-Bank может падать на SSL (SELF_SIGNED_CERT_IN_CHAIN)"
fi

# PM2 restart
echo ""
echo "🔄 Перезапуск PM2..."
pm2 restart all --update-env || echo "⚠️ pm2 restart: проверьте вручную"

echo ""
echo "✅ Деплой завершён. Проверьте: pm2 status && pm2 logs"
echo ""
echo "SEO: robots.txt → frontend/dist/robots.txt; sitemap.xml — GET /sitemap.xml (backend)."
echo "Проверка: curl -sI https://biletvsem.com/robots.txt | head -1"
echo "         curl -sI https://biletvsem.com/sitemap.xml | head -1"
