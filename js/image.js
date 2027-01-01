// 投稿画像の圧縮（Firestore ドキュメント内 base64 保存用）
//
// Firebase Storage を使わず、写真を posts ドキュメントの imageData
// （data:image/jpeg;base64,...）として保存する。Firestore の
// ドキュメント上限は 1MiB なので、base64 文字列単体で
//   目標: 400,000 文字以下（概ね 400KB 以下）
//   上限: 700,000 文字以下（概ね 700KB 以下。firestore.rules でも検証）
// に収まるよう、寸法と JPEG 品質を段階的に下げて再圧縮する。
// base64 は ASCII なので「文字数 ≒ バイト数」として扱える。

export const IMAGE_DATA_TARGET_CHARS = 400_000;
export const IMAGE_DATA_MAX_CHARS = 700_000;

// 試行順: 画質の良い順。目標以下になった時点で採用する。
export const COMPRESSION_ATTEMPTS = [
  { maxSize: 1080, quality: 0.82 },
  { maxSize: 1080, quality: 0.72 },
  { maxSize: 960, quality: 0.72 },
  { maxSize: 960, quality: 0.62 },
  { maxSize: 840, quality: 0.62 },
  { maxSize: 840, quality: 0.52 },
  { maxSize: 720, quality: 0.52 },
  { maxSize: 720, quality: 0.45 },
  { maxSize: 600, quality: 0.45 },
  { maxSize: 480, quality: 0.4 },
];

function encodeJpeg(bitmap, maxSize, quality) {
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return { dataUrl, width, height };
}

/**
 * 画像ファイル/Blob を Firestore 保存可能なサイズまで圧縮する。
 * @param {Blob} fileOrBlob 元画像
 * @returns {Promise<{blob: Blob, dataUrl: string, width: number, height: number}>}
 *   blob は猫判定用、dataUrl は posts.imageData として保存する文字列。
 */
export async function compressImageForFirestore(fileOrBlob) {
  const bitmap = await createImageBitmap(fileOrBlob);
  try {
    let smallest = null;
    for (const attempt of COMPRESSION_ATTEMPTS) {
      const encoded = encodeJpeg(bitmap, attempt.maxSize, attempt.quality);
      if (!smallest || encoded.dataUrl.length < smallest.dataUrl.length) {
        smallest = encoded;
      }
      if (encoded.dataUrl.length <= IMAGE_DATA_TARGET_CHARS) {
        return await withBlob(encoded);
      }
    }
    // 目標には届かなくても上限以下なら採用する（画質は落ちるが投稿は通す）
    if (smallest && smallest.dataUrl.length <= IMAGE_DATA_MAX_CHARS) {
      return await withBlob(smallest);
    }
    throw new Error(
      "写真を十分に圧縮できませんでした。別の写真で試してください"
    );
  } finally {
    bitmap.close?.();
  }
}

async function withBlob(encoded) {
  const blob = await (await fetch(encoded.dataUrl)).blob();
  return { blob, ...encoded };
}
