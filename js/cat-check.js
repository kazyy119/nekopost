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
// 誤って猫を弾く方が多少緩いより悪いので、閾値は低めに設定する。
// COCO-SSD が 'cat' をこのスコア以上で検出したら通過
export const COCO_CAT_THRESHOLD = 0.1;
// MobileNet の猫カテゴリ確率合計がこれ以上で通過（0.35 → 0.15 → 0.05 と緩和）
export const MOBILE_CAT_THRESHOLD = 0.05;
// 犬がこの水準で強く検出され、猫スコアを大きく上回る場合はブロック維持
// （犬の写真が低スコアの猫誤検出で通ってしまうのを防ぐ）
export const DOG_STRONG_THRESHOLD = 0.6;
export const DOG_MARGIN = 0.25;
// 猫スコアがこの水準以上あれば「曖昧」メッセージ、それ未満は「確認できない」
const UNCERTAIN_THRESHOLD = 0.03;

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
let backendPromise = null;

// WebGL バックエンドは端末・ドライバによって半精度演算やテクスチャ経路で
// 推論結果が壊れることがある（実機で COCO 猫 1% / MobileNet 猫 0% を確認。
// 同じ画像を Node の CPU 推論にかけると COCO 猫 98% / MobileNet 猫 86%）。
// 確実性を優先し、モデル読み込み前に CPU バックエンドへ固定する。
function ensureBackend(debug) {
  if (!backendPromise) {
    backendPromise = (async () => {
      const tf = window.tf;
      if (!tf) return "tf未読込";
      try {
        if (tf.getBackend && tf.getBackend() !== "cpu") {
          await tf.setBackend("cpu");
        }
        await tf.ready();
      } catch (e) {
        debug.errors.push("CPUバックエンド切替: " + e.message);
        backendPromise = null; // 次回リトライ可能に
      }
      return tf.getBackend ? tf.getBackend() : "不明";
    })();
  }
  return backendPromise;
}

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
  const img = new Image();
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });
    // デコード完了まで待つ。object URL は判定が終わるまで revoke しないこと。
    // 以前は 5 秒で revoke していたため、初回のモデル読み込み（数MB）に
    // 時間がかかると画像が読めなくなり、明らかに猫の写真でもスコア 0 で
    // ブロックされていた（実測では COCO 猫 98% / MobileNet 猫合計 86% の写真）。
    if (img.decode) await img.decode().catch(() => {});
    return { img, url };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

// 推論入力の正規化: <img> を直接モデルに渡さず、いったん canvas に描画した
// ものを渡す。img 直接渡しは tf.browser.fromPixels の経路が端末依存で、
// デコード直後や object URL の状態によって壊れた入力になることがある。
// canvas 化すればピクセルが確定し、寸法も長辺 640px に揃う。
function imageToCanvas(img, maxLong = 640) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = Math.min(1, maxLong / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, cw, ch);
  return canvas;
}

// canvas の平均色（入力が真っ黒・真っ白に壊れていないかの確認用）
function canvasMeanColor(canvas) {
  try {
    const t = document.createElement("canvas");
    t.width = 16; t.height = 16;
    const ctx = t.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0, 16, 16);
    const d = ctx.getImageData(0, 0, 16, 16).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4;
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  } catch {
    return null;
  }
}

// 中央を正方形にクロップした canvas（2回目の視点用）。入力は正規化済み canvas。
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
  const detections = await model.detect(img, 20, 0.01);
  let cat = 0;
  let dog = 0;
  for (const d of detections) {
    if (d.class === "cat") cat = Math.max(cat, d.score);
    else if (d.class === "dog") dog = Math.max(dog, d.score);
  }
  const top = detections.slice(0, 3).map((d) => `${d.class} ${Math.round(d.score * 100)}%`);
  return { cat, dog, top };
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
  const top = predictions.slice(0, 3).map((p) => `${p.className.split(",")[0]} ${Math.round(p.probability * 100)}%`);
  return { cat, dog, label: topCatLabel, top };
}

async function checkCatBrowser(blob) {
  const { img, url } = await blobToImage(blob);
  const debug = { errors: [] };
  try {
    // 推論入力を canvas に正規化してから判定する（img 直接渡しを避ける）
    const input = imageToCanvas(img);
    debug.input = {
      natural: `${img.naturalWidth}x${img.naturalHeight}`,
      canvas: `${input.width}x${input.height}`,
      mean: canvasMeanColor(input),
      blobBytes: blob.size,
      blobType: blob.type,
    };
    // モデル読み込み前に CPU バックエンドへ固定（WebGL 誤動作回避）
    debug.backend = await ensureBackend(debug);
    // 2モデルを並行読み込み。片方が失敗してももう片方で判定する
    const [cocoModel, mobileModel] = await Promise.all([
      loadCoco().catch((e) => { debug.errors.push("COCO読込: " + e.message); return null; }),
      loadMobileNet().catch((e) => { debug.errors.push("MobileNet読込: " + e.message); return null; }),
    ]);
    debug.cocoLoaded = !!cocoModel;
    debug.mobileLoaded = !!mobileModel;

    // 両方とも読み込めない場合は、判定不能で全投稿を止めないよう通過させる
    if (!cocoModel && !mobileModel) {
      return {
        isCat: true, score: 0, label: null, debug,
        reason: "猫判定モデルを読み込めなかったため、判定をスキップしました",
      };
    }

    let inferenceOk = 0;
    // CPU バックエンドでは並行推論しても速くならず、競合の温床になるため直列実行
    const runBoth = async (target, tag) => {
      let coco = { cat: 0, dog: 0, top: [] };
      let mobile = { cat: 0, dog: 0, label: null, top: [] };
      if (cocoModel) {
        try { coco = await runCoco(cocoModel, target); inferenceOk++; }
        catch (e) { debug.errors.push(`COCO判定${tag}: ` + e.message); }
      }
      if (mobileModel) {
        try { mobile = await runMobileNet(mobileModel, target); inferenceOk++; }
        catch (e) { debug.errors.push(`MobileNet判定${tag}: ` + e.message); }
      }
      // 推論のたびに実際のバックエンドを記録（切替が効いているかの証拠）
      if (window.tf?.getBackend) debug.backend = window.tf.getBackend();
      return { coco, mobile };
    };

    const first = await runBoth(input, "");
    let scores = {
      cocoCat: first.coco.cat, cocoDog: first.coco.dog,
      mobileCat: first.mobile.cat, mobileDog: first.mobile.dog,
    };
    debug.first = { ...scores, cocoTop: first.coco.top, mobileTop: first.mobile.top };
    let label = first.mobile.label;
    let decision = decideCat(scores);

    // 通らなかった場合だけ、中央クロップでもう一度見る（負荷は失敗時のみ）
    if (!decision.isCat && !decision.dogDominant) {
      try {
        const crop = centerCrop(input);
        debug.cropSize = `${crop.width}x${crop.height}`;
        const second = await runBoth(crop, "(クロップ)");
        debug.crop = {
          cocoCat: second.coco.cat, cocoDog: second.coco.dog,
          mobileCat: second.mobile.cat, mobileDog: second.mobile.dog,
          cocoTop: second.coco.top, mobileTop: second.mobile.top,
        };
        scores = {
          cocoCat: Math.max(scores.cocoCat, second.coco.cat),
          cocoDog: Math.max(scores.cocoDog, second.coco.dog),
          mobileCat: Math.max(scores.mobileCat, second.mobile.cat),
          mobileDog: Math.max(scores.mobileDog, second.mobile.dog),
        };
        if (!label && second.mobile.label) label = second.mobile.label;
        decision = decideCat(scores);
      } catch (e) {
        debug.errors.push("クロップ判定: " + e.message);
      }
    }
    debug.scores = scores;
    debug.dogDominant = decision.dogDominant;

    // 推論が一度も成功していない（モデル障害・WebGL不可など）場合は
    // スコア 0 で猫を弾かず、判定スキップとして通過させる
    if (inferenceOk === 0) {
      return {
        isCat: true, score: 0, label: null, debug,
        reason: "猫判定を実行できなかったため、判定をスキップしました",
      };
    }

    if (decision.isCat) {
      return { isCat: true, score: decision.score, label: label || null, debug, reason: "猫を確認しました" };
    }
    if (decision.dogDominant) {
      return {
        isCat: false, score: decision.score, debug,
        reason: "猫ではなく、犬の写真のようです。ネコポストは猫だけ投稿できます",
      };
    }
    if (decision.uncertain) {
      return {
        isCat: false, score: decision.score, debug,
        reason: "猫かどうか判定が曖昧でした。猫がはっきり写った写真で試してください",
      };
    }
    return {
      isCat: false, score: decision.score, debug,
      reason: "猫が写っていることを確認できませんでした。ネコポストは猫だけ投稿できます",
    };
  } finally {
    URL.revokeObjectURL(url);
  }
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
