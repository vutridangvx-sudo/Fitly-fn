import {
  detectErrorImage,
  fetchAndDecodeImagePixels,
} from './error_image_detector.ts'

function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `data:${mimeType};base64,${btoa(binary)}`
}

async function loadFixtureDataUrl(relativePath: string, mimeType: string): Promise<string> {
  const fileUrl = new URL(`../../../${relativePath}`, import.meta.url)
  const bytes = await Deno.readFile(fileUrl)
  return bytesToDataUrl(bytes, mimeType)
}

Deno.test('fetchAndDecodeImagePixels decodes a valid PNG data URL', async () => {
  const pngDataUrl = await loadFixtureDataUrl('tests/test_assets/models/model_man_factory.png', 'image/png')

  const decoded = await fetchAndDecodeImagePixels(pngDataUrl, 128)

  if (!decoded) {
    throw new Error('Expected PNG fixture to decode, but decoder returned null')
  }

  if (decoded.width <= 0 || decoded.height <= 0) {
    throw new Error(`Expected positive PNG dimensions, got ${decoded.width}x${decoded.height}`)
  }
})

Deno.test('detectErrorImage does not reject a real JPG when only one heuristic looks suspicious', async () => {
  const jpgDataUrl = await loadFixtureDataUrl('tests/test_assets/models/model_man_white_shirt.jpg', 'image/jpeg')

  const result = await detectErrorImage(jpgDataUrl, null, { skipVision: true })

  if (result.isError) {
    throw new Error(`Expected real JPG fixture to pass guard, got ${JSON.stringify(result)}`)
  }
})

Deno.test('detectErrorImage still rejects an obvious placeholder image', async () => {
  const tinyPlaceholderPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg=='

  const result = await detectErrorImage(tinyPlaceholderPng, null, { skipVision: true })

  if (!result.isError) {
    throw new Error(`Expected placeholder PNG to be rejected, got ${JSON.stringify(result)}`)
  }
})
