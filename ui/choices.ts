export async function createSignatureChoices(name: string): Promise<string[]> {
  await Promise.all(
    ['EsignPen', 'EsignBrush', 'EsignGaegu', 'EsignMelody', 'EsignStamp'].map((f) =>
      document.fonts.load(`100px ${f}`, name + '인'),
    ),
  )
  return Array.from({ length: 8 }, (_, index) => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 260
    const c = canvas.getContext('2d', { willReadFrequently: true })!
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    if (index < 4) {
      const fonts = ['EsignPen', 'EsignBrush', 'EsignGaegu', 'EsignMelody']
      let size = [152, 145, 131, 135][index]
      c.font = `${size}px ${fonts[index]}`
      size = Math.min(size, (size * 550) / c.measureText(name).width)
      c.font = `${size}px ${fonts[index]}`
      c.fillStyle = '#233853'
      c.translate(320, 120)
      c.rotate([-0.04, -0.06, 0.015, -0.035][index])
      c.fillText(name, 0, 0)
      const w = c.measureText(name).width
      c.strokeStyle = '#233853'
      c.lineWidth = index === 1 ? 3.4 : 2.6
      c.lineCap = 'round'
      c.beginPath()
      if (index === 0) {
        c.moveTo(-w * 0.42, 55)
        c.quadraticCurveTo(0, 65, w * 0.48, 48)
      } else if (index === 1) {
        c.moveTo(-w * 0.5, 57)
        c.bezierCurveTo(-20, 42, 60, 79, w * 0.5, 52)
      } else if (index === 2) {
        c.moveTo(w * 0.3, 53)
        c.lineTo(w * 0.46, 47)
        c.lineTo(w * 0.5, 53)
      } else {
        c.moveTo(-w * 0.3, 54)
        c.quadraticCurveTo(w * 0.2, 70, w * 0.56, 39)
      }
      c.stroke()
    } else {
      c.translate(320, 130)
      c.strokeStyle = '#a8202b'
      c.fillStyle = '#a8202b'
      c.lineWidth = 5
      c.lineJoin = 'round'
      const chars = Array.from(name.replace(/ /g, ''))
      if (index === 4 || index === 5) {
        c.beginPath()
        c.ellipse(0, 0, index === 4 ? 101 : 77, 108, 0, 0, Math.PI * 2)
        c.stroke()
        c.lineWidth = 1.7
        c.beginPath()
        c.ellipse(0, 0, index === 4 ? 91 : 68, 98, 0, 0, Math.PI * 2)
        c.stroke()
        if (chars.length <= 4) {
          let size = Math.min(61, 164 / chars.length)
          c.font = `${size}px EsignStamp`
          chars.forEach((ch, i) => c.fillText(ch, 0, (i - (chars.length - 1) / 2) * (size + 3)))
        } else {
          const lines =
            name.length > 10
              ? [name.slice(0, Math.ceil(name.length / 2)), name.slice(Math.ceil(name.length / 2))]
              : [name]
          lines.forEach((l, i) => {
            c.font = '48px EsignStamp'
            const size = Math.min(48, (48 * (index === 4 ? 145 : 113)) / c.measureText(l).width)
            c.font = `${size}px EsignStamp`
            c.fillText(l, 0, (i - (lines.length - 1) / 2) * 45)
          })
        }
      } else if (index === 6) {
        c.strokeRect(-240, -67, 480, 134)
        c.lineWidth = 1.6
        c.strokeRect(-231, -58, 462, 116)
        c.font = '95px EsignStamp'
        const size = Math.min(95, (95 * 435) / c.measureText(name).width)
        c.font = `${size}px EsignStamp`
        c.fillText(name, 0, -1)
      } else {
        c.strokeRect(-105, -105, 210, 210)
        c.lineWidth = 1.8
        c.strokeRect(-96, -96, 192, 192)
        const all = [...chars, '인']
        const cols = Math.ceil(Math.sqrt(all.length)),
          rows = Math.ceil(all.length / cols),
          step = 172 / Math.max(cols, rows)
        c.font = `${step * 0.86}px EsignStamp`
        all.forEach((ch, i) =>
          c.fillText(
            ch,
            ((i % cols) - (cols - 1) / 2) * step,
            (Math.floor(i / cols) - (rows - 1) / 2) * step,
          ),
        )
      }
    }
    const pixels = c.getImageData(0, 0, 640, 260)
    let l = 640,
      t = 260,
      r = 0,
      b = 0
    for (let y = 0; y < 260; y++)
      for (let x = 0; x < 640; x++)
        if (pixels.data[(y * 640 + x) * 4 + 3] > 0) {
          l = Math.min(l, x)
          r = Math.max(r, x)
          t = Math.min(t, y)
          b = Math.max(b, y)
        }
    const crop = document.createElement('canvas')
    crop.width = r - l + 17
    crop.height = b - t + 17
    crop
      .getContext('2d')!
      .drawImage(canvas, l - 8, t - 8, crop.width, crop.height, 0, 0, crop.width, crop.height)
    return crop.toDataURL('image/png')
  })
}
