import type { PropType } from 'vue'
import type { ArtifactPreviewView } from '../pages/inspect-view-model'
import { defineComponent } from 'vue'

export default defineComponent({
  name: 'ArtifactPreviewMetrics',
  props: {
    preview: { type: Object as PropType<ArtifactPreviewView>, required: true },
  },
  setup(props) {
    return () => (
      <div class="preview-metrics">
        <div>
          <b>{props.preview.size}</b>
          <span>总大小</span>
        </div>
        <div>
          <b>{props.preview.mainPackageSize}</b>
          <span>主包大小</span>
        </div>
        <div>
          <b>{props.preview.fileCount}</b>
          <span>文件数</span>
        </div>
        <div>
          <b>{props.preview.packages}</b>
          <span class="preview-metric-label">
            分包
            <span class="package-tooltip">
              <button
                type="button"
                class="package-tooltip-trigger"
                aria-label="查看分包明细"
                aria-describedby="artifact-subpackages-tooltip"
              >
                ?
              </button>
              <div id="artifact-subpackages-tooltip" class="package-tooltip-panel" role="tooltip">
                <strong>分包明细</strong>
                {props.preview.subpackages.length > 0
                  ? (
                      <ul>
                        {props.preview.subpackages.map(item => (
                          <li key={item.root}>
                            <span class="mono">{item.root}</span>
                            <b>{item.size}</b>
                          </li>
                        ))}
                      </ul>
                    )
                  : <p>暂无分包</p>}
              </div>
            </span>
          </span>
        </div>
      </div>
    )
  },
})
