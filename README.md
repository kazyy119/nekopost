# ネコポスト（Firebase版）

猫の写真だけを投稿できる、Twitter風の猫SNSです。
ビルド不要の素の HTML/CSS/JS + Firebase JS SDK（CDN import）で動きます。
静的ホスティング（GitHub Pages など、サブパス公開でもOK）にそのまま置けます。
**Firebase Storage は使いません。** 写真は Firestore ドキュメント内に圧縮済み
base64 データURLとして保存するので、**無料 Spark プランのみで完結**します
（Blaze プランへのアップグレードや支払い情報の登録は不要です）。

## 機能

- タイムライン（「おすすめ」＝全投稿の新着順／「フォロー中」＝フォローした人の投稿＋自分の投稿。リアルタイム反映、タグ絞り込み併用可）
- フォロー機能（投稿者名タップでプロフィール表示、フォロー/解除、フォロワー・フォロー中の一覧と人数表示。`follows/{followerId}_{followeeId}` コレクション）
- 写真投稿（キャプション・タグ、投稿前に自動リサイズ・圧縮）
- **猫判定**: 猫が写っていない写真は投稿できません。通過した投稿には「猫判定OK ○%」バッジが付きます
- コメント（リアルタイム）
- 6種リアクション（肉球／ハート／おさかな／毛糸玉／星／ねこ。1人1投稿1つ、付け替え・取り消し可、形別内訳表示）
- 保存ブックマークと保存済みタブ
- マイページ（自分の投稿・表示名編集・フォロワー数／フォロー中数）
- Googleログイン＋ゲスト（匿名）ログイン。ゲストからGoogleへの連携でデータ引き継ぎ可
- 猫カフェ風配色＋ダークモード、PWA対応（ホーム画面に追加可能）

## セットアップ手順

### 1. Firebase プロジェクトを作成

1. [Firebase コンソール](https://console.firebase.google.com/) で「プロジェクトを追加」
2. プロジェクト名（例: `nekopost`）を決めて作成（Google アナリティクスは任意）

### 2. Authentication を有効化

1. 左メニュー「Authentication」→「始める」
2. 「Sign-in method」タブで **Google** を有効化（サポートメールを選択）
3. 同じく **匿名** を有効化（ゲストログイン用）

### 3. Firestore Database を作成

1. 左メニュー「Firestore Database」→「データベースを作成」
2. ロケーションは `asia-northeast1`（東京）など近い場所を選択
3. モードは「本番環境モード」で開始（ルールは後で差し替えます）

### 4. Web アプリを登録して config を取得

1. プロジェクトの概要 →「アプリを追加」→ Web（`</>` アイコン）
2. アプリのニックネーム（例: `nekopost-web`）を入れて登録
   （Firebase Hosting は使わないのでチェック不要）
3. 表示される `firebaseConfig` をコピーし、このリポジトリの **`js/config.js`** に貼り付け

```js
export const firebaseConfig = {
  apiKey: "AIza...",              // ← ここを差し替え
  authDomain: "nekopost.firebaseapp.com",
  projectId: "nekopost",
  storageBucket: "nekopost.firebasestorage.app",  // Storage未使用でもconfigの一部として残す
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef",
};
```

> `apiKey` は秘密鍵ではありません。プロジェクトを識別する公開情報なので、
> コードに含めて GitHub に公開しても問題ありません。
> 実際のアクセス制御はセキュリティルールが行います。

### 5. セキュリティルールを反映

方法A（コンソールに貼り付け・簡単）:

1. Firestore Database →「ルール」タブに、このリポジトリの `firestore.rules` の中身を貼り付けて「公開」
   （Storage は使わないので、`storage.rules` はありません）

方法B（Firebase CLI）:

```bash
npm install -g firebase-tools
firebase login
firebase use <プロジェクトID>
firebase deploy --only firestore:rules
```

### 6. 承認済みドメインを追加（Googleログイン用）

Authentication →「設定」→「承認済みドメイン」に、公開先のドメインを追加します。

- GitHub Pages の場合: `<ユーザー名>.github.io`
- ローカル確認用に `localhost` は最初から入っています

### 7. 公開する（GitHub Pages の例）

1. GitHub にリポジトリを作成し、このフォルダの中身をプッシュ
2. リポジトリの Settings → Pages → Source を「GitHub Actions」または
   「Deploy from a branch（main / root）」に設定
3. `https://<ユーザー名>.github.io/<リポジトリ名>/` で公開されます
   （相対パスで書いてあるのでサブパスでもそのまま動きます）

### 8. サンプル投稿を投入（任意・初回のみ）

ログイン後、マイページの「サンプル投稿を投入（初回のみ）」ボタンを押すと、
「サンプル」表示付きの投稿が6件入ります。既に投入済みの場合は何も起きません（冪等）。

## 猫判定の仕組み（2段構え）

デフォルトは **ブラウザ内判定** です。APIキーは一切使いません。

| | ブラウザ内判定（デフォルト） | Cloud Functions + Gemini |
|---|---|---|
| 方式 | 端末内で二段判定。主判定は COCO-SSD の物体検出（'cat' スコア10%以上で「猫」）、補助は MobileNet の ImageNet 猫カテゴリ（tabby / tiger cat / Persian cat / Siamese cat / Egyptian cat / cougar / lynx）確率合計5%以上。どちらかで通過。通らなければ中央クロップでもう一度判定。犬が強く検出され猫を大きく上回る場合はブロック。誤って猫を弾かないことを優先した緩めの閾値で、ブロック時はスコア内訳が小さく表示され、「これは猫です」と自己申告して投稿することもできる（投稿には「自己申告🐱」バッジが付く） | 写真を Cloud Functions に送り、Gemini API が判定。イラスト・ぬいぐるみ・画面越しの猫も弾ける |
| 費用 | 無料（Spark プランのまま） | **Blaze プラン必須**＋ Gemini API の利用料 |
| 精度 | 長毛猫など分類が寄りやすい写真も物体検出で拾える。犬や風景は弾ける | 高い。毛色などの説明も返せる |
| キー管理 | キー自体が存在しない | キーは Secret Manager にのみ保存。クライアントには置かない |

Gemini 判定に切り替える場合:

1. Firebase プロジェクトを Blaze プランにアップグレード
2. [Google AI Studio](https://aistudio.google.com/apikey) で Gemini API キーを取得
3. `firebase functions:secrets:set GEMINI_API_KEY` で登録
4. `cd functions && npm install` してから `firebase deploy --only functions`
5. `js/config.js` の `CAT_CHECK_MODE` を `"functions"` に変更

判定ロジックは `js/cat-check.js` の `checkCatImage()` に分離してあるので、
方式を変えてもアプリ本体は無変更です。

## データ設計

```
users/{uid}                     … displayName, photoURL, createdAt, updatedAt
users/{uid}/saves/{postId}      … 保存ブックマーク（本人のみ読み書き）
posts/{postId}                  … authorId, authorName, authorPhoto, imageData,
                                  imageWidth, imageHeight, caption,
                                  tags[], catScore, sample, createdAt
posts/{postId}/comments/{id}    … authorId, authorName, authorPhoto, text, createdAt
posts/{postId}/likes/{uid}      … type (paw/heart/fish/yarn/star/cat), createdAt
```

- 写真は `posts.imageData` に `data:image/jpeg;base64,...` 形式で保存。
  投稿前に寸法（最大長辺1080px）とJPEG品質を段階的に下げ、
  base64文字列が**目標40万文字以下（概ね400KB以下）・上限70万文字以下**に
  収まるまで自動圧縮する（`js/image.js`）。上限は `firestore.rules` でも検証
- リアクションはドキュメントIDを uid にすることで「1人1投稿1つ」を構造で保証
- 投稿の更新はルールで全面禁止（他人の書き換え防止）。削除は本人か管理者のみ
- 管理者は custom claim `admin: true` を付けたユーザー（Admin SDK / Firebase CLI で設定）

## 無料枠の目安（Spark プラン）

Storage を使わないため、**無料 Spark プランのみで運用できます**。
Blaze へのアップグレードも支払い情報の登録も不要です。
小規模な利用（友達同士〜数十人）なら無料枠で十分収まります。

Firestore 無料枠（目安）:

- 保存容量: 1GiB
- ドキュメント読み取り: 5万回/日
- ドキュメント書き込み: 2万回/日、削除: 2万回/日
- ネットワーク送信（egress）: 10GiB/月
- Authentication: Google・匿名ログインは無料

写真容量からの投稿可能数の目安:

- 写真1枚は圧縮後、目標40万文字以下（概ね400KB以下。実際は150〜350KB程度が多い）
- 保存1GiB ÷ 1枚300KB ≒ **約3,300投稿**（1枚400KBなら約2,500投稿、
  上限70万文字の写真ばかりでも約1,400投稿）
- コメントやリアクションは1件数百バイト程度なので、容量への影響は小さい

注意点（Storage方式とのトレードオフ）:

- タイムライン表示のたびに投稿ドキュメント（画像込み）を読み取るため、
  読み取り回数と通信量は Storage 方式より増える。最新50件表示なら
  1回の表示で投稿50件分＋リアクション/コメントの読み取りが発生する
- 無料枠を超えた分は課金ではなく、その日の読み書きが止まる形になる
  （翌日リセット）。お金がかかることはない
- 利用者が増えて枠が厳しくなったら、その時点で Storage 方式
  （Blaze）への移行を検討する。`imageData` から画像を取り出して
  Storage へ移す移行は可能

## ローカルで確認する

```bash
cd nekopost
python3 -m http.server 8000
# http://localhost:8000 を開く
```

`js/config.js` が未設定の間は、設定案内画面が表示されます。

## アイコンの再生成

```bash
cd icons && python3 generate_icons.py
```

肉球モチーフのアイコン（192 / 512 / maskable / apple-touch）が再生成されます。

## ファイル構成

```
index.html              … 画面の骨格とスタイル
js/config.js            … Firebase 設定（ここに firebaseConfig を貼る）
js/app.js               … アプリ本体（認証・タイムライン・投稿・コメント等）
js/cat-check.js         … 猫判定（ブラウザ内 / Functions 切替）
js/image.js             … 投稿画像の圧縮（Firestore保存サイズへの自動調整）
manifest.webmanifest    … PWA マニフェスト
sw.js                   … Service Worker（アプリシェルのキャッシュ）
icons/                  … アイコンと生成スクリプト
firestore.rules         … Firestore セキュリティルール
functions/              … Cloud Functions 雛形（Gemini 猫判定・任意）
firebase.json           … Firebase CLI 用設定
```
