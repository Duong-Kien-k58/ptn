// Nhóm đo vẽ: đo chiều dài, diện tích và quản lý nét vẽ tạm trên bản đồ.
import Draw from 'ol/interaction/Draw.js'
import Overlay from 'ol/Overlay.js'
import LineString from 'ol/geom/LineString.js'
import { unByKey } from 'ol/Observable.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style.js'
import { createToolPanel } from '../panelUtils.js'
import { getLength, getArea } from 'ol/sphere.js'

export function formatLength(length) {
  // Định dạng chiều dài theo mét hoặc kilômét.
  if (length >= 1000) {
    return `${(length / 1000).toFixed(2)} km`
  }

  return `${length.toFixed(1)} m`
}

export function formatArea(area) {
  // Định dạng diện tích theo mét vuông hoặc kilômét vuông.
  if (area >= 1000000) {
    return `${(area / 1000000).toFixed(2)} km²`
  }

  return `${area.toFixed(1)} m²`
}


// OpenLayers tính chiều dài trên mặt cầu, sau đó đổi sang m/km.
export function distanceLabel(geometry) {
  // Tính chiều dài trên mặt cầu và định dạng kết quả đo.
  return formatLength(getLength(geometry))
}
export function startDistanceMeasurement(startMeasuring) {
  // Bắt đầu vẽ đường để đo khoảng cách.
  startMeasuring('LineString')
}

// Kết quả m²/km² chỉ nằm trong phiên bản đồ, không ghi PostGIS.
export function areaLabel(geometry) {
  // Tính diện tích trên mặt cầu và định dạng kết quả đo.
  return formatArea(getArea(geometry))
}
export function startAreaMeasurement(startMeasuring) {
  // Bắt đầu vẽ vùng để tính diện tích.
  startMeasuring('Polygon')
}

// Dùng chung: tương tác Draw và tooltip cho các phép đo.

function createMeasureStyle() {
  // Tạo ký hiệu cho hình vẽ và kết quả đo tạm trên bản đồ.
  return new Style({
    fill: new Fill({ color: 'rgba(32, 187, 169, .18)' }),
    stroke: new Stroke({ color: '#20bba9', width: 3 }),
    image: new CircleStyle({
      radius: 5,
      fill: new Fill({ color: '#20bba9' }),
    }),
  })
}

export function createMeasureTool(map) {
  // Quản lý tương tác đo, nhãn kết quả và lớp hình vẽ tạm.
  // Kết quả đo chỉ nằm trong trình duyệt, không được ghi vào cơ sở dữ liệu.
  const source = new VectorSource()
  const layer = new VectorLayer({ source, style: createMeasureStyle(), zIndex: 10000 })
  map.addLayer(layer)

  const panel = createToolPanel({
    id: 'measure-panel',
    title: 'Công cụ đo đạc',
    content: `
      <button data-mode="LineString">Đo khoảng cách</button>
      <button data-mode="Polygon">Tính diện tích</button>
      <button class="secondary" data-clear="true">Xóa kết quả đo</button>
      <p class="tool-hint">Nhấp để vẽ; nhấp đúp để kết thúc.</p>
    `,
  })
  let drawInteraction = null
  let tooltip = null
  let geometryListener = null
  let segmentLabels = []
  const resultLabels = []

  function createLabel(className) {
    const element = document.createElement('div')
    element.className = `measure-tooltip ${className}`
    const overlay = new Overlay({
      element,
      offset: [0, -10],
      positioning: 'bottom-center',
      stopEvent: false,
    })
    map.addOverlay(overlay)
    return overlay
  }

  function updateLabel(overlay, text, position) {
    overlay.getElement().textContent = text
    overlay.setPosition(position)
  }

  function segmentAt(coordinates, index) {
    return new LineString([coordinates[index], coordinates[index + 1]])
  }

  function updateSegmentLabels(coordinates, count) {
    // Chỉ giữ nhãn các đoạn đã chốt; đoạn đang vẽ dùng nhãn động riêng.
    while (segmentLabels.length > count) map.removeOverlay(segmentLabels.pop())
    for (let index = 0; index < count; index++) {
      if (!segmentLabels[index]) {
        segmentLabels[index] = createLabel('measure-tooltip-static measure-tooltip-segment')
      }
      const segment = segmentAt(coordinates, index)
      updateLabel(segmentLabels[index], distanceLabel(segment), segment.getCoordinateAt(0.5))
    }
  }

  function stopMeasuring() {
    // Dừng lượt đang vẽ, giữ nguyên hình và nhãn của các phép đo đã hoàn tất.
    if (geometryListener) unByKey(geometryListener)
    geometryListener = null
    if (drawInteraction) {
      map.removeInteraction(drawInteraction)
    }
    if (tooltip) {
      map.removeOverlay(tooltip)
    }
    drawInteraction = null
    tooltip = null
    segmentLabels.forEach((label) => map.removeOverlay(label))
    segmentLabels = []
  }

  function getMeasurementLabel(geometry, geometryType) {
    // Chọn cách tính và định dạng theo kiểu đường hoặc vùng.
    if (geometryType === 'LineString') {
      return distanceLabel(geometry)
    }
    return areaLabel(geometry)
  }

  function startMeasuring(geometryType) {
    // Bật tương tác vẽ và cập nhật kết quả đo khi hình học thay đổi.
    stopMeasuring()

    tooltip = createLabel('')

    drawInteraction = new Draw({ source, type: geometryType, stopClick: true })
    map.addInteraction(drawInteraction)

    drawInteraction.on('drawstart', (event) => {
      // Theo dõi hình học khi bắt đầu một lượt đo.
      geometryListener = event.feature.getGeometry().on('change', (changeEvent) => {
        // Tính lại số đo và vị trí nhãn khi hình học thay đổi.
        const geometry = changeEvent.target
        if (geometryType === 'LineString') {
          const coordinates = geometry.getCoordinates()
          if (coordinates.length < 2) return
          updateSegmentLabels(coordinates, Math.max(0, coordinates.length - 2))
          const segment = segmentAt(coordinates, coordinates.length - 2)
          updateLabel(tooltip, distanceLabel(segment), segment.getCoordinateAt(0.5))
        } else {
          updateLabel(tooltip, areaLabel(geometry), geometry.getInteriorPoint().getCoordinates())
        }
      })
    })

    drawInteraction.once('drawend', (event) => {
      // Chuyển nhãn từng đoạn thành kết quả cố định trước khi gỡ tương tác.
      const geometry = event.feature.getGeometry()
      const measurement = getMeasurementLabel(geometry, geometryType)
      event.feature.set('measurement', measurement)
      if (geometryType === 'LineString') {
        const coordinates = geometry.getCoordinates()
        updateSegmentLabels(coordinates, coordinates.length - 1)
        resultLabels.push(...segmentLabels)
        segmentLabels = []
      }
      const totalLabel = createLabel('measure-tooltip-static measure-tooltip-total')
      updateLabel(
        totalLabel,
        `${geometryType === 'LineString' ? 'Tổng' : 'Diện tích'}: ${measurement}`,
        geometryType === 'LineString'
          ? geometry.getLastCoordinate()
          : geometry.getInteriorPoint().getCoordinates(),
      )
      resultLabels.push(totalLabel)
      stopMeasuring()
    })
  }

  panel.querySelectorAll('[data-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      // Bắt đầu đo đường hoặc diện tích theo chế độ đã chọn.
      if (button.dataset.mode === 'LineString') startDistanceMeasurement(startMeasuring)
      else startAreaMeasurement(startMeasuring)
    })
  })
  function clear() {
    // Xóa đồng thời hình vẽ, nhãn động và mọi nhãn kết quả đã lưu.
    stopMeasuring()
    source.clear()
    resultLabels.forEach((label) => map.removeOverlay(label))
    resultLabels.length = 0
  }
  panel.querySelector('[data-clear]').addEventListener('click', clear)

  return {
    layer,
    open() {
      // Mở chức năng đo khoảng cách và diện tích và chuẩn bị trạng thái cần thiết.
      panel.classList.add('shown')
    },
    close() {
      // Đóng chức năng đo khoảng cách và diện tích và dọn trạng thái tạm liên quan.
      stopMeasuring()
      panel.classList.remove('shown')
    },
    clear,
  }
}
