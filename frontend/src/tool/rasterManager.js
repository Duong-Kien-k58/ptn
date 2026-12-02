// Dùng chung: preview GeoTIFF, đọc metadata và cập nhật danh sách raster.
import {
  RASTER_LAYER_CONFIGS,
  RASTER_PRESENTATION_TYPES,
  createPublishedRasterLayer,
  GEOSERVER_CONFIG,
  getEnabledMapLayers,
} from '../map/map.js'
import { requestJson } from './apiClient.js'
import { createToolPanel } from './panelUtils.js'

function addRaster({ payload }) {
  // Gửi tệp và metadata để Django xuất bản raster mới.
  return requestJson('/api/rasters/upload/', { method: 'POST', body: payload })
}

function editRaster({ rasterName, payload }) {
  // Gửi tệp thay thế và metadata cho raster đã có.
  return requestJson(`/api/rasters/${encodeURIComponent(rasterName)}/upload/`, { method: 'POST', body: payload })
}

function deleteRaster({ rasterName }) {
  // Yêu cầu Django gỡ raster và metadata theo tên.
  return requestJson(`/api/rasters/${encodeURIComponent(rasterName)}/delete/`, { method: 'DELETE' })
}

const RASTER_API_URL = `${GEOSERVER_CONFIG.backendUrl.replace(/\/features$/, '')}/rasters`
const MAX_PREVIEW_PIXELS = 20_000_000
const MAX_RASTER_BYTES = 1024 * 1024 * 1024

function rasterNameFromFile(filename) {
  // Tạo tên raster hợp lệ từ tên tệp, giới hạn 63 ký tự.
  return filename
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^[^a-zA-Z]+/, '')
    .slice(0, 63)
}

export function createRasterManager({ map, rasterGroup, onRasterChanged = () => {
}, onRasterStyleInvalidated = () => {
} }) {
  // Quản lý biểu mẫu, xem trước GeoTIFF và thao tác raster qua Django.
  const panel = createToolPanel({
    id: 'raster-manager-panel',
    title: 'Quản trị dữ liệu raster',
    content: `
      <label data-raster-select-row>Raster đã xuất bản<select data-raster-select></select></label>
      <label data-raster-name-row>Tên raster<input data-raster-name maxlength="63" placeholder="vd: dem_daklak"></label>
      <label data-raster-title-row>Tên hiển thị<input data-raster-title maxlength="150"></label>
      <label data-raster-type-row>Loại trình bày<select data-raster-type></select></label>
      <label data-raster-file-row>Tệp GeoTIFF<input data-raster-file type="file" accept=".tif,.tiff,image/tiff"></label>
      <p class="tool-hint" data-raster-upload-hint>Web hỗ trợ upload GeoTIFF tối đa 1 GB. File lớn hơn: publish GeoServer thủ công, sau đó khai báo trong map/map.js.</p>
      <div class="raster-info" data-raster-info>Chọn GeoTIFF để đọc thông tin và preview.</div>
      <section class="raster-preview" data-raster-preview hidden>
        <strong>Xem nhanh raster</strong><canvas data-raster-preview-canvas></canvas>
      </section>
      <button type="button" class="secondary" data-raster-clear-preview hidden>Ẩn preview</button>
      <div class="crud-status" data-raster-status></div>
      <div class="crud-form-actions"><button type="button" data-raster-save>Thực hiện</button><button type="button" class="secondary" data-raster-metadata hidden>Cập nhật thông tin</button><button type="button" class="secondary" data-raster-cancel>Hủy</button></div>
    `,
  })
  panel.dataset.featureAction = 'raster'
  const select = panel.querySelector('[data-raster-select]')
  const nameInput = panel.querySelector('[data-raster-name]')
  const titleInput = panel.querySelector('[data-raster-title]')
  const presentationTypeInput = panel.querySelector('[data-raster-type]')
  const fileInput = panel.querySelector('[data-raster-file]')
  const info = panel.querySelector('[data-raster-info]')
  const status = panel.querySelector('[data-raster-status]')
  const saveButton = panel.querySelector('[data-raster-save]')
  const updateMetadataButton = panel.querySelector('[data-raster-metadata]')
  const clearPreviewButton = panel.querySelector('[data-raster-clear-preview]')
  const previewBox = panel.querySelector('[data-raster-preview]')
  const previewCanvas = panel.querySelector('[data-raster-preview-canvas]')
  const selectRow = panel.querySelector('[data-raster-select-row]')
  const nameRow = panel.querySelector('[data-raster-name-row]')
  const fileRow = panel.querySelector('[data-raster-file-row]')
  const typeRow = panel.querySelector('[data-raster-type-row]')
  let currentAction = null
  let previewMetadata = null
  let rasters = []
  let isSaving = false
  function availableRasters() {
    const enabled = getEnabledMapLayers(map)
    return rasters.filter((raster) => enabled.some((layer) => layer.get('rasterName') === raster.name))
  }
  function syncRasterOptions() {
    const selected = select.value
    const available = availableRasters()
    select.replaceChildren(...available.map((raster) => new Option(raster.title, raster.name)))
    if (available.some((raster) => raster.name === selected)) select.value = selected
    select.disabled = isSaving || !available.length
    if (currentAction !== 'add') {
      saveButton.disabled = isSaving || !available.length
      updateMetadataButton.disabled = isSaving || !available.length
    }
  }
  window.addEventListener('ptn-visible-layers-changed', () => {
    const previous = select.value
    syncRasterOptions()
    if (currentAction !== 'add' && previous && previous !== select.value) {
      clearPreview()
      setStatus('Lớp đang thao tác đã tắt. Hãy chọn một lớp raster đang bật.', true)
    }
    syncSelectedRaster()
  })
  presentationTypeInput.replaceChildren(...RASTER_PRESENTATION_TYPES.map((item) => new Option(item.title, item.id)))

  function setStatus(message, isError = false) {
    // Hiển thị thông báo xử lý và đánh dấu lỗi khi cần.
    status.textContent = message
    status.classList.toggle('error', isError)
  }

  function requestRasterApi(path = '', options) {
    // Gửi yêu cầu đến API raster bằng bộ xử lý JSON/CSRF dùng chung.
    return requestJson(`${RASTER_API_URL}${path}`, options)
  }

  function clearPreview(resetFile = true) {
    // Xóa ảnh xem trước và metadata tạm; tùy chọn giữ tệp đang chọn.
    previewCanvas.getContext('2d').clearRect(0, 0, previewCanvas.width, previewCanvas.height)
    previewMetadata = null
    previewBox.hidden = true
    clearPreviewButton.hidden = true
    if (resetFile) fileInput.value = ''
  }

  function renderInfo(metadata = null) {
    // Hiển thị thông tin tệp raster hoặc hướng dẫn khi chưa có dữ liệu.
    if (!metadata) {
      info.textContent = 'Chọn GeoTIFF để đọc thông tin và preview.'
      return
    }
    const lines = [
      ["strong", metadata.filename],
      ["span", `CRS: ${metadata.crs || 'Không xác định'}`],
      ["span", `BBox: ${metadata.bbox.map((value) => Number(value).toFixed(3)).join(', ')}`],
      ["span", `Kích thước: ${metadata.width} × ${metadata.height} px`],
    ]
    const technical = metadata.technical_metadata || {}
    if (Number.isFinite(Number(technical.value_min)) && Number.isFinite(Number(technical.value_max))) {
      lines.push(["span", `Khoảng giá trị: ${technical.value_min} – ${technical.value_max}`])
    }
    info.replaceChildren(...lines.map(([tag, text]) => {
      const element = document.createElement(tag)
      element.textContent = text
      return element
    }))
  }

  function syncRasterLayers(items) {
    // Đồng bộ các lớp OpenLayers theo danh sách metadata từ Django.
    const byName = new Map(items.map((item) => [item.name, item]))
    rasterGroup.getLayers().getArray().slice().forEach((layer) => {
      // Gỡ lớp raster không còn trong danh sách của Django.
      const rasterName = layer.get('rasterName')
      if (!byName.has(rasterName)) rasterGroup.getLayers().remove(layer)
    })
    items.forEach((raster) => {
      // Cập nhật metadata lớp đã có hoặc thêm lớp raster mới.
      const layer = rasterGroup.getLayers().getArray().find((item) => item.get('rasterName') === raster.name)
      if (layer) {
        const previousType = layer.get('rasterMetadata')?.presentation_type
        if (previousType && previousType !== raster.presentation_type) onRasterStyleInvalidated(raster.name)
        layer.set('title', raster.title)
        layer.set('rasterMetadata', raster)
        layer.getSource()?.updateParams({ _reload: Date.now() })
      } else rasterGroup.getLayers().push(createPublishedRasterLayer(raster))
    })
    onRasterChanged()
  }

  function syncSelectedRaster() {
    // Điền thông tin của raster đã chọn vào biểu mẫu.
    const raster = availableRasters().find((item) => item.name === select.value)
    if (raster && currentAction !== 'add') {
      titleInput.value = raster.title
      nameInput.value = raster.name
      presentationTypeInput.value = raster.presentation_type || 'thematic'
      renderInfo(raster.width ? { ...raster, filename: raster.source_filename || raster.name } : null)
    }
  }

  async function loadRasters(notify = false) {
    // Đọc danh sách raster từ Django và cập nhật các lựa chọn liên quan.
    const data = await requestRasterApi('/')
    rasters = data.rasters.map((raster) => ({
      ...RASTER_LAYER_CONFIGS.find((config) => config.name === raster.name), ...raster,
    })) // PostgreSQL quyết định danh sách, tránh lớp đã xóa xuất hiện lại.
    syncRasterLayers(rasters)
    syncRasterOptions()
    syncSelectedRaster()
    if (notify) window.dispatchEvent(new CustomEvent('ptn-data-changed', { detail: { kind: 'raster' } }))
  }

  // 1. Đọc metadata và dựng ảnh xem trước trong trình duyệt.
  async function previewRaster() {
    // Đọc GeoTIFF để xem metadata và ảnh thu nhỏ trước khi gửi lên máy chủ.
    const file = fileInput.files[0]
    if (!file) return clearPreview()
    const metadataOnly = file.size > MAX_RASTER_BYTES
    // Xóa metadata của file trước nhưng giữ file mới trong input.
    clearPreview(false)
    saveButton.disabled = metadataOnly
    if (metadataOnly && currentAction !== 'edit') {
      return setStatus('File vượt quá 1 GB phải publish thủ công lên GeoServer rồi khai báo trong RASTER_LAYER_CONFIGS.', true)
    }
    try {
      const { fromBlob } = await import('geotiff')
      const tiff = await fromBlob(file)
      const image = await tiff.getImage()
      const geoKeys = image.getGeoKeys()
      const epsg = geoKeys.ProjectedCSTypeGeoKey || geoKeys.GeographicTypeGeoKey
      const technicalMetadata = getTechnicalMetadata(image, file)
      try {
        Object.assign(technicalMetadata, await readValueRange(image))
      } catch {
        // Metadata cơ bản vẫn dùng được nếu GeoTIFF không cho đọc mẫu.
      }
      previewMetadata = {
        filename: file.name,
        crs: epsg ? `EPSG:${epsg}` : 'Không xác định',
        bbox: image.getBoundingBox().map(Number),
        width: image.getWidth(),
        height: image.getHeight(),
        technical_metadata: technicalMetadata,
      }
      if (currentAction === 'add') {
        nameInput.value ||= rasterNameFromFile(file.name)
        titleInput.value ||= file.name.replace(/\.[^.]+$/, '')
      }
      renderInfo(previewMetadata)
      if (metadataOnly) {
        setStatus('Đã đọc metadata từ GeoTIFF lớn. Bấm “Lưu thông tin tệp”; web sẽ không upload raster này.')
        return
      }
      if (previewMetadata.width * previewMetadata.height > MAX_PREVIEW_PIXELS) {
        setStatus('Đã đọc metadata. Preview được bỏ qua vì GeoTIFF quá lớn; bạn vẫn có thể lưu thông tin tệp.')
        return
      }
      try {
        await drawPreview(image)
        previewBox.hidden = false
        clearPreviewButton.hidden = false
        setStatus('Preview tạm thời đã sẵn sàng. Bấm “Thêm Raster” để lưu chính thức.')
      } catch {
        setStatus('Đã đọc metadata nhưng không thể tạo preview. Bạn vẫn có thể lưu thông tin tệp.')
      }
    } catch (error) {
      clearPreview()
      renderInfo()
      setStatus(`Không thể đọc GeoTIFF: ${error.message}`, true)
    }
  }

  async function readValueRange(image) {
    // Đọc thống kê GeoTIFF hoặc lấy mẫu band đầu để xác định khoảng giá trị.
    // Ưu tiên thống kê gốc của GeoTIFF; nếu không có thì lấy mẫu
    // band đầu để tránh đọc toàn bộ DEM dung lượng lớn.
    const gdalMetadata = image.getGDALMetadata?.(0) || {}
    const metadataMin = Number(gdalMetadata.STATISTICS_MINIMUM)
    const metadataMax = Number(gdalMetadata.STATISTICS_MAXIMUM)
    if (Number.isFinite(metadataMin) && Number.isFinite(metadataMax) && metadataMax > metadataMin) {
      return { value_min: metadataMin, value_max: metadataMax }
    }

    const scale = Math.min(512 / image.getWidth(), 512 / image.getHeight(), 1)
    const width = Math.max(1, Math.round(image.getWidth() * scale))
    const height = Math.max(1, Math.round(image.getHeight() * scale))
    const values = await image.readRasters({ samples: [0], width, height, interleave: true })
    const noData = Number(image.getGDALNoData?.())
    let valueMin = Infinity
    let valueMax = -Infinity
    for (const rawValue of values) {
      const value = Number(rawValue)
      if (!Number.isFinite(value) || (Number.isFinite(noData) && value === noData)) continue
      valueMin = Math.min(valueMin, value)
      valueMax = Math.max(valueMax, value)
    }
    return Number.isFinite(valueMin) && valueMax > valueMin
      ? { value_min: valueMin, value_max: valueMax }
      : {}
  }

  async function drawPreview(image) {
    // Đọc ảnh thu nhỏ và vẽ vào canvas, tránh nạp toàn bộ raster lớn.
    const scale = Math.min(360 / image.getWidth(), 150 / image.getHeight(), 1)
    const width = Math.max(1, Math.round(image.getWidth() * scale))
    const height = Math.max(1, Math.round(image.getHeight() * scale))
    previewCanvas.width = width
    previewCanvas.height = height
    const context = previewCanvas.getContext('2d')
    const output = context.createImageData(width, height)
    try {
      const rgb = await image.readRGB({ width, height, interleave: true })
      for (let pixel = 0; pixel < width * height; pixel += 1) {
        output.data.set([rgb[pixel * 3], rgb[pixel * 3 + 1], rgb[pixel * 3 + 2], 255], pixel * 4)
      }
    } catch {
      const values = await image.readRasters({ width, height, interleave: true })
      const bandCount = image.getSamplesPerPixel()
      const firstBand = Array.from({ length: width * height }, (_, pixel) => values[pixel * bandCount])
      const minimum = Math.min(...firstBand)
      const maximum = Math.max(...firstBand)
      firstBand.forEach((value, pixel) => {
        // Chuẩn hóa giá trị pixel thành mức xám và ghi vào canvas.
        const gray = maximum === minimum ? 0 : Math.round((value - minimum) * 255 / (maximum - minimum))
        output.data.set([gray, gray, gray, 255], pixel * 4)
      })
    }
    context.putImageData(output, 0, 0)
  }

  function getTechnicalMetadata(image, file) {
    // Lấy số band, kiểu pixel, NoData và dung lượng từ GeoTIFF.
    const bandCount = image.getSamplesPerPixel()
    const bits = Array.from({ length: bandCount }, (_, index) => image.getBitsPerSample(index))
    const sampleFormats = Array.from({ length: bandCount }, (_, index) => image.getSampleFormat(index))
    const bitsPerSample = [...new Set(bits)].join(', ')
    const sampleFormat = [...new Set(sampleFormats)].join(', ')
    const sampleFormatCode = sampleFormats[0]
    const dataType = { 1: 'Số nguyên không dấu', 2: 'Số nguyên có dấu', 3: 'Số thực' }[sampleFormatCode]
    return {
      band_count: bandCount,
      bits_per_sample: bitsPerSample ? `${bitsPerSample} bit × ${bandCount} band` : null,
      sample_format: sampleFormat || null,
      data_type: dataType ? `${dataType} (${bitsPerSample} bit)` : null,
      no_data: image.getGDALNoData?.() ?? null,
      file_size_bytes: file.size,
    }
  }

  // 2. Đổi biểu mẫu theo thao tác thêm, sửa hoặc xóa.
  function updatePanel() {
    // Ẩn/hiện các trường và nút theo chế độ thêm, sửa hoặc xóa raster.
    const isAdd = currentAction === 'add'
    const isDelete = currentAction === 'delete'
    selectRow.hidden = isAdd
    nameRow.hidden = !isAdd
    fileRow.hidden = isDelete
    titleInput.closest('label').hidden = isDelete
    typeRow.hidden = isDelete
    updateMetadataButton.hidden = isAdd || isDelete
    if (isAdd) presentationTypeInput.value = 'thematic'
    saveButton.disabled = false
    saveButton.textContent = isAdd ? 'Thêm Raster' : isDelete ? 'Xác nhận xóa' : 'Cập nhật Raster'
  }

  // Metadata dùng chung cho upload tệp và cập nhật thông tin.
  // Chỉ luồng upload mới thêm trường file; luồng metadata giữ tệp trên GeoServer.
  function createRasterFormData(rasterName) {
    // Ghép metadata raster vào FormData; tệp được thêm riêng khi upload.
    const formData = new FormData()
    formData.append('name', rasterName)
    formData.append('title', titleInput.value.trim() || rasterName)
    formData.append('presentation_type', presentationTypeInput.value)
    formData.append('source_filename', previewMetadata.filename)
    formData.append('crs', previewMetadata.crs)
    formData.append('bbox', JSON.stringify(previewMetadata.bbox))
    formData.append('width', previewMetadata.width)
    formData.append('height', previewMetadata.height)
    formData.append('technical_metadata', JSON.stringify(previewMetadata.technical_metadata))
    return formData
  }

  // 3. Gửi thay đổi qua Django; tải lại danh sách sau khi thành công.
  async function executeRasterAction() {
    if (isSaving) return
    // Gửi thêm, thay tệp hoặc xóa raster rồi đồng bộ lại danh sách lớp.
    const rasterName = currentAction === 'add' ? nameInput.value.trim() : select.value
    if (!rasterName) return setStatus('Hãy nhập hoặc chọn raster.', true)
    if (currentAction !== 'add' && !availableRasters().some((raster) => raster.name === rasterName)) {
      return setStatus('Hãy bật lớp raster trước khi thao tác.', true)
    }
    isSaving = true
    saveButton.disabled = true
    try {
      if (currentAction === 'delete') {
        if (!window.confirm(`Xóa raster “${rasterName}”?`)) return
        await deleteRaster({ rasterName })
        onRasterStyleInvalidated(rasterName)
        await loadRasters(true)
        return setStatus('Đã xóa raster khỏi GeoServer và PostgreSQL.')
      }
      if (!fileInput.files[0] || !previewMetadata) return setStatus('Hãy chọn GeoTIFF hợp lệ để preview trước.', true)
      const formData = createRasterFormData(rasterName)
      formData.append('file', fileInput.files[0])
      const context = { rasterName, payload: formData }
      if (currentAction === 'add') await addRaster(context)
      else await editRaster(context)
      if (currentAction === 'edit') onRasterStyleInvalidated(rasterName)
      clearPreview()
      await loadRasters(true)
      setStatus('Đã publish GeoServer, lưu PostgreSQL và thêm raster vào bản đồ.')
    } catch (error) {
      setStatus(error.message, true)
    } finally {
      isSaving = false
      syncRasterOptions()
      if (currentAction === 'add') saveButton.disabled = false
    }
  }

  async function updateRasterMetadata() {
    if (isSaving) return
    // Lưu metadata từ tệp xem trước hoặc đồng bộ từ GeoServer.
    const rasterName = select.value
    if (!rasterName) return setStatus('Hãy chọn raster cần cập nhật.', true)
    if (!availableRasters().some((raster) => raster.name === rasterName)) return setStatus('Hãy bật lớp raster trước khi cập nhật.', true)
    isSaving = true
    updateMetadataButton.disabled = true
    try {
      if (previewMetadata) {
        const formData = createRasterFormData(rasterName)
        await requestRasterApi(`/${encodeURIComponent(rasterName)}/metadata/`, { method: 'POST', body: formData })
        onRasterStyleInvalidated(rasterName)
        setStatus('Đã lưu metadata từ GeoTIFF. Raster trên GeoServer không bị thay đổi.')
      } else {
        const raster = rasters.find((item) => item.name === rasterName)
        const formData = new FormData()
        formData.append('title', titleInput.value.trim() || rasterName)
        formData.append('presentation_type', presentationTypeInput.value)
        formData.append('store_name', raster?.store_name || rasterName)
        await requestRasterApi(`/${encodeURIComponent(rasterName)}/sync/`, { method: 'POST', body: formData })
        setStatus('Đã đọc và lưu metadata từ GeoServer.')
      }
      await loadRasters(true)
    } catch (error) {
      setStatus(error.message, true)
    } finally {
      isSaving = false
      syncRasterOptions()
    }
  }

  async function open(selectedAction) {
    // Mở chức năng thêm, sửa, xóa dữ liệu raster và chuẩn bị trạng thái cần thiết.
    document.dispatchEvent(new CustomEvent('ptn-tool-activate', { detail: { name: 'raster' } }))
    currentAction = selectedAction.replace('-raster', '')
    panel.classList.add('shown')
    updatePanel()
    clearPreview()
    // Chế độ thêm bắt đầu từ biểu mẫu trống, không giữ thông tin raster vừa xem/sửa.
    if (currentAction === 'add') {
      nameInput.value = ''
      titleInput.value = ''
      renderInfo()
    }
    try {
      await loadRasters()
      setStatus(currentAction === 'add' ? 'Chọn GeoTIFF để xem preview trước khi thêm.'
        : availableRasters().length ? 'Chọn raster đang bật để thực hiện thao tác.' : 'Hãy bật một lớp raster trước khi thao tác.')
    } catch (error) {
      setStatus(error.message, true)
    }
  }

  saveButton.addEventListener('click', executeRasterAction)
  updateMetadataButton.addEventListener('click', updateRasterMetadata)
  fileInput.addEventListener('change', previewRaster)
  select.addEventListener('change', syncSelectedRaster)
  clearPreviewButton.addEventListener('click', () => {
    // Khi nhấp chuột: xóa ảnh xem trước và metadata tạm; tùy chọn giữ tệp đang chọn.
    clearPreview()
    renderInfo()
    setStatus('Đã ẩn preview. Raster chưa được thêm chính thức.')
  })
  panel.querySelector('[data-raster-cancel]').addEventListener('click', () => {
    // Khi nhấp chuột: xóa ảnh xem trước và metadata tạm; tùy chọn giữ tệp đang chọn.
    clearPreview()
    panel.classList.remove('shown')
  })
  panel.addEventListener('toolpanelclose', clearPreview)

  return {
    open,
    load() {
      // Tải dữ liệu ban đầu và chuyển lỗi tải thành thông báo giao diện.
      return loadRasters().catch((error) => {
        document.dispatchEvent(new CustomEvent('ptn-account-action', {
          detail: { action: 'error', message: `Không tải được raster: ${error.message}` },
        }))
      })
    },
    close() {
      // Đóng chức năng thêm, sửa, xóa dữ liệu raster và dọn trạng thái tạm liên quan.
      clearPreview()
      panel.classList.remove('shown')
    },
  }
}
