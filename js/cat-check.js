// 猫判定モジュール
//
// 判定関数は checkCatImage(blob) に分離してある。返り値は共通形式:
//   { isCat: boolean, score: number(0..1), reason: string, label?: string }
//
// 方式は config.js の CAT_CHECK_MODE で切り替え:
//   "browser"   … ブラウザ内で判定（デフォルト・無料・キー不要）
//                 主判定: COCO-SSD の物体検出（'cat' クラス）
//                 補助  : MobileNet（ImageNet）の猫カテゴリ確率合計
//                 どちらかが十分なスコアなら通過する二段判定。
//                 長毛猫など MobileNet が別クラスに寄せてしまう写真でも、
//                 COCO-SSD が猫として検出できれば通る。
//   "functions" … Cloud Functions の callable "checkCat" を呼ぶ（Gemini API、Blaze 必須）
//                 API キーはサーバー側 Secret Manager にのみ置く。クライアントには置かない。
import { CAT_CHECK_MODE } from "./config.js";

// ---- 閾値（実用寄り。明らかに猫の写真を弾かないことを優先） ----
// COCO-SSD が 'cat' をこのスコア以上で検出したら通過
export const COCO_CAT_THRESHOLD = 0.3;
// MobileNet の猫カテゴリ確率合計がこれ以上で通過（従来 0.35 → 緩和）
export const MOBILE_CAT_THRESHOLD = 0.15;
// 犬がこの水準で強く検出され、猫スコアを大きく上回る場合はブロック維持
// （犬の写真が低スコアの猫誤検出で通ってしまうのを防ぐ）
export const DOG_STRONG_THRESHOLD = 0.6;
export const DOG_MARGIN = 0.25;
// 猫スコアがこの水準以上あれば「曖昧」メッセージ、それ未満は「確認できない」
const UNCERTAIN_THRESHOLD = 0.08;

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

/**
 * スコアから最終判定を決める純粋関数（単体テスト可能）。
 * @param {{cocoCat?:number, cocoDog?:number, mobileCat?:number, mobileDog?:number}} s
 * @returns {{isCat:boolean, score:number, dogDominant:boolean, uncertain:boolean}}
 */
export function decideCat(s) {
  const cocoCat = s.cocoCat || 0;
  const cocoDog = s.cocoDog || 0;
  const mobileCat = s.mobileCat || 0;
  const mobileDog = s.mobileDog || 0;
  const catScore = Math.min(1, Math.max(cocoCat, mobileCat));

  // 犬が強く、猫を大きく上回っている場合は犬の写真とみなす
  const dogDominant =
    (cocoDog >= DOG_STRONG_THRESHOLD && cocoDog > cocoCat + DOG_MARGIN) ||
    (mobileDog >= 0.35 && mobileDog > mobileCat + 0.2 && cocoCat < COCO_CAT_THRESHOLD);

  const passByCoco = cocoCat >= COCO_CAT_THRESHOLD;
  const passByMobile = mobileCat >= MOBILE_CAT_THRESHOLD;
  const isCat = (passByCoco || passByMobile) && !dogDominant;

  return {
    isCat,
    score: catScore,
    dogDominant,
    uncertain: !isCat && catScore >= UNCERTAIN_THRESHOLD,
  };
}

let cocoPromise = null;
let mobilePromise = null;

function loadCoco() {
  if (!cocoPromise) {
    if (!window.cocoSsd) {
      return Promise.reject(new Error("COCO-SSD ライブラリが読み込まれていません"));
    }
    // lite_mobilenet_v2 は軽量でモバイルでも速い
    cocoPromise = window.cocoSsd.load({ base: "lite_mobilenet_v2" });
    // 失敗したら次回リトライできるようにする
    cocoPromise.catch(() => { cocoPromise = null; });
  }
  return cocoPromise;
}

function loadMobileNet() {
  if (!mobilePromise) {
    if (!window.mobilenet) {
      return Promise.reject(new Error("MobileNet ライブラリが読み込まれていません"));
    }
    mobilePromise = window.mobilenet.load({ version: 2, alpha: 1.0 });
    mobilePromise.catch(() => { mobilePromise = null; });
  }
  return mobilePromise;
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
    // 画像はデコード済みなので、少し待ってから revoke しても描画には影響しない
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

// 中央を正方形にクロップした canvas（2回目の視点用）
function centerCrop(img, ratio = 0.75) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const side = Math.floor(Math.min(w, h) * ratio);
  const sx = Math.floor((w - side) / 2);
  const sy = Math.floor((h - side) / 2);
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  canvas.getContext("2d").drawImage(img, sx, sy, side, side, 0, 0, side, side);
  return canvas;
}

async function runCoco(model, img) {
  const detections = await model.detect(img);
  let cat = 0;
  let dog = 0;
  for (const d of detections) {
    if (d.class === "cat") cat = Math.max(cat, d.score);
    else if (d.class === "dog") dog = Math.max(dog, d.score);
  }
  return { cat, dog };
}

async function runMobileNet(model, img) {
  const predictions = await model.classify(img, 10);
  let cat = 0;
  let dog = 0;
  let topCatLabel = null;
  for (const p of predictions) {
    const name = p.className.toLowerCase();
    if (CAT_KEYWORDS.some((k) => name.includes(k))) {
      cat += p.probability;
      if (!topCatLabel) topCatLabel = p.className.split(",")[0];
    } else if (DOG_KEYWORDS.some((k) => name.includes(k))) {
      dog += p.probability;
    }
  }
  return { cat, dog, label: topCatLabel };
}

async function checkCatBrowser(blob) {
  const img = await blobToImage(blob);

  // 2モデルを並行読み込み。片方が失敗してももう片方で判定する
  const [cocoModel, mobileModel] = await Promise.all([
    loadCoco().catch(() => null),
    loadMobileNet().catch(() => null),
  ]);

  // 両方とも読み込めない場合は、判定不能で全投稿を止めないよう通過させる
  // （CDN障害時などのフォールバック。score は 0 で表示される）
  if (!cocoModel && !mobileModel) {
    return {
      isCat: true,
      score: 0,
      label: null,
      reason: "猫判定モデルを読み込めなかったため、判定をスキップしました",
    };
  }

  const [coco, mobile] = await Promise.all([
    cocoModel ? runCoco(cocoModel, img).catch(() => ({ cat: 0, dog: 0 })) : { cat: 0, dog: 0 },
    mobileModel
      ? runMobileNet(mobileModel, img).catch(() => ({ cat: 0, dog: 0, label: null }))
      : { cat: 0, dog: 0, label: null },
  ]);

  let scores = {
    cocoCat: coco.cat,
    cocoDog: coco.dog,
    mobileCat: mobile.cat,
    mobileDog: mobile.dog,
  };
  let decision = decideCat(scores);

  // 通らなかった場合だけ、中央クロップでもう一度見る（負荷は失敗時のみ）
  // 猫が画面中央に大きく写っている写真で効く
  if (!decision.isCat && !decision.dogDominant && (cocoModel || mobileModel)) {
    try {
      const crop = centerCrop(img);
      const [coco2, mobile2] = await Promise.all([
        cocoModel ? runCoco(cocoModel, crop).catch(() => ({ cat: 0, dog: 0 })) : { cat: 0, dog: 0 },
        mobileModel
          ? runMobileNet(mobileModel, crop).catch(() => ({ cat: 0, dog: 0, label: null }))
          : { cat: 0, dog: 0, label: null },
      ]);
      scores = {
        cocoCat: Math.max(scores.cocoCat, coco2.cat),
        cocoDog: Math.max(scores.cocoDog, coco2.dog),
        mobileCat: Math.max(scores.mobileCat, mobile2.cat),
        mobileDog: Math.max(scores.mobileDog, mobile2.dog),
      };
      if (!mobile.label && mobile2.label) mobile.label = mobile2.label;
      decision = decideCat(scores);
    } catch (e) {
      // クロップ判定の失敗は無視して1回目の結果を使う
    }
  }

  if (decision.isCat) {
    return {
      isCat: true,
      score: decision.score,
      label: mobile.label || null,
      reason: "猫を確認しました",
    };
  }
  if (decision.dogDominant) {
    return {
      isCat: false,
      score: decision.score,
      reason: "猫ではなく、犬の写真のようです。ネコポストは猫だけ投稿できます",
    };
  }
  if (decision.uncertain) {
    return {
      isCat: false,
      score: decision.score,
      reason: "猫かどうか判定が曖昧でした。猫がはっきり写った写真で試してください",
    };
  }
  return {
    isCat: false,
    score: decision.score,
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
