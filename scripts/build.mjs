import { build } from 'esbuild'
import { mkdir, copyFile, writeFile } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
const fonts = {
  EsignPen: 'nanum-pen-script',
  EsignBrush: 'nanum-brush-script',
  EsignGaegu: 'gaegu',
  EsignMelody: 'hi-melody',
  EsignStamp: 'gowun-batang',
  EsignDocument: 'nanum-gothic',
}
let css = ''
for (const [face, slug] of Object.entries(fonts)) {
  await copyFile(
    `node_modules/@fontsource/${slug}/files/${slug}-korean-400-normal.woff2`,
    `dist/${face}.woff2`,
  )
  await copyFile(`node_modules/@fontsource/${slug}/LICENSE`, `dist/${face}-LICENSE.txt`)
  css += `@font-face{font-family:${face};src:url('/${face}.woff2') format('woff2');font-display:swap}\n`
}
await writeFile('dist/fonts.css', css)
await build({
  entryPoints: ['ui/app.tsx', 'ui/workspace.tsx'],
  bundle: true,
  outdir: 'dist',
  minify: true,
  jsx: 'automatic',
  target: 'es2022',
  legalComments: 'eof',
})
await copyFile('ui/index.html', 'dist/index.html')

await copyFile('ui/workspace.html', 'dist/workspace.html')
