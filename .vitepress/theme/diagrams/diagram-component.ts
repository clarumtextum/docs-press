// 図を描画する Vue のコンポーネント（Mermaid と D2 で共通）。描画の処理だけを差し替える。
//
// - 描画はブラウザで行う（ビルド時の HTML には「図を描画しています」とだけ出す）。
// - 構文エラーなどで描画できない図は、その位置にエラーの内容と図のソースを出す（ほかの図とページは表示する）。
// - ダークモードを切り替えたとき、図のソースが変わったとき（dev で md を編集したとき）は描き直す。
import { type Component, computed, defineComponent, h, onMounted, ref, watch } from 'vue';
import { useData } from 'vitepress';

/**
 * 図を SVG の文字列にする関数。描画できないときは、利用者に見せるメッセージを持つ Error で reject する。
 *
 * @param source 図のソース
 * @param isDark ダークモードかどうか
 */
export type DiagramRenderer = (source: string, isDark: boolean) => Promise<string>;

/**
 * 図のソースを受け取って描画する、Vue のコンポーネントを作る。
 *
 * @param name コンポーネントの名前（Vue の開発ツールでの表示用）
 * @param renderDiagram 図を SVG の文字列にする関数
 */
export function createDiagramComponent(
  name: string,
  renderDiagram: DiagramRenderer,
): Component
{
  return defineComponent({
    name,
    props: {
      // encodeURIComponent した図のソース（src/markdown/diagram-fence-plugin.ts）
      source: { type: String, required: true },
    },
    /**
     * 図を描画する状態を用意し、ソースか表示の明暗が変わったら描き直す。描画する関数を返す。
     *
     * @param props コンポーネントの props（図のソース）
     */
    setup(
      props,
    )
    {
      const { isDark } = useData();
      const source = computed(() => decodeURIComponent(props.source));
      const svg = ref<string | null>(null);
      const errorMessage = ref<string | null>(null);
      // 描き直しが続いたときに、古い描画の結果で上書きしないための番号
      let renderCount = 0;

      /**
       * 図を SVG に描画する。描き直しが続いたときは、最後の描画の結果だけを使う。
       */
      async function render(): Promise<void> {
        renderCount += 1;
        const currentCount = renderCount;
        try {
          const result = await renderDiagram(source.value, isDark.value);
          if (currentCount === renderCount) {
            svg.value = result;
            errorMessage.value = null;
          }
        } catch (error) {
          if (currentCount === renderCount) {
            svg.value = null;
            errorMessage.value = error instanceof Error ? error.message : String(error);
          }
        }
      }

      onMounted(() => {
        void render();
        watch([isDark, source], () => void render());
      });

      return () => renderDiagramElement(source.value, svg.value, errorMessage.value);
    },
  });
}

/**
 * 描画した図か、描画中の表示か、描画できなかった理由とソースを描画する。
 *
 * @param source 図のソース
 * @param svg 描画した図。描画中なら null
 * @param errorMessage 描画できなかった理由。描画できていれば null
 */
function renderDiagramElement(
  source: string,
  svg: string | null,
  errorMessage: string | null,
)
{
  if (errorMessage !== null) {
    return h('div', { class: 'diagram-error' }, [
      h('p', { class: 'diagram-error-message' }, `図を描画できませんでした: ${errorMessage}`),
      h('pre', { class: 'diagram-error-source' }, source),
    ]);
  }
  if (svg === null) {
    return h('div', { class: 'diagram diagram-rendering' }, '図を描画しています…');
  }
  return h('div', { class: 'diagram', innerHTML: svg });
}
