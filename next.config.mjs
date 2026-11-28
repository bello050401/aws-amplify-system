import {readFileSync} from 'node:fs';
// Only non-secret resource names. Backend Lambdas receive these through IAM
// deployment environment; the web build receives them after backend deployment.
let inventoryHistoryConfig, systemErrorsConfig;
try { const custom=JSON.parse(readFileSync(new URL('./amplify_outputs.json',import.meta.url),'utf8')).custom; inventoryHistoryConfig=custom?.inventoryEdits; systemErrorsConfig=custom?.systemErrors; } catch {}
/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    // BASE serves item images from more than one Akamai-fronted host —
    // confirmed via a real /1/items response returning base-ec2.akamaized.net
    // (see extractImageUrls in lib/base/client.real.ts and
    // docs/NOTES_BASE_API.md), while the public shop page itself references
    // baseec-img-mng.akamaized.net. Both are allowed rather than guessing
    // which one a given account/region gets.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "baseec-img-mng.akamaized.net",
      },
      {
        protocol: "https",
        hostname: "base-ec2.akamaized.net",
      },
    ],
  },
  // Listing action requires the logo in the server bundle.
  outputFileTracingIncludes: {
    "/api/inventory/partner-catalog/wholesale": ["./public/fonts/NotoSansJP-Regular.ttf"],
    "/inventory/[id]/listing": ["./public/bello-interior-listing-logo.png"],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },

  /**
   * LINE webhookの受信保存が使うDynamoDBテーブル名を、ビルド時に
   * サーバーバンドルへ埋め込む。
   *
   * ## なぜ必要か(推測ではなく実測)
   *
   * Amplifyコンソールに設定した環境変数は**ビルドには渡るが、Next.jsの
   * SSRランタイムのprocess.envには現れない**。Stagingへ正しい署名付きの
   * 本物のwebhookリクエストを送ったところ、CONVERSATION_TABLE_NAME /
   * MESSAGE_TABLE_NAME をコンソールに設定済みであるにもかかわらず
   *   500 {"ok":false,"failed":1,"reasons":["TABLE_NOT_CONFIGURED"]}
   * が返った(2026-08-31、job 105)。実行時には両方とも空だった。
   *
   * ## なぜ .env.production ではなくここか
   *
   * amplify.ymlの `artifacts.baseDirectory` は `.next` で、リポジトリ
   * 直下に書き出した `.env.production` が実行環境まで運ばれる保証が無い。
   * 一方この `env` はwebpackのDefinePluginでビルド時に**リテラルへ置換**
   * されるため、.next の中だけが配られても値が残る。
   *
   * ## 制約
   *
   * 値はビルド成果物へ焼き込まれる。Amplify側の環境変数を変えたときは
   * 再ビルドが要る。テーブル名は秘密情報ではないので焼き込んで問題ない。
   * **TOKEN類は絶対にここへ書かない** — 従来どおりSecrets Managerから
   * 実行時に取得する(lib/zaico/secretStore.ts等)。
   *
   * 未設定のブランチではキーが省かれ、実行時は undefined のままになる。
   * その場合はwebhookが TABLE_NOT_CONFIGURED を返すので原因が分かる。
   */
  env: {
    // Only nonsecret queue metadata crosses this Web build boundary. Separate
    // build defaults preserve explicit runtime overrides in the shared reporter.
    BELLO_SYSTEM_ERRORS_BUILD_ENABLED: process.env.BELLO_SYSTEM_ERRORS_ENABLED || (systemErrorsConfig?.tableName ? "1" : "0"),
    BELLO_SYSTEM_ERRORS_BUILD_TABLE: process.env.BELLO_SYSTEM_ERRORS_TABLE || systemErrorsConfig?.tableName || "",
    BELLO_SYSTEM_ERRORS_BUILD_RELEASE: process.env.BELLO_SYSTEM_ERRORS_RELEASE || systemErrorsConfig?.release || "unknown",
    BELLO_SYSTEM_ERRORS_BUILD_REGION: process.env.AWS_REGION || process.env.BELLO_SYSTEM_ERRORS_REGION || systemErrorsConfig?.region || "us-west-2",
    ...(inventoryHistoryConfig?.table && inventoryHistoryConfig?.inventoryTable ? {
      INVENTORY_EDIT_JOBS_TABLE: inventoryHistoryConfig.table,
      INVENTORY_HISTORY_TABLE: inventoryHistoryConfig.inventoryTable,
    } : {}),
    // Non-secret gate compiled into SSR, like the other Amplify switches below.
    BELLO_MOBILE_WRITES_ENABLED: process.env.BELLO_MOBILE_WRITES_ENABLED === "true" ? "true" : "false",
    ...(process.env.BELLO_MOBILE_PUBLIC_ORIGIN ? { BELLO_MOBILE_PUBLIC_ORIGIN: process.env.BELLO_MOBILE_PUBLIC_ORIGIN } : {}),
    ...(process.env.CONVERSATION_TABLE_NAME ? { CONVERSATION_TABLE_NAME: process.env.CONVERSATION_TABLE_NAME } : {}),
    ...(process.env.MESSAGE_TABLE_NAME ? { MESSAGE_TABLE_NAME: process.env.MESSAGE_TABLE_NAME } : {}),
    // Mercari中継サーバーのURL。**秘密値ではない**(共有鍵とCAはSecrets
    // Managerにある)。Amplifyの環境変数はSSRランタイムのprocess.envへ届かない
    // ため、上の2つと同じくビルド時にここでリテラルへ埋め込む。
    ...(process.env.MERCARI_RELAY_URL ? { MERCARI_RELAY_URL: process.env.MERCARI_RELAY_URL } : {}),
    // Staging bridge result POST の許可する公開 Origin。非秘密値のみを埋め込み、
    // Amplify SSR がリポジトリ直下の .env.production を運ぶかに依存しない。
    ...(process.env.MERCARI_BRIDGE_PUBLIC_ORIGIN
      ? { MERCARI_BRIDGE_PUBLIC_ORIGIN: process.env.MERCARI_BRIDGE_PUBLIC_ORIGIN }
      : {}),
    // AgentCore Web Search GatewayのURL。これも**秘密値ではない**
    // (認可はIAM。APIキーは存在しない)。同じ理由でビルド時に埋め込む。
    ...(process.env.AGENTCORE_GATEWAY_URL ? { AGENTCORE_GATEWAY_URL: process.env.AGENTCORE_GATEWAY_URL } : {}),
    // 画像登録のDynamoDB/S3接続先。いずれもリソース名・リージョンであり
    // 秘密値ではない。Amplify HostingのSSR実行環境へはApp環境変数が
    // そのまま渡らないため、上記テーブル名と同じ方法でサーバーバンドルへ
    // 埋め込む。認証情報はCompute Roleから取得し、ここには含めない。
    ...(process.env.PHOTO_REGISTRATION_TABLE_NAME
      ? { PHOTO_REGISTRATION_TABLE_NAME: process.env.PHOTO_REGISTRATION_TABLE_NAME }
      : {}),
    ...(process.env.PHOTO_REGISTRATION_INVENTORY_TABLE_NAME
      ? { PHOTO_REGISTRATION_INVENTORY_TABLE_NAME: process.env.PHOTO_REGISTRATION_INVENTORY_TABLE_NAME }
      : {}),
    ...(process.env.PHOTO_REGISTRATION_BUCKET_NAME
      ? { PHOTO_REGISTRATION_BUCKET_NAME: process.env.PHOTO_REGISTRATION_BUCKET_NAME }
      : {}),
    ...(process.env.PHOTO_REGISTRATION_AWS_REGION
      ? { PHOTO_REGISTRATION_AWS_REGION: process.env.PHOTO_REGISTRATION_AWS_REGION }
      : {}),
  },

  /**
   * セキュリティヘッダー。実機(Staging)のレスポンスを確認したところ、
   * HSTS・X-Frame-Options・X-Content-Type-Options・Referrer-Policy の
   * いずれも付いていなかった。認証済みセッションで在庫・売上・顧客
   * メッセージを扱う画面なので、最低限のものだけ足す。
   *
   * Content-Security-Policy は**意図的に入れていない**。この画面は
   * Cognito・AppSync・S3(署名付きURL)・Amplifyのインラインスクリプトへ
   * 同時に依存しており、許可元を実測で洗い出さないまま付けると本番で
   * 静かに壊れる。付けるなら別途、実際の通信先を列挙してからにする。
   *
   * frame-ancestorsの代わりに X-Frame-Options: DENY を使う — この
   * アプリを他サイトへ埋め込む用途は無く、clickjacking(操作の乗っ取り)
   * を防ぐのに追加の調査が要らないため。
   */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Amplify HostingはHTTPSのみで配信するため、HSTSを付けても
          // HTTPでの到達手段を失わない。
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          // 使っていないブラウザ機能は既定で無効にしておく。
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
      {
        // Partner links carry a scoped capability. Do not cache or send it in
        // referrers, including when a recipient follows another same-site link.
        source: "/share/inventory/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive, noimageindex" },
        ],
      },
      {
        // Next's global headers override the route-handler Referrer-Policy.
        // Apply the same capability protection to JSON and direct image views.
        source: "/api/shared-inventory/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive, noimageindex" },
        ],
      },
      {
        // Authenticated staff views are embedded only by our own PWA.
        source: "/:staffView(staff-messages|staff-inventory-edit)",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        // PWAのスキャン検索は同一オリジンから端末カメラを使う。
        // 一律 camera=() では利用者が許可してもブラウザーに拒否される。
        source: "/staff-app/:path*",
        headers: [
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
