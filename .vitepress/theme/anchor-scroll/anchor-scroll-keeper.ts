// URL の # が指す見出しを開いたとき、見出しより上の図や画像が後から描画されても、見出しを画面の上に置いたままにするコンポーネント。
//
// - VitePress は、ページを開いた時点の位置へ 1 回だけスクロールする。図（Mermaid と D2）はブラウザで後から描画し、
//   画像は読み込むまで高さがないので、上の要素が伸びると見出しが下に押し出される。
// - 本文の高さが変わるたびに、見出しへスクロールし直す。利用者がスクロールなどを始めたら、その操作を優先してやめる。
import { defineComponent, onBeforeUnmount } from 'vue';
import { getScrollOffset, onContentUpdated } from 'vitepress';

const CONTENT_SELECTOR = '.vp-doc';
/**
 * 利用者が自分で画面を動かし始めたと見なす操作
 */
const USER_INPUT_EVENTS = [
  'wheel',
  'touchstart',
  'keydown',
  'pointerdown',
] as const;
/**
 * スクロールし直すのをやめるまでの時間（ミリ秒）。図のライブラリーの読み込みを待てる長さにする
 */
const KEEP_MILLISECONDS = 10000;

export const AnchorScrollKeeper = defineComponent({
  name: 'AnchorScrollKeeper',
  /**
   * ページの本文が入れ替わるたびに、# が指す見出しを画面の上に置いたままにし始める。何も描画しない。
   */
  setup()
  {
    let stopKeeping: (() => void) | null = null;

    onContentUpdated(() => {
      stopKeeping?.();
      stopKeeping = keepAnchorInView();
    });
    onBeforeUnmount(() => stopKeeping?.());

    return () => null;
  },
});

/**
 * 本文の高さが変わるたびに、# が指す見出しへスクロールし直す。
 *
 * @returns スクロールし直すのをやめる関数
 */
function keepAnchorInView(): () => void
{
  const content = document.querySelector(CONTENT_SELECTOR);
  if (location.hash === '' || content === null) {
    return () => {};
  }

  const observer = new ResizeObserver(() => scrollToAnchor());
  observer.observe(content);
  const timer = setTimeout(stop, KEEP_MILLISECONDS);
  for (const eventName of USER_INPUT_EVENTS) {
    window.addEventListener(eventName, stop, { passive: true });
  }

  /**
   * 監視とタイマーを外す。
   */
  function stop(): void
  {
    observer.disconnect();
    clearTimeout(timer);
    for (const eventName of USER_INPUT_EVENTS) {
      window.removeEventListener(eventName, stop);
    }
  }

  return stop;
}

/**
 * # が指す要素を、ヘッダーの下に来る位置へスクロールする。位置の計算は、VitePress がリンクで移るときと同じにする。
 */
function scrollToAnchor(): void
{
  const target = findAnchorTarget();
  if (target === null) {
    return;
  }

  const targetPadding = parseInt(window.getComputedStyle(target).paddingTop, 10);
  const targetTop = window.scrollY + target.getBoundingClientRect().top - getScrollOffset() + targetPadding;
  window.scrollTo(0, targetTop);
}

/**
 * # が指す要素を探す。
 *
 * @returns 要素。ないとき、# がパーセントエンコードとして正しくないときは null
 */
function findAnchorTarget(): HTMLElement | null
{
  try {
    return document.getElementById(decodeURIComponent(location.hash.slice(1)));
  } catch {
    return null;
  }
}
