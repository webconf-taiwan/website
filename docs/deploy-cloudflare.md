# 部署到 Cloudflare Workers（Nuxt 4 SSR）— 實作說明

> 相關檔案：`.github/workflows/deploy.yml`、`wrangler.jsonc`（根目錄）、`nuxt.config.ts` 的 `nitro` 區塊、`.gitignore`。
> 部署目標：Worker `webconf-2026` → `2026.webconf.tw`，跟 `2013`～`2025.webconf.tw` 在同一個 Cloudflare 帳號。
> 正式網域 `webconf.tw` 目前仍由 Zeabur 從同一個 `2026` 分支部署（`www.webconf.tw` 由
> `server/middleware/canonical-host.js` 301 轉回 apex）。

以 **Cloudflare Workers**（不是 Pages）跑真正的 SSR，設定用 **`wrangler.jsonc` 進版控**，
由 **GitHub Actions**（`.github/workflows/deploy.yml`）在 push 到 `2026` 時自動 build 並部署。
全程不需要在本機打 wrangler 指令。

---

## 1. 為什麼是 Workers 而不是 Pages / 靜態

先說實話：**目前這個 app 用 `nuxt generate` 產出的結果幾乎等價。** 全 repo 沒有 `server/` 目錄、
沒有任何 `useFetch`/`useAsyncData`，`app/pages/people.vue` 的 `$fetch` 也都在 `onMounted` 裡（client
only）。所以今天上 Workers 並不會比靜態多渲染任何東西。

選 Workers 的理由是**之後**：`app/utils/fetch.js` 已經寫好 SSR/CSR 分流的 base URL 選擇
（`import.meta.server ? config.APP_API : config.public.APP_API`）與 WordPress 的 `preview_id`
慣例。等內容接上 CMS，這套要能在伺服器端跑才有意義 —— 那時候不用再搬一次家。

至於 **Pages vs Workers**：Cloudflare 已經把 Workers 當主線在推，Pages 進入維護模式，
新專案沒有理由選 Pages。

---

## 2. `wrangler deploy` 讀的是 build 產生的設定

`deploy.yml` 的最後一步是在根目錄跑 `wrangler deploy`，但它讀到的不是根目錄的 `wrangler.jsonc`，
而是 Nitro build 完產生的那一份。

build 時的實際流程（nitropack 2.13.4，`node_modules/nitropack/dist/presets/cloudflare/utils.mjs`）：

1. `writeWranglerConfig()` 用 `findNearestFile` 讀根目錄的 `wrangler.jsonc`
2. 跟 Nitro 算出來的 `main` / `assets` 用 `defu` 合併
   （順序 `defu(overrides, ctxConfig, userConfig, defaults)` — 你寫的值贏過 Nitro 的預設）
3. 產出 `.output/server/wrangler.json`
4. 再寫 `.wrangler/deploy/config.json` 指向它 —— 這是 Cloudflare 的
   **redirected configuration** 機制
5. 之後在根目錄跑 `wrangler deploy` 就會自動跟著走（log 會印出 `Using redirected Wrangler configuration.`）

### ⚠️ `main` 和 `assets` 不要寫進 `wrangler.jsonc`

只有 Nitro 知道 build 完的路徑。你寫了會被強制覆蓋並跳警告。它會自己填：

```json
"main":   "index.mjs",
"assets": { "binding": "ASSETS", "directory": "../public" }
```

---

## 3. 設定檔

### `nuxt.config.ts`

```ts
nitro: {
  preset: 'cloudflare_module',
  cloudflare: {
    deployConfig: true,
    nodeCompat: true
  }
}
```

- **`cloudflare_module`** — Workers + static assets 的 preset，輸出
  `.output/server/index.mjs` + `.output/public/`。
- **`deployConfig: true`** — 關鍵。`writeWranglerConfig()` 只在它為 true 時才跑。Nitro 只有偵測到
  Workers Builds（std-env 的 provider 是 `cloudflare_workers`）時才會自動打開，**GitHub Actions 與本機
  都不會**。拿掉的話 `.wrangler/deploy/config.json` 不會產生，`wrangler deploy` 改讀根目錄沒有 `main`
  的 `wrangler.jsonc`，直接失敗在 `Missing entry-point to Worker script or to assets directory`。
- **`nodeCompat: true`** — 自動補上 `nodejs_compat` + `no_nodejs_compat_v2` flags。

### `wrangler.jsonc`

`name` 決定預設網址 `webconf-2026.<子網域>.workers.dev`。`routes` 裡的 `custom_domain: true`
會在 deploy 當下於 `webconf.tw` zone 建立 DNS 記錄並簽憑證 —— **DNS 不用手動加記錄**。
正式站 `webconf.tw` 還在 Zeabur，切換之前**不要**把它加進 `routes`。

### `package.json`

`wrangler` 進 devDependencies（目前 4.120.0），`deploy.yml` 用的是 `./node_modules/.bin/wrangler`，
版本跟著 `yarn.lock` 走，不會無聲漂移；順便讓 `wrangler.jsonc` 的 `$schema` 在編輯器裡生效。

### `.gitignore`

加 `.wrangler`（build 產生的 deploy config，不進版控）。`wrangler.jsonc` 本身**要**進版控。

---

## 4. 🔥 最大的地雷：環境變數必須是「build 時」變數

`nuxt.config.ts` 是在 **build 階段**讀 `process.env`，不是 runtime：`app.baseURL`、`app.head` 的
title / description / lang / og:locale / robots、`runtimeConfig` 的預設值，全部都是。

而 `.env` 有進 `.gitignore`，CI 拿不到。所以這些寫在 `deploy.yml` 裡 `yarn build` 那一步的 `env:`，
跟 Worker 的 runtime variables 是**兩個不同的地方**。這些值都不是秘密，直接進版控。

### 特別是 `APP_BASE_URL`

漏設的話 `app.baseURL` 會變成**字串 `"undefined"`**，Nitro 的 publicDir 變
`.output/public/undefined/`，而 assets directory 是用 baseURL 的路徑段數反推的
（`utils.mjs` 裡的 `"..".repeat(...)`）—— 結果是**整站 404，而且 build 完全不報錯**。
這是最難查的一種壞法。`deploy.yml` 在 build 之後有一步 **Check build output**，
看到 `.output/public/undefined/` 就中止，不會部署上去。

| 變數 | 值 | 備註 |
|---|---|---|
| `APP_BASE_URL` | `/` | **漏了整站 404** |
| `APP_URL` | `https://2026.webconf.tw` | og / canonical / sitemap / llms.txt 的網址都從這裡來 |
| `APP_TITLE` | `WebConf Taiwan 2026` | 對齊 Zeabur 正式站 |
| `APP_DESC` | `WebConf Taiwan 2026` | 對齊 Zeabur 正式站 |
| `APP_DEFAULT_LANG` | `zh-TW` | |
| `APP_API` | `https://2026.webconf.tw/api` | 目前沒人呼叫，先佔位 |
| `WEB_SEARCH` | `NO` | `2026.webconf.tw` 跟 `webconf.tw` 內容相同，要維持 `NO` 避免重複內容，正式站搬過來時才改 `YES`。`NO` → robots.txt `Disallow: /` + 每頁 `noindex, nofollow`，**所有搜尋引擎與 AI 爬蟲（GPTBot、ClaudeBot、PerplexityBot…）都進不來**，llms.txt 與結構化資料等於白做。見 §8「開站檢查」 |
| `SHOW_CONSOLE_LOG` | `NO` | 讓 vite esbuild 清掉 `console.log` / `console.info` |

### Node 與 Yarn 版本

- Node：`deploy.yml` 用 `actions/setup-node` 裝 22。
- Yarn：用 GitHub runner 內建的 Yarn 1.22.22，跟 `package.json` 的 `"packageManager": "yarn@1.22.22"` 一致。

`yarn.lock` 是 **v1 格式**（檔案第二行 `# yarn lockfile v1`），只能用 Yarn 1 裝。換成 Yarn 2 以上，
它會自動「幫你升級」lockfile，然後在 CI 的 immutable 模式下拒絕這個改動，自相矛盾地失敗
（以前用 Workers Builds 時踩過，它的 build image 預設給 Yarn 4）：

```
YN0087: Migrated your project to the latest Yarn version 🚀
YN0028: The lockfile would have been modified by this install, which is explicitly forbidden.
```

驗證方式（本機）：`yarn install --frozen-lockfile` 要能過。

之後若要在**不重 build** 的情況下換 API 位置，可在 `wrangler.jsonc` 的 `vars` 加
`NUXT_APP_API` / `NUXT_PUBLIC_APP_API` 覆蓋 `runtimeConfig`。現階段不需要。

---

## 5. GitHub Actions 部署流程

`.github/workflows/deploy.yml` 在 push 到 `2026` 時觸發，也可以在 GitHub 的 Actions 頁面手動
**Run workflow**（分支選 `2026`），例如剛設好 secret、想不 push 就先部署一次。

1. **Check Cloudflare secrets** —— 少了 `CLOUDFLARE_ACCOUNT_ID` 或 `CLOUDFLARE_API_TOKEN` 就直接失敗
2. checkout → `actions/setup-node`（Node 22、yarn cache）
3. `yarn install --frozen-lockfile` —— 會跑 `postinstall`（`nuxt prepare && node scripts/copy-mediapipe-wasm.mjs`）。
   **這步不能省** —— `public/mediapipe/wasm/` 有進 `.gitignore`，那些 wasm 只存在於 build 當下。
4. `yarn build`，帶 §4 那張表的變數
5. **Check build output** —— 檢查有沒有 `.output/public/undefined/`
6. `wrangler deploy --strict`

Cloudflare token 只交給第 1 步（檢查有沒有設）和第 6 步（部署），install 和 build 都拿不到 ——
`postinstall` 跟第三方套件的 install script 是在 install 那一步跑的。

幾個要知道的地方：

- **跟 Zeabur 互不影響。** 兩邊各自從 `2026` 分支部署，Zeabur 照舊負責 `webconf.tw`。
- **`--strict`**：如果 Worker 最後一次是從 Dashboard 改設定、而且跟 repo 的設定不同，CI 會中止而不是
  直接蓋掉（log 會出現 `Aborting the upload operation because of conflicts`）。設定以 repo 為準，
  Dashboard 上的改動要搬回 `wrangler.jsonc`。
- **各年份共用同一個檔案路徑。** `2013`、`2023`、`2024`、`2025` 分支也各有一支
  `.github/workflows/deploy.yml`，各自只在自己的分支觸發，共用同一組 repo secrets。
  GitHub 是用檔案路徑認 workflow 的，所以 Actions 頁面只會看到一個項目，名稱可能顯示成別年的（例如 `Deploy 2013`）。
- **`cancel-in-progress: true`**：連續 push 時只部署最後一次。

### 舊做法（已不使用）

先前是協作者用自己帳號的 private repo（`deploy/2026-main` 分支）接 Workers Builds，部署到
`webconf2026.jordanttc.com`，原因是當時協作者沒辦法在 org 層級安裝 Cloudflare 的 GitHub App。
現在改由官方 repo 的 GitHub Actions 部署，`wrangler.jsonc` 也改指向 `2026.webconf.tw`。
那條 Workers Builds 如果再被觸發，會在部署階段失敗（那個帳號沒有 `webconf.tw` 這個 zone），
不會影響這邊。

---

## 6. 第一次設定：repo secrets

| Secret | 內容 |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | 部署用的 Cloudflare 帳號 ID |
| `CLOUDFLARE_API_TOKEN` | 下面建立的 API token |

建立 token（權限要壓到最小：repo 是公開的，但**任何有 push 權限的人**都能寫一支 workflow 把 secret 帶出去，
所以要假設 token 可能外流）：

1. Cloudflare Dashboard 的 **Account API tokens** 頁面 → **Create Token**，選 **Edit Cloudflare Workers** 範本。
   用帳號擁有的 Account API token，不要用某個人的 User API token —— 才不會因為那個人離開，CI 就跟著失效。
2. 範本預設勾了 11 個權限（Pages、KV、R2、Containers、CF Agents、Account Settings，
   以及一批標「舊版」的 Workers Scripts／CI／Observability／Tail），**全部取消**，只留下兩條：

   | 權限群組 | 權限 | 範圍 |
   |---|---|---|
   | Developer Platform → **Workers**（新版角色，不是「舊版」的 Workers Scripts） | **Editor** | 整個帳戶 |
   | Developer Platform → **Workers Routes**（zone 層級） | **Edit** | 只選 `webconf.tw` |

   檢閱頁面應該只看到兩項：「整個帳戶：Workers Editor」與「webconf.tw：Workers Routes Write」。
3. 設到期時間，到期前換新的
4. 存進 repo（會提示貼上 token，不會留在 shell history）：

   ```bash
   gh secret set CLOUDFLARE_API_TOKEN -R webconf-taiwan/website
   ```

5. 到 Actions 頁面手動跑一次（分支選 `2026`），或直接 push 到 `2026`：

   ```bash
   gh workflow run deploy.yml -R webconf-taiwan/website --ref 2026
   ```

### 這支 token 實際能做什麼

不要誤會成「只能動 webconf」：

- **能**：讀取、更新、部署帳號裡**所有既有**的 Worker —— 包括跟 webconf 無關、掛在其他網域上的 Worker。
  Dashboard 目前沒有把 Workers 角色限定到個別 Worker 的選項。
- **能**：在 `webconf.tw` 這個 zone 建立／更新／移除 Worker 的 route 與 custom domain
  （custom domain 會自動建立它需要的 DNS 記錄）。
- **不能**：建立或刪除 Worker。新增年份時要先用有權限的帳號建好 Worker，CI 才部署得上去。
- **不能**：碰 KV、R2、D1、Pages、Containers 等其他產品；不能直接編輯 DNS 記錄；不能改其他網域的設定。

要真正只限 webconf，得把 webconf 搬到獨立的 Cloudflare 帳號。

---

## 7. 已知風險

- **22.8MB 的 wasm 貼著上限。** `.output/public/_nuxt/ort-wasm-simd-threaded.*.wasm`，來自
  `onnxruntime-web@1.21.0`（被 `app/pages/people.vue` 的 `@imgly/background-removal` 拉進來）。
  Cloudflare **單檔上限 25 MiB**，只剩約 9% 餘裕 —— `onnxruntime-web` 一升版就可能直接部署失敗。
  版本現在是釘死的，**不要動**。
- **檔案數** 59 個，免費方案上限 20,000，沒問題。
- **不要加 COOP / COEP headers。** `people.vue` 的 `@imgly/background-removal` 沒有設
  `publicPath`，模型是從 imgly 的 CDN 抓的；字型也是外部載入。加了 `require-corp` 兩者都會壞。
  （這是 `@imgly` 和 `@mediapipe` 的又一個差別 —— 後者 wasm/模型自架，見 `greenscreen.md`。）
- **Worker script 大小**：免費方案 3 MiB gzip、付費 10 MiB。因為 `@imgly` / `@mediapipe` 都是在
  `onMounted` 裡動態 import，理論上只會進 client bundle；build 後仍要確認 `.output/server` 沒被汙染。
- **`_headers`** Workers 原生支援，Nitro 會依 `routeRules` 產生 `.output/public/_headers`。
  `nuxt.config.ts` 沒有自訂 `routeRules`，但 Nuxt 內建了 `/_nuxt/*` 的
  `cache-control: public, max-age=31536000, immutable`，所以產出的是那三條而不是空檔 —— 正常。

---

## 8. 驗證

### 本機 build

用 `deploy.yml` 裡同一組變數：

```bash
APP_BASE_URL=/ APP_URL=https://2026.webconf.tw \
APP_TITLE="WebConf Taiwan 2026" APP_DESC="WebConf Taiwan 2026" APP_DEFAULT_LANG=zh-TW \
APP_API=https://2026.webconf.tw/api WEB_SEARCH=NO SHOW_CONSOLE_LOG=NO \
yarn build
```

要看到：

```bash
cat .output/server/wrangler.json       # 含 main / assets / nodejs_compat，routes 是 2026.webconf.tw
cat .wrangler/deploy/config.json       # 指向上面那份
ls .output/public/                     # 不能有 undefined/ 目錄
find .output/public -size +20M         # 確認沒有檔案逼近 25 MiB
du -sh .output/server                  # server bundle 沒被 wasm 汙染
npx wrangler deploy --dry-run          # 要印出 Using redirected Wrangler configuration；不會真的部署
```

### 本機預覽

```bash
npx wrangler dev    # 會自動跟著 .wrangler/deploy/config.json 走
```

### CI

```bash
gh run list -R webconf-taiwan/website --branch 2026 -L 5   # 最近幾次部署
gh run watch -R webconf-taiwan/website                     # 盯著正在跑的那次
```

### 線上

- `curl -s https://2026.webconf.tw | head -50` — HTML 裡要看得到實際內容
  （證明是 SSR，不是空殼）
- `curl -s https://2026.webconf.tw/sitemap.xml | grep -o '<lastmod>[^<]*' | head -1` —
  `lastmod` 是 build 當下的時間，拿來確認線上跑的是不是剛部署的那一版
- 逐頁開 `/`、`/about`、`/contact`、`/people`、`/greenscreen`
- `/people` 與 `/greenscreen` 開 DevTools Network，確認 wasm / 模型載得到、Console 沒錯
- 測試站確認 response 裡有 `noindex, nofollow`

### 開站檢查（正式站 `WEB_SEARCH=YES` 之後）

改完 build variable 要**重新 build**（是 build 時讀的，只改 runtime vars 沒用）。

```bash
curl -s https://webconf.tw/robots.txt          # 要是 Allow: / 並帶 Sitemap: 行，不能是 Disallow: /
curl -s https://webconf.tw/ | grep -o '<meta name="robots"[^>]*>'   # 不能出現 noindex
curl -s https://webconf.tw/ | grep -o '<link rel="canonical"[^>]*>' # 要是 https://webconf.tw/
curl -sI https://www.webconf.tw/agenda | grep -i 'location'         # 301 → https://webconf.tw/agenda
curl -s https://webconf.tw/sitemap.xml | grep -o '<loc>[^<]*'
curl -s https://webconf.tw/llms.txt | head
```

全部對了再到 Google Search Console／Bing Webmaster Tools 提交 `https://webconf.tw/sitemap.xml`
（Bing 的索引也是 ChatGPT 搜尋的來源之一）。

---

## 9. 排查對照表

| 症狀 | 原因 |
|---|---|
| **Check Cloudflare secrets** 步驟失敗 | repo 沒設 `CLOUDFLARE_API_TOKEN` 或 `CLOUDFLARE_ACCOUNT_ID`（Settings → Secrets and variables → Actions），見 §6 |
| Install 階段 `YN0028: The lockfile would have been modified` | 用了 Yarn 2 以上去讀 v1 lockfile，見 §4「Node 與 Yarn 版本」 |
| 全站 404、資產路徑多一層 `/undefined/` | `deploy.yml` 的 build env 漏了 `APP_BASE_URL=/`（正常會先被 Check build output 擋下） |
| `<title>` 顯示 `undefined` | 漏了 `APP_TITLE`（其他 `APP_*` 同理） |
| `<html>` 沒有 `lang`、`og:locale` 消失 | 漏了 `APP_DEFAULT_LANG=zh-TW` |
| favicon / manifest 抓不到，href 是 `//favicon.ico` | `APP_BASE_URL` 的結尾斜線和路徑的開頭斜線疊成 `//`，被當成 protocol-relative URL（`https://favicon.ico/`）。`nuxt.config.ts` 用 `assetBase` 去尾斜線處理，不要改回 `process.env.APP_BASE_URL` 直接拼 |
| 部署失敗，訊息提到單檔大小 | ORT wasm 超過 25 MiB，檢查 `onnxruntime-web` 是否被升版 |
| `Missing entry-point to Worker script or to assets directory` | `nitro.cloudflare.deployConfig` 沒開，build 沒產生 `.wrangler/deploy/config.json` |
| `main`/`assets is overridden` 警告 | `wrangler.jsonc` 裡誤寫了 `main` 或 `assets`，刪掉 |
| `Aborting the upload operation because of conflicts` | `--strict` 擋下：Worker 最後一次是從 Dashboard 改設定，跟 repo 的不同。把改動搬回 `wrangler.jsonc` |
| deploy 時出現 `Authentication error [code: 10000]` | token 失效、不屬於 `CLOUDFLARE_ACCOUNT_ID` 那個帳號，或權限不夠，見 §6 |
| `/people` 去背失敗但本機正常 | imgly CDN 被擋，或誤加了 COEP header |
| push 了卻沒觸發部署 | push 的不是 `2026` 分支，或那個 commit 裡沒有 `.github/workflows/deploy.yml` |
| 搜尋引擎收錄了測試站 | `WEB_SEARCH` 不是 `NO` |
| 正式站搜尋不到、AI 回答不引用 | 正式站的 `WEB_SEARCH` 還是 `NO`（看 `robots.txt` 是不是 `Disallow: /`） |
| 同名換圖後訪客看到舊圖 | `public/_headers` 給靜態檔 7 天快取，換圖要改檔名 |
