const sharp = require('sharp');

// 320 px provides several pixels per displayed Excel pixel at the grid's size.
// Only the embedded copy changes; files in the photo directory stay untouched.
async function optimizeExcelImage(buffer, extension) {
  try {
    const pipeline = sharp(buffer).resize({ width:320, height:320, fit:'inside', withoutEnlargement:true });
    const metadata = await sharp(buffer).metadata();
    const outputExtension = metadata.hasAlpha ? 'png' : 'jpeg';
    const optimized = await (metadata.hasAlpha
      ? pipeline.png({ compressionLevel:9, palette:true, colours:256, effort:2 })
      : pipeline.jpeg({ quality:80, mozjpeg:true, chromaSubsampling:'4:2:0' })).toBuffer();
    return optimized.length < buffer.length ? { buffer:optimized, extension:outputExtension } : { buffer, extension };
  } catch {
    // A photo Excel can already display must not prevent export if conversion fails.
    return { buffer, extension };
  }
}

module.exports = { optimizeExcelImage };
