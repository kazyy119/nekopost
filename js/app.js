import { firebaseConfig, isConfigReady, CAT_CHECK_MODE } from "./config.js";
import { checkCatImage } from "./cat-check.js";
import { compressImageForFirestore } from "./image.js";

const $ = (sel) => document.querySelector(sel);
const main = $("#main");

// ---------- テーマ ----------
const savedTheme = localStorage.getItem("nekopost-theme");
if (savedTheme) document.documentElement.dataset.theme = savedTheme;
$("#themeBtn").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("nekopost-theme", next);
  $("#themeBtn").textContent = next === "dark" ? "☀️" : "🌙";
});
if (document.documentElement.dataset.theme === "dark") $("#themeBtn").textContent = "☀️";

// ---------- トースト ----------
let toastTimer = null;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function timeAgo(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const sec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (sec < 60) return "たった今";
  if (sec < 3600) return `${Math.floor(sec / 60)}分前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}時間前`;
  if (sec < 86400 * 7) return `${Math.floor(sec / 86400)}日前`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

// ---------- リアクション定義 ----------
const REACTIONS = [
  { type: "paw", label: "肉球", color: "#ff7a59" },
  { type: "heart", label: "ハート", color: "#ef4f7d" },
  { type: "fish", label: "おさかな", color: "#3d9bd6" },
  { type: "yarn", label: "毛糸玉", color: "#9b6dd6" },
  { type: "star", label: "星", color: "#f5a623" },
  { type: "cat", label: "ねこ", color: "#a9744f" },
];
const REACTION_MAP = Object.fromEntries(REACTIONS.map((r) => [r.type, r]));

function reactionSvg(type, filled) {
  const c = REACTION_MAP[type]?.color || "#ff7a59";
  const fill = filled ? c : "none";
  const stroke = c;
  const sw = filled ? 0 : 1.8;
  const common = `viewBox="0 0 24 24" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"`;
  switch (type) {
    case "paw":
      return `<svg ${common}><ellipse cx="12" cy="15.5" rx="4.6" ry="3.8"/><ellipse cx="5.2" cy="11" rx="2" ry="2.6" transform="rotate(-18 5.2 11)"/><ellipse cx="9" cy="7.6" rx="2.1" ry="2.8" transform="rotate(-6 9 7.6)"/><ellipse cx="15" cy="7.6" rx="2.1" ry="2.8" transform="rotate(6 15 7.6)"/><ellipse cx="18.8" cy="11" rx="2" ry="2.6" transform="rotate(18 18.8 11)"/></svg>`;
    case "heart":
      return `<svg ${common}><path d="M12 20.5C6 16.5 3 13.2 3 9.6 3 6.9 5 5 7.4 5c1.8 0 3.5 1 4.6 2.6C13.1 6 14.8 5 16.6 5 19 5 21 6.9 21 9.6c0 3.6-3 6.9-9 10.9z"/></svg>`;
    case "fish":
      return `<svg ${common}><path d="M3 12c3.2-4 7-6 10.5-6 3 0 5.5 1.6 7.5 3.4L18 12l3 2.6c-2 1.8-4.5 3.4-7.5 3.4C10 18 6.2 16 3 12z"/><circle cx="8" cy="10.8" r="1.1" fill="${filled ? "#fff" : c}" stroke="none"/></svg>`;
    case "yarn":
      return `<svg ${common}><circle cx="11" cy="12" r="7.5"/><path d="M5 8.5c4 2.5 8 3 12.5 1.5M4.5 13c4.5 1.8 9.5 1.6 13.5-.5M7 5.8c2.5 4 3.2 8.5 2 13M14.5 5.5c-2 4.2-2.4 8.8-1.2 13.2M17.5 17.5c2 1.2 3 2.8 3.2 4.5" fill="none"/></svg>`;
    case "star":
      return `<svg ${common}><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/></svg>`;
    case "cat":
      return `<svg ${common}><path d="M5 10V4.5L9.5 7a8.5 8.5 0 0 1 5 0L19 4.5V10a8 8 0 1 1-14 0z"/><circle cx="9" cy="13.5" r="1.1" fill="${filled ? "#fff" : c}" stroke="none"/><circle cx="15" cy="13.5" r="1.1" fill="${filled ? "#fff" : c}" stroke="none"/><path d="M11 16.8h2l-1 1.2z" fill="${filled ? "#fff" : c}" stroke="none"/></svg>`;
    default:
      return "";
  }
}

// ---------- 未設定時の案内 ----------
if (!isConfigReady()) {
  main.innerHTML = `
    <div class="setup-box">
      <h2>🐾 ネコポストへようこそ</h2>
      <p>まだ Firebase の設定が入っていません。公開するには、次の手順が必要です（詳しくは <code>README.md</code>）。</p>
      <ol>
        <li><a href="https://console.firebase.google.com/" target="_blank" rel="noopener">Firebase コンソール</a>でプロジェクトを作成</li>
        <li>Authentication で「Google」と「匿名」を有効化</li>
        <li>Firestore Database を作成</li>
        <li>Web アプリを登録して <code>firebaseConfig</code> を取得し、<code>js/config.js</code> に貼り付け</li>
        <li><code>firestore.rules</code> をコンソールに貼り付けて公開</li>
      </ol>
      <p class="muted">設定が終わると、この画面の代わりにログイン画面が表示されます。</p>
    </div>`;
  throw new Error("Firebase config not set");
}

// ---------- Firebase 初期化 ----------
const FB = "https://www.gstatic.com/firebasejs/11.6.0";
const { initializeApp } = await import(`${FB}/firebase-app.js`);
const authMod = await import(`${FB}/firebase-auth.js`);
const fsMod = await import(`${FB}/firebase-firestore.js`);

const app = initializeApp(firebaseConfig);
const auth = authMod.getAuth(app);
const db = fsMod.getFirestore(app);
let functionsInstance = null;
if (CAT_CHECK_MODE === "functions") {
  const fnMod = await import(`${FB}/firebase-functions.js`);
  functionsInstance = fnMod.getFunctions(app, "asia-northeast1");
}

// ---------- 状態 ----------
let currentUser = null;
let myProfile = null;
let currentTab = "home";
let homeFeed = "recommend"; // "recommend" | "following"
let viewingUid = null; // 他人のプロフィール表示中
let viewingProfile = null;
let myFollowing = new Set(); // 自分がフォロー中のuid
let tagFilter = null;
let posts = [];
let likesByPost = new Map(); // postId -> [{uid, type}]
let commentCounts = new Map();
let mySaves = new Set();
let unsubscribers = [];
let preferredReaction = localStorage.getItem("nekopost-reaction") || "paw";
if (!REACTION_MAP[preferredReaction]) preferredReaction = "paw";

function clearListeners() {
  unsubscribers.forEach((u) => u());
  unsubscribers = [];
}

// ---------- 認証 ----------
authMod.onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  clearListeners();
  if (!user) {
    $("#fab").style.display = "none";
    $("#bottomNav").style.display = "none";
    $("#accountBtn").style.display = "none";
    renderLogin();
    return;
  }
  $("#fab").style.display = "grid";
  $("#bottomNav").style.display = "flex";
  $("#accountBtn").style.display = "grid";
  await ensureProfile(user);
  watchFollowing();
  subscribePosts();
});

async function ensureProfile(user) {
  const ref = fsMod.doc(db, "users", user.uid);
  const snap = await fsMod.getDoc(ref);
  if (!snap.exists()) {
    myProfile = {
      displayName: user.displayName || (user.isAnonymous ? "ゲストねこ" : "ねこ好き"),
      photoURL: user.photoURL || "",
      createdAt: fsMod.serverTimestamp(),
      updatedAt: fsMod.serverTimestamp(),
    };
    await fsMod.setDoc(ref, myProfile);
  } else {
    myProfile = snap.data();
  }
}

function renderLogin() {
  main.innerHTML = `
    <div class="card login-box">
      <div class="big">🐱</div>
      <h2>ネコポスト</h2>
      <p class="muted">猫の写真だけが流れるSNSです。<br>ログインして、うちの子を投稿しましょう。</p>
      <div class="login-btns">
        <button class="btn" id="googleLoginBtn">Googleでログイン</button>
        <button class="btn ghost" id="guestLoginBtn">ゲストとして始める</button>
      </div>
      <p class="muted" style="margin-top:16px">ゲストで始めても、あとからGoogleアカウントと連携して<br>投稿や保存を引き継げます。</p>
    </div>`;
  $("#googleLoginBtn").addEventListener("click", async () => {
    try {
      await authMod.signInWithPopup(auth, new authMod.GoogleAuthProvider());
    } catch (e) {
      toast("ログインに失敗しました: " + e.message);
    }
  });
  $("#guestLoginBtn").addEventListener("click", async () => {
    try {
      await authMod.signInAnonymously(auth);
    } catch (e) {
      toast("ゲストログインに失敗しました: " + e.message);
    }
  });
}

// ---------- 投稿の購読 ----------
function subscribePosts() {
  clearListeners();
  watchSaves();
  watchFollowing();
  let q;
  if (currentTab === "mypage") {
    q = fsMod.query(
      fsMod.collection(db, "posts"),
      fsMod.where("authorId", "==", currentUser.uid)
    );
  } else if (currentTab === "profile" && viewingUid) {
    q = fsMod.query(
      fsMod.collection(db, "posts"),
      fsMod.where("authorId", "==", viewingUid)
    );
  } else if (tagFilter) {
    q = fsMod.query(
      fsMod.collection(db, "posts"),
      fsMod.where("tags", "array-contains", tagFilter)
    );
  } else {
    q = fsMod.query(
      fsMod.collection(db, "posts"),
      fsMod.orderBy("createdAt", "desc"),
      fsMod.limit(currentTab === "home" && homeFeed === "following" ? 100 : 50)
    );
  }
  const unsub = fsMod.onSnapshot(q, (snap) => {
    posts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    posts.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    if (currentTab === "saved") {
      posts = posts.filter((p) => mySaves.has(p.id));
    }
    if (currentTab === "home" && homeFeed === "following" && !tagFilter) {
      posts = posts.filter((p) => p.authorId === currentUser.uid || myFollowing.has(p.authorId));
    } else if (currentTab === "home" && homeFeed === "following" && tagFilter) {
      posts = posts.filter((p) => p.authorId === currentUser.uid || myFollowing.has(p.authorId));
    }
    renderMain();
    watchPostChildren();
  }, (err) => {
    main.innerHTML = `<div class="center-box"><div class="big">🙀</div>読み込みに失敗しました。<br><span class="muted">${esc(err.message)}</span></div>`;
  });
  unsubscribers.push(unsub);
}

// ---------- フォロー ----------
// follows/{followerId}_{followeeId} の単一コレクション。
// 書き込みは1ドキュメントのみで、フォロー中一覧・フォロワー数はクエリで取得する。
function followDocId(followerId, followeeId) {
  return `${followerId}_${followeeId}`;
}

function watchFollowing() {
  if (!currentUser) return;
  const q = fsMod.query(
    fsMod.collection(db, "follows"),
    fsMod.where("followerId", "==", currentUser.uid)
  );
  const unsub = fsMod.onSnapshot(q, (snap) => {
    myFollowing = new Set(snap.docs.map((d) => d.data().followeeId));
    updateFollowButtons();
    const el = document.querySelector("[data-my-following-count]");
    if (el) el.textContent = myFollowing.size;
    if (currentTab === "home" && homeFeed === "following") renderMain();
  }, () => {
    // ルール未公開などで読めない場合は空として扱い、アプリ全体は止めない
    myFollowing = new Set();
  });
  unsubscribers.push(unsub);
}

async function toggleFollow(targetUid) {
  if (!targetUid || targetUid === currentUser.uid) return;
  const ref = fsMod.doc(db, "follows", followDocId(currentUser.uid, targetUid));
  try {
    if (myFollowing.has(targetUid)) {
      await fsMod.deleteDoc(ref);
      toast("フォローを解除しました");
    } else {
      await fsMod.setDoc(ref, {
        followerId: currentUser.uid,
        followeeId: targetUid,
        createdAt: fsMod.serverTimestamp(),
      });
      toast("フォローしました🐾");
    }
  } catch (e) {
    toast("フォロー操作に失敗しました: " + e.message);
  }
}

function followBtnHtml(targetUid) {
  if (!targetUid || targetUid === currentUser?.uid) return "";
  const following = myFollowing.has(targetUid);
  return `<button class="btn small ${following ? "ghost" : ""}" data-follow-btn="${esc(targetUid)}">${following ? "フォロー中" : "フォローする"}</button>`;
}

function updateFollowButtons() {
  document.querySelectorAll("[data-follow-btn]").forEach((btn) => {
    const following = myFollowing.has(btn.dataset.followBtn);
    btn.textContent = following ? "フォロー中" : "フォローする";
    btn.classList.toggle("ghost", following);
  });
}

async function followCounts(uid) {
  try {
    const followersQ = fsMod.query(fsMod.collection(db, "follows"), fsMod.where("followeeId", "==", uid));
    const followingQ = fsMod.query(fsMod.collection(db, "follows"), fsMod.where("followerId", "==", uid));
    if (fsMod.getCountFromServer) {
      const [a, b] = await Promise.all([fsMod.getCountFromServer(followersQ), fsMod.getCountFromServer(followingQ)]);
      return { followers: a.data().count, following: b.data().count };
    }
    const [a, b] = await Promise.all([fsMod.getDocs(followersQ), fsMod.getDocs(followingQ)]);
    return { followers: a.size, following: b.size };
  } catch {
    return { followers: null, following: null };
  }
}

function countsHtml(uid, isMe) {
  return `<div class="follow-counts">
    <button data-follow-list="following" data-uid="${esc(uid)}"><strong ${isMe ? "data-my-following-count" : `data-following-count="${esc(uid)}"`}>-</strong> フォロー中</button>
    <button data-follow-list="followers" data-uid="${esc(uid)}"><strong data-follower-count="${esc(uid)}">-</strong> フォロワー</button>
  </div>`;
}

async function fillCounts(uid) {
  const { followers, following } = await followCounts(uid);
  document.querySelectorAll(`[data-follower-count="${uid}"]`).forEach((el) => {
    el.textContent = followers ?? "-";
  });
  if (uid !== currentUser.uid) {
    document.querySelectorAll(`[data-following-count="${uid}"]`).forEach((el) => {
      el.textContent = following ?? "-";
    });
  } else {
    const el = document.querySelector("[data-my-following-count]");
    if (el) el.textContent = myFollowing.size;
  }
}

async function openFollowList(uid, kind) {
  openSheet(`<h2>${kind === "followers" ? "フォロワー" : "フォロー中"}</h2><div class="muted">読み込み中…</div>`);
  try {
    const field = kind === "followers" ? "followeeId" : "followerId";
    const snap = await fsMod.getDocs(
      fsMod.query(fsMod.collection(db, "follows"), fsMod.where(field, "==", uid))
    );
    const ids = snap.docs.map((d) => kind === "followers" ? d.data().followerId : d.data().followeeId);
    if (!ids.length) {
      openSheet(`<h2>${kind === "followers" ? "フォロワー" : "フォロー中"}</h2>
        <div class="center-box"><div class="big">🐈</div>${kind === "followers" ? "まだフォロワーはいません。" : "まだ誰もフォローしていません。"}</div>`);
      return;
    }
    const profiles = await Promise.all(ids.map(async (id) => {
      const docSnap = await fsMod.getDoc(fsMod.doc(db, "users", id)).catch(() => null);
      return { uid: id, ...(docSnap?.exists() ? docSnap.data() : {}) };
    }));
    openSheet(`<h2>${kind === "followers" ? "フォロワー" : "フォロー中"}</h2>` +
      profiles.map((pr) => `
        <div class="user-row">
          <button class="user-row-main" data-open-profile="${esc(pr.uid)}">
            ${avatarHtml(pr.displayName, pr.photoURL)}
            <span class="author-name">${esc(pr.displayName || "ねこ好き")}</span>
          </button>
          ${followBtnHtml(pr.uid)}
        </div>`).join(""));
    bindProfileLinks(sheet);
    sheet.querySelectorAll("[data-follow-btn]").forEach((btn) =>
      btn.addEventListener("click", () => toggleFollow(btn.dataset.followBtn)));
  } catch (e) {
    openSheet(`<h2>${kind === "followers" ? "フォロワー" : "フォロー中"}</h2>
      <div class="center-box">読み込みに失敗しました。<br><span class="muted">${esc(e.message)}</span></div>`);
  }
}

function bindProfileLinks(root) {
  root.querySelectorAll("[data-open-profile]").forEach((el) =>
    el.addEventListener("click", () => openProfile(el.dataset.openProfile)));
  root.querySelectorAll("[data-follow-list]").forEach((el) =>
    el.addEventListener("click", () => openFollowList(el.dataset.uid, el.dataset.followList)));
}

async function openProfile(uid) {
  if (!uid) return;
  closeSheet();
  if (uid === currentUser.uid) {
    currentTab = "mypage";
    viewingUid = null;
    syncNav();
    subscribePosts();
    return;
  }
  viewingUid = uid;
  viewingProfile = null;
  currentTab = "profile";
  syncNav();
  subscribePosts();
  try {
    const snap = await fsMod.getDoc(fsMod.doc(db, "users", uid));
    if (viewingUid === uid) {
      viewingProfile = snap.exists() ? snap.data() : {};
      renderMain();
    }
  } catch { /* 投稿側のauthorNameで代替表示 */ }
}

function watchSaves() {
  if (!currentUser) return;
  const q = fsMod.collection(db, "users", currentUser.uid, "saves");
  const unsub = fsMod.onSnapshot(q, (snap) => {
    mySaves = new Set(snap.docs.map((d) => d.id));
    if (currentTab === "saved") subscribePosts();
    else updateSaveButtons();
  });
  unsubscribers.push(unsub);
}

let childUnsubs = [];
function watchPostChildren() {
  childUnsubs.forEach((u) => u());
  childUnsubs = [];
  for (const post of posts) {
    const likesQ = fsMod.collection(db, "posts", post.id, "likes");
    childUnsubs.push(fsMod.onSnapshot(likesQ, (snap) => {
      likesByPost.set(post.id, snap.docs.map((d) => ({ uid: d.id, ...d.data() })));
      updateReactionUI(post.id);
    }));
    const commentsQ = fsMod.collection(db, "posts", post.id, "comments");
    childUnsubs.push(fsMod.onSnapshot(commentsQ, (snap) => {
      commentCounts.set(post.id, snap.size);
      const el = document.querySelector(`[data-comment-count="${post.id}"]`);
      if (el) el.textContent = snap.size;
    }));
  }
}

// ---------- 描画 ----------
function feedTabsHtml() {
  return `<div class="feed-tabs" role="tablist">
    <button role="tab" data-feed-tab="recommend" class="${homeFeed === "recommend" ? "active" : ""}">おすすめ</button>
    <button role="tab" data-feed-tab="following" class="${homeFeed === "following" ? "active" : ""}">フォロー中</button>
  </div>`;
}

function bindFeedTabs() {
  main.querySelectorAll("[data-feed-tab]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (homeFeed === btn.dataset.feedTab) return;
      homeFeed = btn.dataset.feedTab;
      subscribePosts();
    }));
}

function renderProfilePage() {
  const uid = viewingUid;
  const name = viewingProfile?.displayName || posts[0]?.authorName || "ねこ好き";
  const photo = viewingProfile?.photoURL || posts[0]?.authorPhoto || "";
  main.innerHTML = `
    <button class="btn ghost small" id="backHomeBtn" style="margin-bottom:12px">← ホームに戻る</button>
    <div class="card">
      <div class="profile-head">
        ${avatarHtml(name, photo)}
        <div class="author-name" style="font-size:19px">${esc(name)}</div>
        ${countsHtml(uid, false)}
        <div style="margin-top:12px">${followBtnHtml(uid)}</div>
      </div>
    </div>
    <h3 style="margin:18px 4px 10px">${esc(name)}さんの投稿</h3>
    ${posts.length ? posts.map(postCardHtml).join("") : `<div class="center-box"><div class="big">🐈</div>まだ投稿がありません。</div>`}`;
  bindPostEvents();
  bindProfileLinks(main);
  fillCounts(uid);
  $("#backHomeBtn").addEventListener("click", () => {
    viewingUid = null;
    currentTab = "home";
    syncNav();
    subscribePosts();
  });
}

function renderMain() {
  if (currentTab === "mypage") {
    renderMyPage();
    return;
  }
  if (currentTab === "profile") {
    renderProfilePage();
    return;
  }
  const filterHtml = tagFilter
    ? `<div class="tag-filter"><span>#${esc(tagFilter)}</span>
       <button class="btn ghost small" id="clearTagBtn">絞り込み解除</button></div>`
    : "";
  const tabsHtml = currentTab === "home" ? feedTabsHtml() : "";
  if (posts.length === 0) {
    let emptyMsg;
    if (currentTab === "saved") {
      emptyMsg = "保存した投稿はまだありません。";
    } else if (currentTab === "home" && homeFeed === "following" && myFollowing.size === 0) {
      emptyMsg = `まだ誰もフォローしていません。<br>気になる猫の投稿者名をタップして、フォローしてみましょう。
        <div style="margin-top:16px"><button class="btn" id="goRecommendBtn">おすすめを見る</button></div>`;
    } else if (currentTab === "home" && homeFeed === "following") {
      emptyMsg = "フォロー中の人の新しい投稿はまだありません。";
    } else {
      emptyMsg = "まだ投稿がありません。<br>最初の猫を投稿しましょう！";
    }
    main.innerHTML = tabsHtml + filterHtml + `
      <div class="center-box"><div class="big">🐈</div>${emptyMsg}</div>`;
  } else {
    main.innerHTML = tabsHtml + filterHtml + posts.map(postCardHtml).join("");
  }
  bindFeedTabs();
  bindPostEvents();
  const goBtn = $("#goRecommendBtn");
  if (goBtn) goBtn.addEventListener("click", () => { homeFeed = "recommend"; subscribePosts(); });
  const clearBtn = $("#clearTagBtn");
  if (clearBtn) clearBtn.addEventListener("click", () => { tagFilter = null; subscribePosts(); });
}

function avatarHtml(name, photoURL) {
  if (photoURL) return `<div class="avatar"><img src="${esc(photoURL)}" alt=""></div>`;
  return `<div class="avatar">🐱</div>`;
}

function postCardHtml(post) {
  const mine = currentUser && post.authorId === currentUser.uid;
  const scoreBadge = typeof post.catScore === "number"
    ? (post.catScore >= 0.05
        ? `<span class="badge">猫判定OK ${Math.round(post.catScore * 100)}%</span>`
        : `<span class="badge sample">自己申告🐱</span>`)
    : "";
  const sampleBadge = post.sample ? `<span class="badge sample">サンプル</span>` : "";
  const tags = (post.tags || []).map((t) =>
    `<button class="tag" data-tag="${esc(t)}">#${esc(t)}</button>`).join("");
  const aspect = post.imageWidth && post.imageHeight
    ? ` style="aspect-ratio:${post.imageWidth}/${post.imageHeight}; object-fit:cover"` : "";
  return `
  <article class="card" data-post="${post.id}">
    <div class="post-head">
      <button class="author-link" data-open-profile="${esc(post.authorId || "")}" aria-label="プロフィールを見る">
        ${avatarHtml(post.authorName, post.authorPhoto)}
        <span class="author-meta">
          <span class="author-name">${esc(post.authorName || "ねこ好き")}</span>
          <span class="post-time">${timeAgo(post.createdAt)}</span>
        </span>
      </button>
      <div class="grow"></div>
      ${sampleBadge}${scoreBadge}
      ${mine ? `<button class="comment-del" data-delete-post="${post.id}" aria-label="投稿を削除">🗑</button>` : ""}
    </div>
    <img class="post-img" src="${esc(post.imageData || post.imageUrl || "")}" alt="猫の写真" loading="lazy"${aspect} data-dbltap="${post.id}">
    <div class="post-body">
      ${post.caption ? `<div class="caption">${esc(post.caption)}</div>` : ""}
      ${tags ? `<div class="tags">${tags}</div>` : ""}
    </div>
    <div class="reaction-summary" data-reaction-summary="${post.id}"></div>
    <div class="post-actions">
      <span style="position:relative; display:inline-flex">
        <button class="action-btn" data-reaction-btn="${post.id}"></button>
        <button class="action-btn" data-palette-btn="${post.id}" aria-label="リアクションの形を選ぶ" style="padding:7px 6px">▾</button>
      </span>
      <button class="action-btn" data-comments-btn="${post.id}">💬 <span data-comment-count="${post.id}">${commentCounts.get(post.id) || 0}</span></button>
      <span class="spacer"></span>
      <button class="action-btn" data-save-btn="${post.id}"></button>
    </div>
    <div class="comments" data-comments="${post.id}"></div>
  </article>`;
}

function myReaction(postId) {
  const likes = likesByPost.get(postId) || [];
  return likes.find((l) => l.uid === currentUser?.uid)?.type || null;
}

function updateReactionUI(postId) {
  const likes = likesByPost.get(postId) || [];
  const mine = myReaction(postId);
  const btn = document.querySelector(`[data-reaction-btn="${postId}"]`);
  if (btn) {
    const type = mine || preferredReaction;
    btn.innerHTML = `${reactionSvg(type, !!mine)}<span>${likes.length}</span>`;
    btn.classList.toggle("on", !!mine);
    btn.title = `${REACTION_MAP[type].label}でリアクション`;
  }
  const summary = document.querySelector(`[data-reaction-summary="${postId}"]`);
  if (summary) {
    const counts = {};
    likes.forEach((l) => { counts[l.type] = (counts[l.type] || 0) + 1; });
    summary.innerHTML = REACTIONS
      .filter((r) => counts[r.type])
      .map((r) => `<span>${reactionSvg(r.type, true)}${counts[r.type]}</span>`)
      .join("");
  }
}

function updateSaveButtons() {
  document.querySelectorAll("[data-save-btn]").forEach((btn) => {
    const saved = mySaves.has(btn.dataset.saveBtn);
    btn.textContent = saved ? "🔖 保存済み" : "🔖 保存";
    btn.classList.toggle("on", saved);
  });
}

function bindPostEvents() {
  posts.forEach((p) => updateReactionUI(p.id));
  updateSaveButtons();
  bindProfileLinks(main);
  main.querySelectorAll("[data-follow-btn]").forEach((btn) =>
    btn.addEventListener("click", () => toggleFollow(btn.dataset.followBtn)));

  main.querySelectorAll("[data-tag]").forEach((el) =>
    el.addEventListener("click", () => { tagFilter = el.dataset.tag; currentTab = "home"; syncNav(); subscribePosts(); }));

  main.querySelectorAll("[data-reaction-btn]").forEach((btn) => {
    let pressTimer = null;
    btn.addEventListener("click", () => toggleReaction(btn.dataset.reactionBtn, preferredReaction));
    btn.addEventListener("pointerdown", () => {
      pressTimer = setTimeout(() => openPalette(btn.dataset.reactionBtn, btn), 450);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) =>
      btn.addEventListener(ev, () => clearTimeout(pressTimer)));
  });
  main.querySelectorAll("[data-palette-btn]").forEach((btn) =>
    btn.addEventListener("click", () => openPalette(btn.dataset.paletteBtn, btn)));

  main.querySelectorAll("[data-dbltap]").forEach((img) => {
    let last = 0;
    img.addEventListener("click", () => {
      const now = Date.now();
      if (now - last < 350) toggleReaction(img.dataset.dbltap, preferredReaction);
      last = now;
    });
  });

  main.querySelectorAll("[data-save-btn]").forEach((btn) =>
    btn.addEventListener("click", () => toggleSave(btn.dataset.saveBtn)));

  main.querySelectorAll("[data-comments-btn]").forEach((btn) =>
    btn.addEventListener("click", () => toggleComments(btn.dataset.commentsBtn)));

  main.querySelectorAll("[data-delete-post]").forEach((btn) =>
    btn.addEventListener("click", () => deletePost(btn.dataset.deletePost)));
}

async function toggleReaction(postId, type) {
  const mine = myReaction(postId);
  const ref = fsMod.doc(db, "posts", postId, "likes", currentUser.uid);
  try {
    if (mine === type) {
      await fsMod.deleteDoc(ref);
    } else {
      await fsMod.setDoc(ref, { type, createdAt: fsMod.serverTimestamp() });
      preferredReaction = type;
      localStorage.setItem("nekopost-reaction", type);
      posts.forEach((p) => updateReactionUI(p.id));
    }
  } catch (e) {
    toast("リアクションに失敗しました: " + e.message);
  }
}

function closePalette() {
  document.querySelectorAll(".palette").forEach((el) => el.remove());
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".palette") && !e.target.closest("[data-palette-btn]")) closePalette();
});

function openPalette(postId, anchorBtn) {
  closePalette();
  const likes = likesByPost.get(postId) || [];
  const counts = {};
  likes.forEach((l) => { counts[l.type] = (counts[l.type] || 0) + 1; });
  const mine = myReaction(postId);
  const palette = document.createElement("div");
  palette.className = "palette";
  palette.innerHTML = REACTIONS.map((r) => `
    <button data-pick="${r.type}" class="${mine === r.type ? "mine" : ""}" title="${r.label}">
      ${reactionSvg(r.type, mine === r.type)}
      ${counts[r.type] ? `<span class="cnt">${counts[r.type]}</span>` : ""}
    </button>`).join("");
  anchorBtn.parentElement.appendChild(palette);
  palette.style.bottom = "calc(100% + 6px)";
  palette.style.left = "0";
  palette.querySelectorAll("[data-pick]").forEach((b) =>
    b.addEventListener("click", () => { closePalette(); toggleReaction(postId, b.dataset.pick); }));
}

async function toggleSave(postId) {
  const ref = fsMod.doc(db, "users", currentUser.uid, "saves", postId);
  try {
    if (mySaves.has(postId)) await fsMod.deleteDoc(ref);
    else await fsMod.setDoc(ref, { createdAt: fsMod.serverTimestamp() });
  } catch (e) {
    toast("保存に失敗しました: " + e.message);
  }
}

const commentUnsubs = new Map();
function toggleComments(postId) {
  const box = document.querySelector(`[data-comments="${postId}"]`);
  if (!box) return;
  const opening = !box.classList.contains("open");
  box.classList.toggle("open", opening);
  if (!opening) {
    commentUnsubs.get(postId)?.();
    commentUnsubs.delete(postId);
    return;
  }
  box.innerHTML = `<div class="muted">コメントを読み込み中…</div>`;
  const q = fsMod.query(
    fsMod.collection(db, "posts", postId, "comments"),
    fsMod.orderBy("createdAt", "asc")
  );
  const unsub = fsMod.onSnapshot(q, (snap) => {
    const comments = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    box.innerHTML = `
      ${comments.map((c) => `
        <div class="comment">
          ${avatarHtml(c.authorName, c.authorPhoto)}
          <div class="comment-bubble">
            <div class="comment-name">${esc(c.authorName || "ねこ好き")} <span class="post-time">${timeAgo(c.createdAt)}</span></div>
            <div class="comment-text">${esc(c.text)}</div>
          </div>
          ${c.authorId === currentUser.uid ? `<button class="comment-del" data-del-comment="${c.id}">削除</button>` : ""}
        </div>`).join("") || `<div class="muted" style="margin-bottom:10px">まだコメントはありません。最初の「かわいい！」をどうぞ。</div>`}
      <form class="comment-form" data-comment-form="${postId}">
        <input type="text" maxlength="300" placeholder="コメントを書く…" autocomplete="off">
        <button class="btn small" type="submit">送信</button>
      </form>`;
    box.querySelector("[data-comment-form]").addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = e.target.querySelector("input");
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      try {
        await fsMod.addDoc(fsMod.collection(db, "posts", postId, "comments"), {
          authorId: currentUser.uid,
          authorName: myProfile?.displayName || "ねこ好き",
          authorPhoto: myProfile?.photoURL || "",
          text,
          createdAt: fsMod.serverTimestamp(),
        });
      } catch (err) {
        toast("コメントに失敗しました: " + err.message);
      }
    });
    box.querySelectorAll("[data-del-comment]").forEach((b) =>
      b.addEventListener("click", async () => {
        if (!confirm("このコメントを削除しますか？")) return;
        await fsMod.deleteDoc(fsMod.doc(db, "posts", postId, "comments", b.dataset.delComment));
      }));
  });
  commentUnsubs.set(postId, unsub);
}

async function deletePost(postId) {
  if (!confirm("この投稿を削除しますか？コメントやリアクションも消えます。")) return;
  try {
    // 画像はドキュメント内の imageData なので、ドキュメント削除で一緒に消える
    await fsMod.deleteDoc(fsMod.doc(db, "posts", postId));
    toast("投稿を削除しました");
  } catch (e) {
    toast("削除に失敗しました: " + e.message);
  }
}

// ---------- マイページ ----------
function renderMyPage() {
  const isGuest = currentUser.isAnonymous;
  main.innerHTML = `
    <div class="card">
      <div class="profile-head">
        ${avatarHtml(myProfile?.displayName, myProfile?.photoURL)}
        <div class="author-name" style="font-size:19px">${esc(myProfile?.displayName || "ねこ好き")}</div>
        <div class="muted">${isGuest ? "ゲストアカウント" : esc(currentUser.email || "Googleアカウント")}</div>
        ${countsHtml(currentUser.uid, true)}
      </div>
      <div style="padding:14px 18px 18px">
        <div class="field">
          <label>表示名</label>
          <div class="row">
            <input type="text" id="displayNameInput" maxlength="30" value="${esc(myProfile?.displayName || "")}" class="grow" style="padding:11px 14px;border-radius:14px;border:1px solid var(--border);background:var(--bg);outline:none">
            <button class="btn small" id="saveNameBtn">保存</button>
          </div>
        </div>
        ${isGuest ? `
        <div class="field">
          <p class="muted">Googleアカウントと連携すると、機種変更しても投稿や保存を引き継げます。</p>
          <button class="btn" id="linkGoogleBtn" style="width:100%">Googleアカウントと連携する</button>
        </div>` : ""}
        <div class="field">
          <button class="btn ghost" id="seedBtn" style="width:100%">サンプル投稿を投入（初回のみ）</button>
        </div>
        <button class="btn ghost" id="signOutBtn" style="width:100%">ログアウト</button>
      </div>
    </div>
    <h3 style="margin:18px 4px 10px">自分の投稿</h3>
    ${posts.length ? posts.map(postCardHtml).join("") : `<div class="center-box"><div class="big">🐈</div>まだ投稿がありません。</div>`}`;
  bindPostEvents();
  fillCounts(currentUser.uid);

  $("#saveNameBtn").addEventListener("click", async () => {
    const name = $("#displayNameInput").value.trim();
    if (!name) return;
    await fsMod.updateDoc(fsMod.doc(db, "users", currentUser.uid), {
      displayName: name, updatedAt: fsMod.serverTimestamp(),
    });
    myProfile.displayName = name;
    toast("表示名を保存しました");
    renderMyPage();
  });
  const linkBtn = $("#linkGoogleBtn");
  if (linkBtn) linkBtn.addEventListener("click", async () => {
    try {
      const result = await authMod.linkWithPopup(currentUser, new authMod.GoogleAuthProvider());
      currentUser = result.user;
      toast("Googleアカウントと連携しました。投稿や保存はそのまま引き継がれています");
      await ensureProfile(currentUser);
      renderMyPage();
    } catch (e) {
      if (e.code === "auth/credential-already-in-use") {
        toast("そのGoogleアカウントは既に別のアカウントで使われています");
      } else {
        toast("連携に失敗しました: " + e.message);
      }
    }
  });
  $("#seedBtn").addEventListener("click", seedSamples);
  $("#signOutBtn").addEventListener("click", () => authMod.signOut(auth));
}

// ---------- サンプル投稿（冪等） ----------
async function seedSamples() {
  const existing = await fsMod.getDocs(
    fsMod.query(fsMod.collection(db, "posts"), fsMod.where("sample", "==", true), fsMod.limit(1))
  );
  if (!existing.empty) {
    toast("サンプル投稿は既に投入されています");
    return;
  }
  const samples = [
    { caption: "ひなたぼっこ中。今日も平和です。", tags: ["ひなたぼっこ", "まったり"], hue: 32, emoji: "😺" },
    { caption: "ごはんの時間はまだですか。", tags: ["ごはん待ち"], hue: 18, emoji: "🐱" },
    { caption: "段ボールは最高のベッド。", tags: ["段ボール", "お昼寝"], hue: 42, emoji: "😸" },
    { caption: "窓の外の鳥を観察中。", tags: ["にゃるそっく"], hue: 200, emoji: "🙀" },
    { caption: "毛糸玉と格闘した結果がこちら。", tags: ["毛糸玉", "遊び"], hue: 280, emoji: "😻" },
    { caption: "おやすみなさい。また明日。", tags: ["おやすみ"], hue: 250, emoji: "😴" },
  ];
  toast("サンプル投稿を投入しています…");
  for (const s of samples) {
    const blob = await makeSampleImage(s.hue, s.emoji);
    const image = await compressImageForFirestore(blob);
    await fsMod.addDoc(fsMod.collection(db, "posts"), {
      authorId: currentUser.uid,
      authorName: "ネコポスト公式（サンプル）",
      authorPhoto: "",
      imageData: image.dataUrl,
      imageWidth: image.width,
      imageHeight: image.height,
      caption: s.caption,
      tags: s.tags,
      catScore: 0.99,
      sample: true,
      createdAt: fsMod.serverTimestamp(),
    });
  }
  toast("サンプル投稿を投入しました");
  currentTab = "home";
  syncNav();
  subscribePosts();
}

function makeSampleImage(hue, emoji) {
  return new Promise((resolve) => {
    const canvas = document.createElement("canvas");
    canvas.width = 900; canvas.height = 675;
    const ctx = canvas.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 900, 675);
    grad.addColorStop(0, `hsl(${hue}, 80%, 88%)`);
    grad.addColorStop(1, `hsl(${hue + 30}, 75%, 72%)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 900, 675);
    ctx.font = "340px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emoji, 450, 350);
    canvas.toBlob(resolve, "image/jpeg", 0.85);
  });
}

// ---------- 投稿シート ----------
const backdrop = $("#sheetBackdrop");
const sheet = $("#sheet");
backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeSheet(); });
function closeSheet() { backdrop.classList.remove("open"); sheet.innerHTML = ""; }
function openSheet(html) { sheet.innerHTML = html; backdrop.classList.add("open"); }

$("#fab").addEventListener("click", openPostSheet);
$("#accountBtn").addEventListener("click", () => { currentTab = "mypage"; syncNav(); subscribePosts(); });

function openPostSheet() {
  openSheet(`
    <h2>🐾 猫を投稿する</h2>
    <div class="field">
      <label>写真（猫が写っているものだけ投稿できます）</label>
      <div class="photo-drop" id="photoDrop">タップして写真を選ぶ<br><span class="muted">投稿前に自動で圧縮されます</span></div>
      <input type="file" id="photoInput" accept="image/*" hidden>
      <img class="photo-preview" id="photoPreview" style="display:none" alt="選択した写真">
      <div class="cat-status" id="catStatus"></div>
      <div class="cat-debug" id="catDebug"></div>
      <label class="self-declare" id="selfDeclare" style="display:none">
        <input type="checkbox" id="selfDeclareCheck">
        <span>これは猫です（自己申告で投稿する）<br>
        <span class="muted">判定をすり抜けた猫のための救済です。猫でない写真の投稿は削除される場合があります。投稿には「自己申告🐱」バッジが付きます。</span></span>
      </label>
    </div>
    <div class="field">
      <label>キャプション（300文字まで）</label>
      <textarea id="captionInput" maxlength="300" placeholder="うちの子の様子をどうぞ"></textarea>
    </div>
    <div class="field">
      <label>タグ（スペース区切り、5つまで）</label>
      <input type="text" id="tagsInput" placeholder="例: ひなたぼっこ まったり">
    </div>
    <div class="row">
      <button class="btn ghost grow" id="cancelPostBtn">キャンセル</button>
      <button class="btn grow" id="submitPostBtn" disabled>投稿する</button>
    </div>`);

  let compressed = null; // {blob, dataUrl, width, height}
  let catResult = null;
  let selfDeclared = false;
  const statusEl = $("#catStatus");
  const debugEl = $("#catDebug");
  const submitBtn = $("#submitPostBtn");
  const debugMode = new URLSearchParams(location.search).has("debug");
  const pct = (v) => Math.round((v || 0) * 100) + "%";
  function showDebug(result) {
    const d = result?.debug;
    if (!d || (!debugMode && result.isCat)) { debugEl.textContent = ""; return; }
    const f = d.first || {};
    const c = d.crop;
    let text = `判定スコア: COCO猫 ${pct(f.cocoCat)} / COCO犬 ${pct(f.cocoDog)} / MobileNet猫 ${pct(f.mobileCat)} / MobileNet犬 ${pct(f.mobileDog)}`;
    if (c) text += `｜クロップ後: COCO猫 ${pct(c.cocoCat)} / MobileNet猫 ${pct(c.mobileCat)}`;
    if (d.backend) text += `｜backend: ${d.backend}`;
    if (d.input) text += `｜入力: 元${d.input.natural}→canvas${d.input.canvas} 平均色${d.input.mean ? d.input.mean.join("/") : "?"} blob${d.input.blobBytes}B`;
    if (d.cropSize) text += `｜クロップ${d.cropSize}`;
    if (f.cocoTop?.length) text += `｜COCO上位: ${f.cocoTop.join(", ")}`;
    if (f.mobileTop?.length) text += `｜MobileNet上位: ${f.mobileTop.join(", ")}`;
    if (d.errors?.length) text += `｜エラー: ${d.errors.join(" / ")}`;
    debugEl.textContent = text;
  }
  $("#selfDeclareCheck").addEventListener("change", (e) => {
    selfDeclared = e.target.checked;
    submitBtn.disabled = !(compressed && catResult && (catResult.isCat || selfDeclared));
  });

  $("#cancelPostBtn").addEventListener("click", closeSheet);
  $("#photoDrop").addEventListener("click", () => $("#photoInput").click());
  $("#photoInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    submitBtn.disabled = true;
    catResult = null;
    selfDeclared = false;
    $("#selfDeclareCheck").checked = false;
    $("#selfDeclare").style.display = "none";
    debugEl.textContent = "";
    statusEl.className = "cat-status checking";
    statusEl.textContent = "写真を圧縮して、猫かどうか判定しています…";
    try {
      compressed = await compressImageForFirestore(file);
      const preview = $("#photoPreview");
      preview.src = compressed.dataUrl;
      preview.style.display = "block";
      $("#photoDrop").style.display = "none";
      catResult = await checkCatImage(compressed.blob, functionsInstance);
      showDebug(catResult);
      if (catResult.isCat) {
        statusEl.className = "cat-status ok";
        statusEl.textContent = catResult.score > 0
          ? `🐱 猫判定OK ${Math.round(catResult.score * 100)}%${catResult.label ? `（${catResult.label}）` : ""}`
          : `🐱 ${catResult.reason}`;
        submitBtn.disabled = false;
      } else {
        statusEl.className = "cat-status ng";
        statusEl.textContent = `🙀 ${catResult.reason}`;
        $("#selfDeclare").style.display = "flex";
      }
    } catch (err) {
      statusEl.className = "cat-status ng";
      statusEl.textContent = "判定に失敗しました: " + err.message;
    }
  });

  submitBtn.addEventListener("click", async () => {
    if (!compressed || !catResult || (!catResult.isCat && !selfDeclared)) return;
    submitBtn.disabled = true;
    submitBtn.textContent = "投稿中…";
    try {
      const tags = $("#tagsInput").value
        .split(/[\s,、#]+/).map((t) => t.trim()).filter(Boolean).slice(0, 5);
      await fsMod.addDoc(fsMod.collection(db, "posts"), {
        authorId: currentUser.uid,
        authorName: myProfile?.displayName || "ねこ好き",
        authorPhoto: myProfile?.photoURL || "",
        imageData: compressed.dataUrl,
        imageWidth: compressed.width,
        imageHeight: compressed.height,
        caption: $("#captionInput").value.trim().slice(0, 300),
        tags,
        catScore: Math.round(catResult.score * 100) / 100,
        sample: false,
        createdAt: fsMod.serverTimestamp(),
      });
      closeSheet();
      toast("投稿しました🐾");
      currentTab = "home";
      tagFilter = null;
      syncNav();
      subscribePosts();
    } catch (err) {
      toast("投稿に失敗しました: " + err.message);
      submitBtn.disabled = false;
      submitBtn.textContent = "投稿する";
    }
  });
}

// ---------- ナビゲーション ----------
function syncNav() {
  document.querySelectorAll("#bottomNav button").forEach((b) =>
    b.classList.toggle("active", b.dataset.tab === currentTab));
}
document.querySelectorAll("#bottomNav button").forEach((b) =>
  b.addEventListener("click", () => {
    currentTab = b.dataset.tab;
    if (currentTab !== "home") tagFilter = null;
    syncNav();
    subscribePosts();
  }));

// ---------- Service Worker ----------
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
