// https://nuxt.com/docs/api/configuration/nuxt-config
import path from 'node:path'
import { readdirSync, readFileSync } from 'node:fs'
import { createSvgIconsPlugin } from 'vite-plugin-svg-icons'
// 全站 SEO 資料（站名、描述、各頁標題、哪些頁不收錄）的唯一來源，頁面端用 usePageSeo 讀同一份。
// ⚠️ 用 readFileSync 而不是 import：nuxt dev 改 config 時是在「同一個 Node process」裡重載，
// import 進來的 JSON 會被 Node 的模組快取留住 —— seo.json 加了新欄位，重載後讀到的仍是舊版
// （實際踩過：新增 site.og_image 後整站 500「Cannot read properties of undefined」）。
const seo = JSON.parse(readFileSync(path.resolve(process.cwd(), 'app/constants/data/seo.json'), 'utf8'))

// seo.json 裡標 noindex 的頁 → route rule。
// ⚠️ 一定要走 route rule 而不是頁面裡的 useHead robots meta：只有 route rule 會同時被
// nuxt-robots（robots.txt + meta）與 nuxt-sitemap 讀到。實測 useHead 那條 meta 有生效、
// 但 sitemap.xml 仍然收錄了那一頁。
const noindexRules = Object.fromEntries(
  Object.entries(seo.pages)
    .filter(([, page]) => page.noindex)
    .map(([route]) => [route, { robots: false }])
)

// app/pages 底下的頁面全部預先產生（新增頁面會自動納入），除了 SSR_ONLY_PAGES。
// ⚠️ 排除的是 setup 讀 route.query、而且會改變 SSR 輸出的頁（?debug、?mode、?effect…）：
// 預先產生的 HTML 看不到 query，帶參數進來會 hydration 對不上。這幾頁是現場裝置／實驗頁，流量小，留在 Worker 即時渲染。
// 動態路由（檔名含 [ ]）沒有固定網址，也不在這裡。
const SSR_ONLY_PAGES = ['echo', 'wall', 'venue-cellular-lab']
const prerenderRules = Object.fromEntries(
  readdirSync(path.resolve(process.cwd(), 'app/pages'))
    .filter(file => file.endsWith('.vue') && !file.includes('['))
    .map(file => file.replace(/\.vue$/, ''))
    .filter(name => !SSR_ONLY_PAGES.includes(name))
    .map((name) => {
      const route = name === 'index' ? '/' : `/${name}`
      // ⚠️ 要併入 noindexRules 同一條路由的設定：routeRules 是物件展開，同 key 後面會整個蓋掉前面，
      // 直接展開的話 /contact 等頁的 robots:false 會消失、變成可被收錄。
      //
      // ⚠️ 要收錄的頁必須在這裡標 site.indexable。能不能收錄原本是 runtime 依「請求網域」決定
      // （下面 site.multiTenancy：只有 webconf.tw 可索引），但預先產生是 build 時跑的，
      // 那時 WEB_SEARCH=NO、網域也不是 webconf.tw —— 不標的話 robots meta 會被寫死成
      // noindex, nofollow，整站從搜尋結果消失（本機 build 實測過）。
      // 靜態 HTML 每個網域拿到的都是同一份，2026／www 也會是 index；重複內容由 canonical
      // （固定指向 APP_URL）與 runtime 的 robots.txt（那兩個網域仍是 Disallow）擋。
      const rule = noindexRules[route] || { site: { indexable: true } }
      return [route, { ...rule, prerender: true }]
    })
)

// app.baseURL 需要結尾的斜線（'/'），但拼接資源路徑時要去掉，
// 否則 '/' + '/favicon.ico' = '//favicon.ico'，那是 protocol-relative URL，
// 瀏覽器會當成 https://favicon.ico/ 這個「主機」去抓，全部失效。
const assetBase = `${process.env.APP_BASE_URL || '/'}`.replace(/\/+$/, '')
const ogImageUrl = `${(process.env.APP_URL || '').replace(/\/+$/, '')}${assetBase}${seo.site.og_image.src}`

export default defineNuxtConfig({
  ssr: true,

  compatibilityDate: '2026-05-19',

  // ⚠️ 這個檔案原本有「兩個」nitro 鍵（這裡一個、檔案末端一個 compressPublicAssets），
  // 而物件字面量後面的會整個覆蓋前面的 —— 所以下面這些設定一直是被丟掉的。
  // 症狀：本機 `nuxt build` 印的是 `Nitro preset: node-server`，不是這裡寫的
  // cloudflare_module，而且 nodeCompat / deployConfig 都沒有生效。
  // CF CI 上因為平台自己會帶 preset 所以 build 仍然會過，才一直沒被發現。
  // 已經合併成一個，別再拆開。
  nitro: {
    // Cloudflare Workers（含 static assets）。輸出 .output/server/index.mjs + .output/public
    preset: 'cloudflare_module',
    cloudflare: {
      // 讓 build 產生 .output/server/wrangler.json 與 .wrangler/deploy/config.json，
      // 根目錄的 wrangler.jsonc 會被讀進來合併。Nitro 只在 Workers Builds 上會自動打開，
      // GitHub Actions 與本機都不會 —— 拿掉的話 deploy.yml 的 wrangler deploy 會改讀根目錄
      // 沒有 main 的 wrangler.jsonc，失敗在「Missing entry-point」。
      deployConfig: true,
      nodeCompat: true
    },
    // ⚠️ 不要開 compressPublicAssets。Workers Static Assets 不會拿預先壓好的 .br/.gz 回應，
    // 邊緣自己會壓縮；開了只是讓 build 用 brotli 硬壓 40MB 的 mediapipe wasm/模型（實測多 30s～2min），
    // 還多上傳 57 個檔、29MB。
    compressPublicAssets: false,
    prerender: {
      // 預先產生的頁輸出成 agenda.html 而不是 agenda/index.html。
      // Workers Static Assets 預設（auto-trailing-slash）遇到 agenda/index.html 會把 /agenda 307 到 /agenda/：
      // canonical 與站內連結都是沒有斜線的，而且 public/_headers 的 /speakers/*、/sponsors/*
      // （圖片目錄的 7 天快取）會連 /speakers/ 這個頁面一起套用。
      autoSubfolderIndex: false
    }
  },

  modules: [
    '@nuxt/eslint',
    '@nuxt/fonts',
    '@pinia/nuxt',
    '@nuxtjs/tailwindcss',
    '@nuxtjs/seo',
    '@vueuse/nuxt'
  ],

  // 全站字型唯一來源：@nuxt/fonts 在 build 時把 Google Fonts 抓下來自託管到 /_fonts/
  // （同源、immutable 長快取、不阻塞渲染）。⚠️ 別再在 app.head 加 Google Fonts 的 <link>：
  // 之前兩邊同時存在，同一套字被下載兩次（33 個字型檔、2.3 MB），Google 那支 CSS 還阻塞首屏。
  //
  // ⚠️ 字重要對齊設計稿的 16 個文字樣式（Figma 變數 en/* zh/* common/*），少一個就會
  // 變成瀏覽器合成的假粗體 —— CJK 襯線體的合成粗體會把字腔塞死，跟真 Bold 差很多。
  //   Noto Serif TC 500  zh/display、zh/h1～h5 都是 Medium（講者名、FAQ 問題、hero 場地日期）
  //   Noto Serif TC 700  講者名中文 font-bold；font-en-serif 裡的中文字也會掉到這套
  //   Noto Sans TC 400   zh/body_lg zh/body_md zh/btn
  //   Noto Sans TC 500   font-medium 的按鈕、標籤
  //   Inria Serif        en/* 全部是斜體為主，400/700 × normal/italic
  //   IBM Plex Mono      common/*（數字、座標、標籤）400/500
  // 全站只用 font-normal / font-medium / font-bold（grep 過），要加字重記得同步這裡。
  fonts: {
    families: [
      { name: 'Noto Serif TC', provider: 'google', weights: [400, 500, 700], styles: ['normal'] },
      { name: 'Noto Sans TC', provider: 'google', weights: [400, 500], styles: ['normal'] },
      { name: 'Inria Serif', provider: 'google', weights: [400, 700], styles: ['normal', 'italic'] },
      { name: 'IBM Plex Mono', provider: 'google', weights: [400, 500], styles: ['normal'] }
    ]
  },

  // @nuxtjs/seo 統一管理 robots / sitemap / schema.org / og:image / canonical。
  // indexable 綁現有 WEB_SEARCH 開關：機器人 meta、robots.txt、sitemap 收錄都跟著這顆旗標走，
  // 不用再各處各自判斷一次。
  site: {
    url: process.env.APP_URL,
    name: seo.site.name,
    description: seo.site.description,
    defaultLocale: process.env.APP_DEFAULT_LANG,
    indexable: process.env.WEB_SEARCH === 'YES',
    // 正式站（Zeabur）沒有設 APP_URL／WEB_SEARCH，build 時判斷不到網域，
    // 改依「請求網域」決定：只有 webconf.tw 可索引（runtime 優先序高於上面的 config）。
    // 2026.webconf.tw、www.webconf.tw 與測試站維持不收錄，避免重複內容。
    multiTenancy: [
      { hosts: ['webconf.tw'], config: { indexable: true } }
    ]
  },

  // 分享圖用靜態 public/og.jpg（見下方 app.head），不需要動態產圖。
  // 關掉才不會把 takumi wasm（3.5MB）打包進 server bundle。
  ogImage: {
    enabled: false
  },

  // sitemap 每筆網址補 <lastmod>，讓搜尋引擎知道哪些頁最近更新過。
  // 值是「build 當下」的時間：nuxt.config 只在 build 時執行一次，所以同一版部署內固定不變。
  // ⚠️ 不要改用 autoLastmod：sitemap 是 runtime 產生的，autoLastmod 會填「每次請求的時間」，
  // 等於每次爬都說全站剛改過，Google 判定不可信後會整個忽略 lastmod。
  sitemap: {
    defaults: {
      lastmod: new Date().toISOString()
    }
  },

  schemaOrg: {
    identity: {
      type: 'Organization',
      name: seo.site.organization,
      logo: seo.site.logo,
      sameAs: seo.site.same_as
    }
  },

  // 分享圖全站共用一張靜態圖（public/og.jpg，設定在 seo.json 的 site.og_image），
  // 寫在下面 app.head 的 meta。不再用 nuxt-og-image 依各頁自動產卡片圖。
  routeRules: {
    // 不收錄的頁（開發用、現場裝置、建置中）統一在 seo.json 的 pages[*].noindex 設定
    ...noindexRules,
    // 頁面在 build 時預先產生成靜態 HTML，由 Workers Static Assets 直接回應、不進 Worker。
    // 原本每個請求都在 Worker 裡即時 SSR，活動當天流量大時撞到 Error 1102（Worker exceeded resource limits）。
    // 資料全是 build 時就固定的 JSON（見 useSiteData.js），預先產生不會讓內容過期。
    ...prerenderRules
  },

  app: {
    baseURL: `${process.env.APP_BASE_URL}`,
    head: {
      title: seo.site.name,
      htmlAttrs: {
        lang: process.env.APP_DEFAULT_LANG
      },
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'format-detection', content: 'telephone=no' },
        {
          name: 'description',
          content: seo.site.description
        },
        {
          property: 'og:locale',
          content: process.env.APP_DEFAULT_LANG?.replace('-', '_')
        },
        // 分享圖：og:image 必須是絕對網址，所以接上 APP_URL
        { property: 'og:image', content: ogImageUrl },
        { property: 'og:image:width', content: String(seo.site.og_image.width) },
        { property: 'og:image:height', content: String(seo.site.og_image.height) },
        { property: 'og:image:alt', content: seo.site.og_image.alt },
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:image', content: ogImageUrl }
      ],
      link: [
        { rel: 'icon', sizes: '32x32', href: `${assetBase}/favicon.ico` },
        { rel: 'icon', type: 'image/svg+xml', href: `${assetBase}/favicon.svg` },
        { rel: 'apple-touch-icon', href: `${assetBase}/apple-touch-icon.png` },
        { rel: 'manifest', href: `${assetBase}/manifest.webmanifest` }
      ],
      noscript: [{ innerHTML: '此網站需要開啟 JavaScript' }]
    }
  },

  runtimeConfig: {
    APP_API: process.env.APP_API,
    public: {
      APP_TITLE: process.env.APP_TITLE,
      APP_DESC: process.env.APP_DESC,
      APP_URL: process.env.APP_URL,
      APP_BASE_URL: process.env.APP_BASE_URL,
      APP_DEFAULT_LANG: process.env.APP_DEFAULT_LANG,
      WEB_SEARCH: process.env.WEB_SEARCH,
      APP_API: process.env.APP_API
    }
  },

  css: ['~/assets/css/tailwind.css'],

  // ⚠️ 一定要關掉 cssPath：模組預設找 <rootDir>/assets/css/tailwind.css，Nuxt 4 的檔案在 app/ 底下找不到，
  // 就會「另外」再注入一份 node_modules/tailwindcss/tailwind.css。@nuxt/fonts 會對每個 CSS 檔各注入一次
  // @font-face，結果 entry CSS 裡 Noto Serif/Sans TC 那 500 多條宣告整份重複（entry.css 1.2MB，一半是重複）。
  // 我們的 tailwind.css 已經由上面的 css 陣列載入，模組這邊不需要再注入。
  tailwindcss: {
    cssPath: false
  },

  vite: {
    optimizeDeps: {
      include: [
        'class-variance-authority',
        'gsap',
        'lenis',
        // 綠幕即時分割：動態載入，預打包成單一 chunk，dev 才不會 @fs 404（wasm/模型從 public/mediapipe 自架載入）
        '@mediapipe/tasks-vision'
      ]
    },
    esbuild: {
      pure: process.env.SHOW_CONSOLE_LOG === 'YES' ? [] : ['console.log', 'console.info']
    },
    plugins: [
      createSvgIconsPlugin({
        iconDirs: [path.resolve(process.cwd(), 'app/assets/icons')],
        symbolId: '[dir]/[name]',
        customDomId: '__svg__icons__dom__'
      })
    ]
  },

  build: {
    transpile: ['gsap', 'lenis']
  },

  devtools: {
    enabled: true
  },
})
