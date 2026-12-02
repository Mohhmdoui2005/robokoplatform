#!/usr/bin/env node
// Generate PWA icons from favicon.svg
// Requires: npm install -D sharp

import fs from 'fs'
import path from 'path'
import sharp from 'sharp'

const sizes = [72, 96, 128, 144, 152, 192, 384, 512]
const inputSvg = path.resolve('public/favicon.svg')
const outputDir = path.resolve('public/icons')

async function generateIcons() {
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true })
  }

  for (const size of sizes) {
    await sharp(inputSvg, { density: 300 })
      .resize(size, size)
      .png()
      .toFile(path.join(outputDir, `icon-${size}.png`))
    console.log(`Generated icon-${size}.png`)
  }

  console.log('All icons generated.')
}

generateIcons().catch(err => {
  console.error(err)
  process.exit(1)
})