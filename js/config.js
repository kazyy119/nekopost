// Firebase 設定（プロジェクト nekopost）
//
// 注意: この apiKey は「秘密鍵」ではありません。Firebase の Web apiKey は
// プロジェクトを識別するための公開情報で、コードに含めて公開して問題ありません。
// 実際のアクセス制御は firestore.rules が行います。
// （Gemini API キーのような本物の秘密は、絶対にここに書かないこと）
//
// 写真は Firebase Storage ではなく Firestore ドキュメント内に
// base64 データURLとして保存するため、Storage は未使用です
// （無料 Spark プランのみで完結。storageBucket は config の一部として残しています）。
export const firebaseConfig = {
  apiKey: "AIzaSyB6KOmTKEIX04PtVGyrnV3LWuqtYvxv51g",
  authDomain: "nekopost.firebaseapp.com",
  projectId: "nekopost",
  storageBucket: "nekopost.firebasestorage.app",
  messagingSenderId: "17644486141",
  appId: "1:17644486141:web:7c883963c89f32c3f7ad94",
  measurementId: "G-709VC66TSB",
};

// 猫判定の方式: "browser"（デフォルト・無料） | "functions"（Cloud Functions + Gemini、Blaze 必須）
// 無料プランのまま使う場合は "browser" のままにしてください。
// functions を使う場合は functions/ をデプロイし、README の手順で Gemini API キーを
// Secret Manager に登録してください。
export const CAT_CHECK_MODE = "browser";

export function isConfigReady() {
  return (
    firebaseConfig.apiKey &&
    !firebaseConfig.apiKey.startsWith("YOUR_") &&
    firebaseConfig.projectId &&
    !firebaseConfig.projectId.startsWith("YOUR_")
  );
}
