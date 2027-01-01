// 猫判定モジュール
//
// 判定関数は checkCatImage(blob) に分離してある。返り値は共通形式:
//   { isCat: boolean, score: number(0..1), reason: string, label?: string }
//
// 方式は config.js の CAT_CHECK_MODE で切り替え:
//   "browser"   … TensorFlow.js MobileNet をブラウザ内で実行（デフォルト・無料・キー不要）
//   "functions" … Cloud Functions の callable "checkCat" を呼ぶ（Gemini API、Blaze 必須）
//                 API キーはサーバー側 Secret Manager にのみ置く。クライアントには置かない。
import { CAT_CHECK_MODE } from "./config.js";

// ImageNet の猫カテゴリ（MobileNet の className に含まれる語）
const CAT_KEYWORDS = [
  "tabby",
  "tiger cat",
  "persian cat",
  "siamese cat",
  "egyptian cat",
  "cougar",
  "lynx",
];
// 犬カテゴリの一部（「猫ではなく犬のようです」と理由を出すため）
const DOG_KEYWORDS = [
  "retriever", "spaniel", "terrier", "poodle", "beagle", "chihuahua",
  "pug", "husky", "malamute", "corgi", "dachshund", "boxer", "rottweiler",
  "doberman", "shepherd", "collie", "dalmatian", "pomeranian", "shiba",
  "akita", "basenji", "whippet", "greyhound", "mastiff", "bulldog",
  "schnauzer", "pinscher", "setter", "pointer", "wolfhound", "samoyed",
  "keeshond", "schipperke", "groenendael", "malinois", "briard",
  "kuvasz", "affenpinscher", "papillon", "toy poodle", "maltese",
  "pekinese", "shih-tzu", "blenheim", "borzoi", "saluki", "vizsla",
  "weimaraner", "bloodhound", "basset", "springer", "cocker",
  "siberian husky", "eskimo dog", "dingo", "dhole",
];

// 閾値: 猫カテゴリ確率の合計がこれ以上で「猫」と判定
const CAT_THRESHOLD = 0.35;
// これ未満は「猫ではない」、間は「判定が曖昧」
const UNCERTAIN_THRESHOLD = 0.15;

let modelPromise = null;

function loadModel() {
  if (!modelPromise) {
    if (!window.mobilenet) {
      return Promise.reject(new Error("MobileNet ライブラリが読み込まれていません"));
    }
    modelPromise = window.mobilenet.load({ version: 2, alpha: 1.0 });
  }
  return modelPromise;
}

async function blobToImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });
    return img;
  } finally {
    // classify が終わるまで URL を保持する必要があるため、呼び出し側で revoke しない。
    // 画像はデコード済みなので、ここで revoke しても描画には影響しない。
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

async function checkCatBrowser(blob) {
  const model = await loadModel();
  const img = await blobToImage(blob);
  const predictions = await model.classify(img, 10);

  let catScore = 0;
  let dogScore = 0;
  let topCatLabel = null;
  for (const p of predictions) {
    const name = p.className.toLowerCase();
    if (CAT_KEYWORDS.some((k) => name.includes(k))) {
      catScore += p.probability;
      if (!topCatLabel) topCatLabel = p.className.split(",")[0];
    } else if (DOG_KEYWORDS.some((k) => name.includes(k))) {
      dogScore += p.probability;
    }
  }

  if (catScore >= CAT_THRESHOLD) {
    return { isCat: true, score: catScore, label: topCatLabel, reason: "猫を確認しました" };
  }
  if (catScore >= UNCERTAIN_THRESHOLD) {
    return {
      isCat: false,
      score: catScore,
      reason: "猫かどうか判定が曖昧でした。猫がはっきり写った写真で試してください",
    };
  }
  if (dogScore >= CAT_THRESHOLD) {
    return {
      isCat: false,
      score: catScore,
      reason: "猫ではなく、犬の写真のようです。ネコポストは猫だけ投稿できます",
    };
  }
  return {
    isCat: false,
    score: catScore,
    reason: "猫が写っていることを確認できませんでした。ネコポストは猫だけ投稿できます",
  };
}

async function checkCatFunctions(blob, functionsInstance) {
  const { httpsCallable } = await import(
    "https://www.gstatic.com/firebasejs/11.6.0/firebase-functions.js"
  );
  const base64 = await blobToBase64(blob);
  const call = httpsCallable(functionsInstance, "checkCat");
  const res = await call({ imageBase64: base64, mimeType: blob.type || "image/jpeg" });
  const d = res.data || {};
  return {
    isCat: !!d.isCat,
    score: typeof d.score === "number" ? d.score : 0,
    label: d.label || null,
    reason: d.reason || (d.isCat ? "猫を確認しました" : "猫を確認できませんでした"),
  };
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * 写真が猫かどうかを判定する。
 * @param {Blob} blob 圧縮済み JPEG
 * @param {object} [functionsInstance] CAT_CHECK_MODE="functions" のときに必要
 */
export async function checkCatImage(blob, functionsInstance) {
  if (CAT_CHECK_MODE === "functions") {
    if (!functionsInstance) throw new Error("Functions が初期化されていません");
    return checkCatFunctions(blob, functionsInstance);
  }
  return checkCatBrowser(blob);
}
