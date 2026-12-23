// A fresh process per upload. No paths, credentials or URLs from the caller.
import { PDFDocument, PDFDict, PDFName, PDFArray } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createCanvas } from '@napi-rs/canvas'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
function check(ok) {
  if (!ok) throw Error('invalid')
}
async function raster() {
  const data = readFileSync(0)
  check(
    data.length <= 5 * 1024 * 1024 &&
      /^%PDF-(1\.[0-7]|2\.0)/.test(data.toString('ascii', 0, 8)) &&
      /%%EOF\s*$/.test(data.subarray(-100).toString('latin1')),
  )
  const parsed = await PDFDocument.load(data, { throwOnInvalidObject: true, updateMetadata: false })
  const forbidden = new Set([
    'AA',
    'OpenAction',
    'JS',
    'JavaScript',
    'Launch',
    'AcroForm',
    'XFA',
    'Sig',
    'ByteRange',
    'EmbeddedFile',
    'EmbeddedFiles',
    'RichMedia',
    'Filespec',
    'SubmitForm',
    'ImportData',
    'Sound',
    'Movie',
    'GoToR',
    'URI',
    'Action',
    'Encrypt',
    'OCProperties',
  ])
  const seen = new Set()
  function inspect(x, depth) {
    if (!x || seen.has(x)) return
    check(depth < 70)
    seen.add(x)
    if (x instanceof PDFName) check(!forbidden.has(x.decodeText()))
    else if (x instanceof PDFDict)
      for (const [k, v] of x.entries()) {
        inspect(k, depth + 1)
        inspect(v, depth + 1)
      }
    else if (x instanceof PDFArray) for (const v of x.asArray()) inspect(v, depth + 1)
    else if (x.dict) inspect(x.dict, depth + 1)
  }
  for (const [, o] of parsed.context.enumerateIndirectObjects()) inspect(o, 0)
  const root = resolve('node_modules/pdfjs-dist') + '/'
  const job = getDocument({
    data: new Uint8Array(data),
    stopAtErrors: true,
    verbosity: 0,
    useSystemFonts: false,
    standardFontDataUrl: root + 'standard_fonts/',
    cMapUrl: root + 'cmaps/',
    cMapPacked: true,
    wasmUrl: root + 'wasm/',
    enableXfa: false,
  })
  const doc = await job.promise
  check(doc.numPages >= 1 && doc.numPages <= 12 && doc.numPages === parsed.getPageCount())
  const pages = []
  let total = 0
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n)
    check(!(await p.getAnnotations()).length)
    const { width, height } = p.getViewport({ scale: 1 })
    check(
      width >= 144 &&
        height >= 144 &&
        Math.max(width, height) <= 1440 &&
        Math.max(width / height, height / width) <= 3,
    )
    const viewport = p.getViewport({ scale: Math.min(2.5, 2000 / Math.max(width, height)) })
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
    await p.render({ canvas, canvasContext: canvas.getContext('2d'), viewport, background: 'white' }).promise
    const image = 'data:image/jpeg;base64,' + canvas.toBuffer('image/jpeg', 93).toString('base64')
    total += image.length
    check(total < 16 * 1024 * 1024)
    pages.push({ width, height, image })
    p.cleanup()
  }
  await job.destroy()
  process.stdout.write(JSON.stringify(pages))
}
raster().catch(() => {
  process.exitCode = 1
})
