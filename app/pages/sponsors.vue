<script setup>
import galleryConfig from '~/constants/data/sponsors-particle.json'
const { isDesktop, viewportReady } = useViewportMode()
const sponsors = await useSponsorsData()
const byId = new Map(sponsors.items.map(item => [item.id, item]))
const groups = (sponsors.groups || []).map(group => ({
  ...group,
  items: group.item_ids.map(id => byId.get(id)).filter(Boolean),
})).filter(group => group.items.length)
const passionSupporters = sponsors.passion_supporters || []
// 暫時隱藏「熱情贊助」名單，資料與元件保留供日後恢復。
const showPassionSupporters = false
const joinPlate = { ...sponsors.plate, number: showPassionSupporters && passionSupporters.length ? 'VI.' : 'V.', label: 'JOIN US' }
const contentRef = ref(null)
useFadeIn(contentRef)

usePageSeo('/sponsors')
</script>

<template>
  <CommonPlatePage
    class="sponsors-page"
    :plate="joinPlate"
    title="SPONSORS"
    subtitle="贊助廠商"
    aria-label="Sponsors"
    :corner-left="sponsors.corner_left"
    :corner-right="sponsors.corner_right"
    :hero-density="0.6"
    rail-start="body"
    :gallery-config="galleryConfig"
  >
    <template #hero-actions>
      <AtomButton
        data-fade="in"
        class="sponsor-hero-cta mt-6 h-10 shrink-0 lg:mt-8"
        :href="sponsors.sections[0].cta.href"
        :target="sponsors.sections[0].cta.target"
        :rel="linkRel(sponsors.sections[0].cta.target)"
        :text="sponsors.sections[0].cta.label"
        size="sm"
        rounded="none"
        icon="arrow-right-thin"
        icon-position="end"
      />
    </template>

    <template #between="{ desktopMode }">
      <SponsorsPhotoWall :data="sponsors.gallery" />
      <div data-plate-free class="sponsors-directory" :class="{ 'sponsors-directory--gpu': desktopMode === 'gpu' }">
        <ClientOnly>
          <HomeVideoField v-if="viewportReady && !isDesktop" class="sponsors-directory-field" />
        </ClientOnly>
        <div class="sponsors-directory-inner">
          <SponsorsGroup
            v-for="group in groups"
            :id="group.id"
            :key="group.id"
            :title="group.title"
            :mobile-title="group.mobile_title"
            :subtitle="group.subtitle"
            :plate="group.plate"
            :items="group.items"
            :columns="group.columns"
          />
          <SponsorsPassionSponsors v-if="showPassionSupporters" :items="passionSupporters" />
        </div>
      </div>
    </template>

    <div ref="contentRef" class="sponsors-content mx-5 flex flex-col gap-10 pt-8 lg:mx-0 lg:gap-8 lg:pt-0">
      <section
        v-for="section in sponsors.sections"
        :id="section.id"
        :key="section.id"
        :aria-labelledby="`${section.id}-heading`"
        class="sponsor-section flex flex-col gap-6 lg:gap-8 lg:py-8 lg:pl-6"
      >
        <div class="sponsor-section-title flex flex-col gap-2 lg:gap-4">
          <h2 :id="`${section.id}-heading`" data-fade="in" class="text-en-h1 italic">{{ section.title }}</h2>
          <p data-fade="in" class="text-zh-h4">{{ section.subtitle }}</p>
        </div>
        <div class="flex flex-col items-center gap-6 lg:items-start">
          <p data-fade="in" class="sponsor-description w-full max-w-[650px] text-zh-body-lg text-pre-800/[62%]">{{ section.description }}</p>
          <ul class="w-full">
            <li v-for="feature in section.features" :key="feature.en" data-fade="in" class="sponsor-feature border-b border-dashed border-pre-800/35 py-4">
              <div class="flex items-center gap-1">
                <AtomIcon name="plus" class="size-5 shrink-0 text-accent-1" aria-hidden="true" />
                <h3 class="text-en-caption italic">{{ feature.en }}</h3>
              </div>
              <p class="pl-6 text-zh-body-lg">{{ feature.zh }}</p>
            </li>
          </ul>
          <AtomButton
            data-fade="in"
            :href="section.cta.href"
            :target="section.cta.target"
            :rel="linkRel(section.cta.target)"
            :text="section.cta.label"
            class="sponsor-cta h-10"
            size="sm"
            rounded="none"
            icon="arrow-right-thin"
            icon-position="end"
          />
        </div>
      </section>
    </div>
  </CommonPlatePage>
</template>

<style scoped>
.sponsors-directory { position: relative; z-index: 10; isolation: isolate; background: #0a0a0c; }
/* 桌機在減少動態與 GPU 載入／失敗時保留設計稿底圖；就緒後由同一粒子場接續。 */
.sponsors-directory::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: linear-gradient(rgb(0 0 0 / 35%), rgb(0 0 0 / 35%)), url('/figma/sponsors/directory-background.png') 94.13% top / auto 100% no-repeat;
  /* 第二行 image-set 優先載 WebP（481KB，PNG 是 3.8MB）；不認得 image-set type() 的舊瀏覽器會丟掉整行，退回上一行的 PNG。 */
  background: linear-gradient(rgb(0 0 0 / 35%), rgb(0 0 0 / 35%)), image-set(url('/figma/sponsors/directory-background.webp') type('image/webp'), url('/figma/sponsors/directory-background.png') type('image/png')) 94.13% top / auto 100% no-repeat;
}
.sponsors-directory-inner { display: flex; flex-direction: column; gap: 40px; max-width: 1440px; margin: 0 auto; padding: 32px 20px 64px; }
/* Sponsor-specific sizing keeps the reused agenda hero unchanged. */
.sponsors-page :deep([data-plate-rail-note]) { display: none; }
.sponsors-page :deep(.photo-heading h2),
.sponsor-section h2 { font-weight: 400; letter-spacing: 0.02em; }
.sponsors-page :deep(.text-en-caption) { font-weight: 400; }

@media (max-width: 1023px) {
  .sponsors-directory::before { content: none; }
  .sponsors-directory-field { opacity: 0.65; }
  .sponsors-directory-field :deep(video) { height: 100vh; height: 100dvh; }
  .sponsors-directory-inner { position: relative; z-index: 1; }
  /* 有 CTA 的手機 Hero 對齊 Figma；slot 的 8px gap 加上 mt-6 共留 32px。 */
  .sponsors-page :deep([data-plate-hero-mobile] > .flex:not([data-plate-mobile-corner])) { top: 186.5px; }
  .sponsors-page :deep(.sponsor-hero-cta) { font-weight: 500; }
  .sponsors-page :deep(.sponsor-cta),
  .sponsors-page :deep(.sponsor-hero-cta) { padding-left: 20px; padding-right: 12px; }

  .sponsor-section + .sponsor-section {
    border-top: 1px solid rgb(239 230 210 / 35%);
    padding-top: 24px;
  }
}

@media (min-width: 1024px) {
  .sponsors-directory--gpu { background: transparent; }
  /* 粒子從照片牆延續下來，這裡不再蓋設計稿靜態底圖用的 35% 黑：會把整區粒子壓暗，並在區塊上緣切出一條明暗分界。 */
  .sponsors-directory--gpu::before { content: none; }
  .sponsors-directory-inner { gap: 60px; padding: 60px 60px 120px; }
  .sponsors-page :deep([data-plate-body]) { position: relative; }
  .sponsors-page :deep([data-plate-body])::before,
  .sponsors-page :deep([data-plate-body])::after {
    content: '';
    position: absolute;
    border-top: 1px solid rgb(239 230 210 / 35%);
    pointer-events: none;
  }
  .sponsors-page :deep([data-plate-body])::before {
    top: 60px;
    left: 60px;
    right: 60px;
  }
  .sponsors-page :deep([data-plate-body])::after {
    bottom: 0;
    left: 0;
    right: 0;
  }
  .sponsors-page :deep([data-plate-body] > aside) { padding-top: 92px; }
  .sponsors-page :deep([data-plate-hero-desktop] [data-plate-title] > span + span) { letter-spacing: 0.02em; }
  .sponsors-page :deep([data-plate-hero-desktop] a),
  .sponsor-cta { padding-left: 20px; }

  .sponsor-section + .sponsor-section { box-shadow: inset 0 1px rgb(239 230 210 / 35%); }
  .sponsor-section-title { min-height: 127px; }
  .sponsor-section:first-child .sponsor-description { min-height: 145px; }
  .sponsor-section:last-child .sponsor-description { min-height: 116px; }
  .sponsor-feature {
    min-height: 81px;
    border-bottom: 0;
    background-image: linear-gradient(to right, rgb(239 230 210 / 35%) 50%, transparent 0);
    background-size: 4px 1px;
    background-repeat: repeat-x;
    background-position: bottom;
  }
}
</style>
