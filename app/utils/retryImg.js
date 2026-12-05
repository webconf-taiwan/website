// <img @error="retryImgOnce">：圖片載入失敗時，帶參數重抓一次。
// 載入失敗後瀏覽器不會自己重試，網路斷一下就會一直是破圖（曾有人回報講者照片整排破圖，
// 伺服器端查不到問題）。加上 ?retry= 才不會拿到瀏覽器記住的那次失敗。
// 重抓的網址已經帶 retry=，再失敗就停，不會無限重試。
// Vue 之後換 :src（例如抽屜切換講者）會直接蓋掉這裡改的網址，所以每張圖都有自己的一次機會。
export function retryImgOnce (e) {
  const img = e.target
  const src = img.getAttribute('src')
  if (!src || /[?&]retry=/.test(src)) return
  img.src = `${src}${src.includes('?') ? '&' : '?'}retry=${Date.now()}`
}
