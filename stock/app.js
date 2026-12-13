// =============================================================
//  Stock Bar — control de stock de bebidas por sector
//  App web (PWA) + Firebase (Authentication + Firestore)
// =============================================================
import { firebaseConfig, NOMBRE_BAR } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, sendPasswordResetEmail, updateProfile, connectAuthEmulator,
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
  connectFirestoreEmulator, collection, doc, onSnapshot, query, orderBy, limit,
  setDoc, addDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, increment,
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

// ---------- Utilidades ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const round2 = (n) => Math.round(n * 100) / 100;
const fmt = (n) => round2(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 });
const parseQty = (str) => {
  const s = String(str ?? "").trim().replace(",", ".");
  if (s === "") return null;
  const v = Number(s);
  if (!Number.isFinite(v) || v < 0 || v >= 100000) return NaN;
  return round2(v);
};
const toDate = (ts) => (ts?.toDate ? ts.toDate() : ts instanceof Date ? ts : null);
const fmtDate = (ts) => {
  const d = toDate(ts);
  return d ? d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "…";
};
const fmtTime = (ts) => {
  const d = toDate(ts);
  return d ? d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }) : "pendiente de sincronizar";
};
const entryKey = (sid, pid) => `${sid}__${pid}`;
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

let toastTimer;
function toast(msg, isErr = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast show" + (isErr ? " err" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = "toast"), 2600);
}
function errMsg(e) {
  const code = e?.code || "";
  const map = {
    "auth/invalid-credential": "Email o contraseña incorrectos.",
    "auth/invalid-email": "El email no es válido.",
    "auth/email-already-in-use": "Ya existe un usuario con ese email.",
    "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
    "auth/too-many-requests": "Demasiados intentos. Probá en unos minutos.",
    "auth/network-request-failed": "Sin conexión a internet.",
    "permission-denied": "No tenés permiso para hacer esto (o el conteo está cerrado).",
  };
  return map[code] || e?.message || String(e);
}

const CATEGORIAS = ["Vodka", "Gin", "Ron", "Whisky", "Tequila", "Fernet", "Aperitivos", "Licores",
  "Vinos", "Espumantes", "Cervezas", "Gaseosas / Mixers", "Aguas", "Energizantes", "Otros"];
const SECTORES_INICIALES = ["Barra principal", "Barra VIP", "Depósito", "Cámara / heladeras"];

// ---------- Firebase ----------
const configured = !String(firebaseConfig.apiKey).includes("PEGAR");
const useEmu = ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("emu");
let auth, db;
if (configured || useEmu) {
  const fbApp = initializeApp(useEmu ? { apiKey: "demo", projectId: "demo-stock", authDomain: "localhost" } : firebaseConfig);
  auth = getAuth(fbApp);
  db = initializeFirestore(fbApp, {
    localCache: useEmu ? memoryLocalCache() : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  if (useEmu) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
  }
}

// ---------- Estado ----------
const state = {
  authUser: null,
  profile: undefined, // undefined = cargando, null = no existe
  sectors: [],
  products: new Map(),
  counts: new Map(),
  entries: new Map(), // del conteo abierto en pantalla
  entriesCid: null,
  entriesReady: false,
  users: [],
  log: [],
  totalFilter: "",
  totalHideZero: false,
  authMode: "login",
  sheetCfg: undefined, // config/sheet: { token, url }
  sheetSending: false,
  movements: [],
  movReady: false,
  movDraft: null, // { from, to, qty: {pid: n}, note, q }
};
const isStaff = () => ["personal", "encargado"].includes(state.profile?.role);
const isAdmin = () => state.profile?.role === "encargado";
const myName = () => state.profile?.name || state.authUser?.email || "?";

let baseUnsubs = [];
let entriesUnsub = null;
let routeUnsubs = [];
const clearUnsubs = (arr) => { arr.forEach((u) => u()); arr.length = 0; };

function listenBase() {
  clearUnsubs(baseUnsubs);
  if (isAdmin()) {
    baseUnsubs.push(onSnapshot(doc(db, "config", "sheet"), (snap) => {
      state.sheetCfg = snap.exists() ? snap.data() : null;
      render();
    }, onListenErr));
  }
  baseUnsubs.push(onSnapshot(query(collection(db, "sectors"), orderBy("order")), (snap) => {
    state.sectors = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    render();
  }, onListenErr));
  baseUnsubs.push(onSnapshot(collection(db, "products"), (snap) => {
    state.products = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    render();
  }, onListenErr));
  baseUnsubs.push(onSnapshot(query(collection(db, "counts"), orderBy("createdAt", "desc"), limit(60)), (snap) => {
    state.counts = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    render();
  }, onListenErr));
}
function onListenErr(e) { console.error(e); toast(errMsg(e), true); }

function listenEntries(cid) {
  if (state.entriesCid === cid) return;
  entriesUnsub?.();
  state.entriesCid = cid;
  state.entries = new Map();
  state.entriesReady = false;
  entriesUnsub = onSnapshot(collection(db, "counts", cid, "entries"), (snap) => {
    state.entries = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    state.entriesReady = true;
    if (currentRoute().name === "sector") patchSector(); else render();
  }, onListenErr);
}

// ---------- Auth ----------
let profileUnsub = null;
if (auth) {
  onAuthStateChanged(auth, (user) => {
    state.authUser = user;
    profileUnsub?.(); profileUnsub = null;
    clearUnsubs(baseUnsubs); clearUnsubs(routeUnsubs);
    entriesUnsub?.(); entriesUnsub = null; state.entriesCid = null;
    if (!user) { state.profile = undefined; render(); return; }
    state.profile = undefined;
    render();
    let wasStaff = false;
    profileUnsub = onSnapshot(doc(db, "users", user.uid), async (snap) => {
      if (!snap.exists()) {
        state.profile = null;
        render();
        try {
          await setDoc(doc(db, "users", user.uid), {
            name: user.displayName || user.email.split("@")[0], email: user.email,
            role: "pendiente", createdAt: serverTimestamp(),
          });
        } catch (e) { console.error(e); }
        return;
      }
      state.profile = { id: snap.id, ...snap.data() };
      const staffNow = isStaff();
      if (staffNow && !wasStaff) listenBase();
      if (!staffNow && wasStaff) clearUnsubs(baseUnsubs);
      wasStaff = staffNow;
      route();
    }, onListenErr);
  });
}

// ---------- Rutas ----------
function currentRoute() {
  const h = location.hash.replace(/^#\/?/, "");
  const p = h.split("/").filter(Boolean).map(decodeURIComponent);
  if (p[0] === "c" && p[1]) {
    if (p[2] === "s" && p[3]) return { name: "sector", cid: p[1], sid: p[3] };
    if (p[2] === "total") return { name: "total", cid: p[1] };
    if (p[2] === "log") return { name: "log", cid: p[1] };
    return { name: "count", cid: p[1] };
  }
  if (p[0] === "admin") {
    if (p[1] === "producto" && p[2]) return { name: "product", pid: p[2] };
    if (p[1] === "sector" && p[2]) return { name: "sectoredit", sid: p[2], back: p[3] || "" };
    return { name: "admin", tab: p[1] || "sectores" };
  }
  if (p[0] === "mov") return p[1] === "nuevo" ? { name: "movnew" } : { name: "movlist" };
  return { name: "home" };
}

function route() {
  clearUnsubs(routeUnsubs);
  const r = currentRoute();
  if (r.name !== "sectoredit") state.sectorEdit = null;
  if (r.name !== "movnew") state.movDraft = null;
  if (isStaff()) {
    if (r.cid) listenEntries(r.cid);
    if (r.name === "log") {
      state.log = [];
      routeUnsubs.push(onSnapshot(query(collection(db, "counts", r.cid, "log"), orderBy("at", "desc"), limit(500)), (snap) => {
        state.log = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        render();
      }, onListenErr));
    }
    if (r.name === "movlist") {
      state.movReady = false;
      routeUnsubs.push(onSnapshot(query(collection(db, "movements"), orderBy("at", "desc"), limit(300)), (snap) => {
        state.movements = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        state.movReady = true;
        render();
      }, onListenErr));
    }
    if (isAdmin() && (r.name === "admin" || r.name === "home")) {
      routeUnsubs.push(onSnapshot(collection(db, "users"), (snap) => {
        state.users = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (a.role === "pendiente" ? -1 : 0) - (b.role === "pendiente" ? -1 : 0) || norm(a.name).localeCompare(norm(b.name)));
        render();
      }, onListenErr));
    }
  }
  render();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

// ---------- Render ----------
const app = $("#app");
function render() {
  document.title = NOMBRE_BAR;
  $("#brand").textContent = NOMBRE_BAR;
  renderNav();
  if (!configured && !useEmu) return (app.innerHTML = viewNotConfigured());
  if (!state.authUser) return (app.innerHTML = viewAuth());
  if (state.profile === undefined) return (app.innerHTML = `<p class="muted center">Cargando perfil…</p>`);
  if (!isStaff()) return (app.innerHTML = viewPending());
  const r = currentRoute();
  const views = { movlist: viewMovList, movnew: viewMovNew, home: viewHome, count: viewCount, sector: viewSector, total: viewTotal, log: viewLog, admin: viewAdmin, product: viewProduct, sectoredit: viewSectorEdit };
  // Conservar texto de búsqueda en la vista de sector
  const search = $("#search")?.value;
  app.innerHTML = views[r.name](r);
  if (r.name === "sectoredit" && state.sectorEdit) { secRefresh(); secFilter(); }
  if (r.name === "movnew") movRefresh();
  if (r.name === "sector") {
    if (search) { $("#search").value = search; filterSector(); }
    patchSector();
  }
}

function renderNav() {
  const nav = $("#nav");
  if (!state.authUser || !isStaff()) {
    nav.innerHTML = state.authUser ? `<button class="btn sm ghost" data-act="logout">Salir</button>` : "";
    return;
  }
  const pend = state.users.filter((u) => u.role === "pendiente").length;
  nav.innerHTML = `
    <a class="btn sm ghost" href="#/">Conteos</a>
    <a class="btn sm ghost" href="#/mov">Movimientos</a>
    ${isAdmin() ? `<a class="btn sm ghost" href="#/admin/sectores">Admin${pend ? ` <span class="badge pend">${pend}</span>` : ""}</a>` : ""}
    <button class="btn sm ghost" data-act="logout" title="${esc(state.authUser.email)}">Salir</button>`;
}

// ---------- Vistas ----------
function viewNotConfigured() {
  return `<div class="card"><h2>Falta configurar Firebase</h2>
    <p class="muted">Editá el archivo <b>stock/firebase-config.js</b> con los datos de tu proyecto de Firebase.
    Los pasos están en <b>stock/README.md</b>.</p></div>`;
}

function viewAuth() {
  const reg = state.authMode === "register";
  return `<div class="card" style="max-width:420px;margin:30px auto">
    <h1>${reg ? "Crear usuario" : "Ingresar"}</h1>
    <form data-form="${reg ? "register" : "login"}">
      ${reg ? `<label>Nombre y apellido</label><input name="name" required autocomplete="name">` : ""}
      <label>Email</label><input name="email" type="email" required autocomplete="email">
      <label>Contraseña</label><input name="pass" type="password" required minlength="6" autocomplete="${reg ? "new-password" : "current-password"}">
      <button class="btn primary block" style="margin-top:16px">${reg ? "Crear usuario" : "Ingresar"}</button>
    </form>
    <div class="row" style="margin-top:14px">
      <button class="btn sm ghost" data-act="authmode">${reg ? "Ya tengo usuario" : "Crear usuario nuevo"}</button>
      <span class="spacer"></span>
      ${reg ? "" : `<button class="btn sm ghost" data-act="reset">Olvidé mi contraseña</button>`}
    </div>
    ${reg ? `<p class="muted small">Tu usuario queda pendiente hasta que el encargado lo apruebe.</p>` : ""}
  </div>`;
}

function viewPending() {
  return `<div class="card center" style="max-width:420px;margin:30px auto">
    <h2>Usuario pendiente de aprobación</h2>
    <p class="muted">Hola <b>${esc(myName())}</b>. El encargado tiene que habilitar tu usuario
    para que puedas cargar conteos. Esta pantalla se actualiza sola.</p>
  </div>`;
}

function viewHome() {
  const counts = [...state.counts.values()];
  const open = counts.filter((c) => c.status === "abierto");
  const closed = counts.filter((c) => c.status !== "abierto");
  const pend = state.users.filter((u) => u.role === "pendiente").length;
  const card = (c) => `<a class="card link" href="#/c/${c.id}">
      <div class="row"><b>${esc(c.name)}</b><span class="spacer"></span>
      <span class="badge ${c.status === "abierto" ? "open" : "closed"}">${c.status === "abierto" ? "Abierto" : "Cerrado"}</span></div>
      <div class="muted small">Creado ${fmtDate(c.createdAt)} por ${esc(c.createdBy)}${c.closedAt ? ` · cerrado ${fmtDate(c.closedAt)}` : ""}</div>
    </a>`;
  return `
    ${isAdmin() && pend ? `<a class="card link" href="#/admin/usuarios"><span class="badge pend">${pend}</span> usuario(s) esperando aprobación →</a>` : ""}
    ${isAdmin() && !state.sectors.length ? `<div class="card"><b>Primer paso:</b> cargá los sectores y productos en <a href="#/admin/sectores">Admin</a>.</div>` : ""}
    <div class="row"><h1>Conteos</h1><span class="spacer"></span>
      ${isAdmin() ? `<button class="btn primary" data-act="newcount">＋ Nuevo conteo</button>` : ""}</div>
    ${open.length ? open.map(card).join("") : `<p class="muted">No hay conteos abiertos.${isAdmin() ? "" : " Pedile al encargado que abra uno."}</p>`}
    ${closed.length ? `<h3 style="margin-top:22px">Anteriores</h3>${closed.map(card).join("")}` : ""}`;
}

function productsForSector(sid) {
  const assigned = [...state.products.values()].filter((p) => p.active !== false && (p.sectorIds || []).includes(sid));
  const ids = new Set(assigned.map((p) => p.id));
  // Productos con cantidad cargada en este sector aunque ya no estén asignados
  for (const e of state.entries.values()) {
    if (e.sectorId === sid && !ids.has(e.productId) && state.products.has(e.productId)) {
      assigned.push(state.products.get(e.productId)); ids.add(e.productId);
    }
  }
  return assigned;
}
function sortProducts(list) {
  return list.sort((a, b) => norm(a.category).localeCompare(norm(b.category)) || norm(a.name).localeCompare(norm(b.name)));
}
function groupByCat(list) {
  const g = new Map();
  for (const p of sortProducts(list)) {
    const c = p.category || "Sin categoría";
    if (!g.has(c)) g.set(c, []);
    g.get(c).push(p);
  }
  return g;
}

function countHeader(c, sub) {
  return `<div class="row" style="margin-bottom:4px">
      <a href="#/c/${c.id}" class="muted small">← ${esc(c.name)}</a></div>
    <div class="row"><h1 style="margin:0">${esc(sub)}</h1><span class="spacer"></span>
      <span class="badge ${c.status === "abierto" ? "open" : "closed"}">${c.status === "abierto" ? "Abierto" : "Cerrado"}</span></div>`;
}

function viewCount({ cid }) {
  const c = state.counts.get(cid);
  if (!c) return `<p class="muted center">Cargando conteo…</p>`;
  let totalItems = 0, totalDone = 0;
  const sectorCards = state.sectors.map((s) => {
    const prods = productsForSector(s.id);
    const done = prods.filter((p) => state.entries.has(entryKey(s.id, p.id))).length;
    totalItems += prods.length; totalDone += done;
    const pct = prods.length ? Math.round((done / prods.length) * 100) : 0;
    const who = [...new Set([...state.entries.values()].filter((e) => e.sectorId === s.id).map((e) => e.by))];
    return `<a class="card link" href="#/c/${cid}/s/${s.id}">
      <div class="row"><b>${esc(s.name)}</b><span class="spacer"></span><span class="muted small">${done}/${prods.length}</span></div>
      <div class="progress"><div style="width:${pct}%"></div></div>
      ${who.length ? `<div class="muted small" style="margin-top:6px">Cargado por: ${who.map(esc).join(", ")}</div>` : ""}
    </a>`;
  }).join("");
  return `
    <div class="row"><h1 style="margin:0">${esc(c.name)}</h1><span class="spacer"></span>
      <span class="badge ${c.status === "abierto" ? "open" : "closed"}">${c.status === "abierto" ? "Abierto" : "Cerrado"}</span></div>
    <p class="muted small">Creado ${fmtDate(c.createdAt)} por ${esc(c.createdBy)}${c.closedAt ? ` · Cerrado ${fmtDate(c.closedAt)} por ${esc(c.closedBy)}` : ""}
      · ${totalDone}/${totalItems} ítems cargados</p>
    <div class="row" style="margin-bottom:14px">
      <a class="btn primary" href="#/c/${cid}/total">Σ Stock total</a>
      <a class="btn" href="#/c/${cid}/log">Registro de cambios</a>
      ${isAdmin() ? (c.status === "abierto"
        ? `<button class="btn danger" data-act="closecount" data-cid="${cid}">Cerrar conteo</button>`
        : `<button class="btn" data-act="reopencount" data-cid="${cid}">Reabrir</button>`) : ""}
    </div>
    ${isAdmin() && c.status !== "abierto" && state.sheetCfg?.url ? `<div class="card row">
      <div class="grow small">${c.sheetSentAt ? `✓ Enviado a la planilla ${fmtDate(c.sheetSentAt)} por ${esc(c.sheetSentBy)}` : `<span style="color:var(--warn)">Todavía no se envió a la planilla</span>`}</div>
      <button class="btn sm" data-act="sheetsend" data-cid="${cid}" ${state.sheetSending ? "disabled" : ""}>${state.sheetSending ? "Enviando…" : c.sheetSentAt ? "Reenviar" : "Enviar a la planilla"}</button>
    </div>` : ""}
    <h3>Sectores</h3>
    ${sectorCards || `<p class="muted">No hay sectores cargados.</p>`}`;
}

function viewSector({ cid, sid }) {
  const c = state.counts.get(cid);
  const s = state.sectors.find((x) => x.id === sid);
  if (!c || !s) return `<p class="muted center">Cargando…</p>`;
  const editable = c.status === "abierto";
  const prods = productsForSector(sid);
  const groups = groupByCat(prods);
  let rows = "";
  for (const [cat, list] of groups) {
    rows += `<div class="cat">${esc(cat)}</div>`;
    for (const p of list) {
      const key = entryKey(sid, p.id);
      rows += `<div class="item" data-key="${key}" data-pid="${p.id}" data-pres="${p.presentation ? 1 : ""}" data-search="${esc(norm(p.name + " " + cat))}">
        <div class="name"><b>${esc(p.name)}</b><small>${esc(p.presentation || "")}<span class="meta"></span></small></div>
        <div class="qty">
          ${editable ? `<button class="btn" data-act="dec" aria-label="Restar 1">−</button>` : ""}
          <input inputmode="decimal" enterkeyhint="next" placeholder="–" data-qty ${editable ? "" : "disabled"} aria-label="Cantidad ${esc(p.name)}">
          ${editable ? `<button class="btn" data-act="inc" aria-label="Sumar 1">+</button>` : ""}
        </div>
      </div>`;
    }
  }
  return `${countHeader(c, s.name)}
    <p class="muted small">${editable ? "Cargá la cantidad: enteros y decimales (1,5 = botella y media · 0,8 = 80% de una botella). Se guarda al salir del casillero." : "Conteo cerrado: solo lectura."}</p>
    <input id="search" type="search" placeholder="Buscar producto…" data-input="search" style="margin-bottom:6px">
    <div id="rows">${rows || `<p class="muted">No hay productos asignados a este sector.</p>`}</div>
    ${isAdmin() ? `<div class="row" style="margin-top:16px">
      <a class="btn" href="#/admin/sector/${sid}/${cid}">Elegir productos de este sector</a>
      <a class="btn ghost" href="#/admin/productos">Crear producto nuevo</a></div>` : ""}
    <a class="btn primary fab" href="#/c/${cid}">✓ Listo</a>`;
}

function patchSector() {
  const r = currentRoute();
  if (r.name !== "sector") return;
  for (const row of $$(".item[data-key]")) {
    const e = state.entries.get(row.dataset.key);
    const input = $("input[data-qty]", row);
    if (document.activeElement !== input) input.value = e ? String(round2(e.qty)).replace(".", ",") : "";
    row.classList.toggle("done", !!e);
    $(".meta", row).textContent = e ? `${row.dataset.pres ? " · " : ""}${e.by} ${fmtTime(e.at)}` : "";
  }
}
function filterSector() {
  const q = norm($("#search")?.value);
  for (const row of $$(".item[data-key]")) row.style.display = !q || row.dataset.search.includes(q) ? "" : "none";
  for (const cat of $$(".cat")) {
    let n = cat.nextElementSibling, any = false;
    while (n && n.classList.contains("item")) { if (n.style.display !== "none") any = true; n = n.nextElementSibling; }
    cat.style.display = any ? "" : "none";
  }
}

function computeTotals() {
  // productId -> { sectorId -> qty }
  const m = new Map();
  for (const e of state.entries.values()) {
    if (!m.has(e.productId)) m.set(e.productId, {});
    const row = m.get(e.productId);
    row[e.sectorId] = round2((row[e.sectorId] || 0) + (e.qty || 0));
  }
  const prods = [...state.products.values()].filter((p) => m.has(p.id) || (p.active !== false && (p.sectorIds || []).length));
  return { m, prods: sortProducts(prods) };
}

function viewTotal({ cid }) {
  const c = state.counts.get(cid);
  if (!c) return `<p class="muted center">Cargando…</p>`;
  const { m, prods } = computeTotals();
  const cats = [...new Set(prods.map((p) => p.category || "Sin categoría"))];
  const f = state.totalFilter;
  let body = "", lastCat = null;
  for (const p of prods) {
    const cat = p.category || "Sin categoría";
    if (f && cat !== f) continue;
    const row = m.get(p.id) || {};
    const total = round2(Object.values(row).reduce((a, b) => a + b, 0));
    if (state.totalHideZero && !total) continue;
    if (cat !== lastCat) { body += `<tr class="catrow"><td colspan="${state.sectors.length + 2}">${esc(cat)}</td></tr>`; lastCat = cat; }
    body += `<tr><td>${esc(p.name)}${p.presentation ? ` <span class="muted small">${esc(p.presentation)}</span>` : ""}</td>
      <td class="total">${fmt(total)}</td>
      ${state.sectors.map((s) => {
        const v = row[s.id];
        return `<td class="${v ? "" : "zero"}">${v === undefined ? "–" : fmt(v)}</td>`;
      }).join("")}</tr>`;
  }
  return `${countHeader(c, "Stock total")}
    <p class="muted small">Suma de todos los sectores. Se actualiza en vivo mientras se cuenta.</p>
    <div class="row" style="margin-bottom:10px">
      <select data-change="totalfilter" style="flex:1;min-width:160px">
        <option value="">Todas las categorías</option>
        ${cats.map((x) => `<option ${x === f ? "selected" : ""}>${esc(x)}</option>`).join("")}
      </select>
      <label class="row" style="margin:0;color:var(--text)"><input type="checkbox" data-change="hidezero" style="width:auto" ${state.totalHideZero ? "checked" : ""}> Ocultar en cero</label>
      <button class="btn" data-act="csvtotal" data-cid="${cid}">⬇ Exportar CSV</button>
    </div>
    <div class="tablewrap"><table>
      <thead><tr><th>Producto</th><th class="total">Total</th>${state.sectors.map((s) => `<th>${esc(s.name)}</th>`).join("")}</tr></thead>
      <tbody>${body || `<tr><td colspan="${state.sectors.length + 2}" class="muted">Sin datos.</td></tr>`}</tbody>
    </table></div>
    <p class="muted small">Deslizá la tabla hacia el costado para ver el detalle por sector.</p>`;
}

function viewLog({ cid }) {
  const c = state.counts.get(cid);
  if (!c) return `<p class="muted center">Cargando…</p>`;
  const sName = (id) => state.sectors.find((s) => s.id === id)?.name || "(sector borrado)";
  const pName = (id) => state.products.get(id)?.name || "(producto borrado)";
  const rows = state.log.map((l) => {
    const what = l.action === "inc" ? `${l.value > 0 ? "+" : ""}${fmt(l.value)}` : l.action === "delete" ? "borrado" : `= ${fmt(l.value)}`;
    return `<div class="list-row"><div class="grow"><b>${esc(pName(l.productId))}</b> · ${esc(sName(l.sectorId))}<br>
      <span class="muted">${fmtDate(l.at)} · ${esc(l.by)}</span></div>
      <div style="text-align:right">${what}${l.prev !== null && l.prev !== undefined ? `<br><span class="muted small">antes: ${fmt(l.prev)}</span>` : ""}</div></div>`;
  }).join("");
  return `${countHeader(c, "Registro de cambios")}
    <p class="muted small">Cada carga queda registrada con usuario, fecha y hora. Este registro no se puede modificar ni borrar.</p>
    <div class="row" style="margin-bottom:10px"><button class="btn" data-act="csvlog" data-cid="${cid}">⬇ Exportar CSV</button></div>
    <div class="card log">${rows || `<p class="muted">Sin cambios registrados.</p>`}</div>`;
}

function adminTabs(tab) {
  const pend = state.users.filter((u) => u.role === "pendiente").length;
  const t = (id, label) => `<a href="#/admin/${id}" class="${tab === id ? "active" : ""}">${label}</a>`;
  return `<div class="tabs">${t("sectores", "Sectores")}${t("productos", "Productos")}${t("usuarios", `Usuarios${pend ? ` (${pend})` : ""}`)}${t("planilla", "Planilla")}</div>`;
}

function viewAdmin({ tab }) {
  if (!isAdmin()) return `<p class="muted">Solo el encargado puede ver esta sección.</p>`;
  if (tab === "productos") return adminTabs(tab) + viewAdminProducts();
  if (tab === "usuarios") return adminTabs(tab) + viewAdminUsers();
  if (tab === "planilla") return adminTabs(tab) + viewAdminSheet();
  return adminTabs("sectores") + viewAdminSectors();
}

function viewAdminSectors() {
  const list = state.sectors.map((s, i) => {
    const n = [...state.products.values()].filter((p) => (p.sectorIds || []).includes(s.id)).length;
    return `<div class="list-row"><a class="grow" href="#/admin/sector/${s.id}" style="color:var(--text)"><b>${esc(s.name)}</b><br><span class="small" style="color:var(--accent)">${n} producto(s) · elegir ›</span></a>
      <button class="btn sm" data-act="sectorup" data-i="${i}" ${i === 0 ? "disabled" : ""} aria-label="Subir">↑</button>
      <button class="btn sm" data-act="sectordown" data-i="${i}" ${i === state.sectors.length - 1 ? "disabled" : ""} aria-label="Bajar">↓</button>
      <button class="btn sm" data-act="sectorrename" data-id="${s.id}">Renombrar</button>
      <button class="btn sm danger" data-act="sectordel" data-id="${s.id}" aria-label="Borrar">✕</button></div>`;
  }).join("");
  return `<div class="card">
      <h2>Puntos de almacenamiento</h2>
      <p class="muted small">Tocá un sector para elegir qué productos se guardan ahí.</p>
      ${list || `<p class="muted">Todavía no hay sectores.</p>
        <button class="btn primary" data-act="seedsectors">Crear: ${SECTORES_INICIALES.join(", ")}</button>`}
    </div>
    <div class="card"><form data-form="addsector" class="row">
      <input name="name" placeholder="Nombre del sector nuevo" required style="flex:1">
      <button class="btn primary">Agregar</button></form></div>`;
}

// Elegir qué productos se guardan en un sector (casillas)
function sectorEditState(sid) {
  const se = state.sectorEdit;
  if (se && se.sid === sid && se.ready) return se;
  const ready = state.products.size > 0;
  state.sectorEdit = {
    sid, ready, q: "",
    sel: new Set([...state.products.values()].filter((p) => (p.sectorIds || []).includes(sid)).map((p) => p.id)),
  };
  return state.sectorEdit;
}
function sectorEditChanges() {
  const se = state.sectorEdit;
  if (!se) return [];
  return [...state.products.values()].filter((p) => se.sel.has(p.id) !== (p.sectorIds || []).includes(se.sid));
}
function viewSectorEdit({ sid, back }) {
  if (!isAdmin()) return `<p class="muted">Solo el encargado puede ver esta sección.</p>`;
  const s = state.sectors.find((x) => x.id === sid);
  if (!s) return `<p class="muted center">Cargando…</p>`;
  const se = sectorEditState(sid);
  const backHref = back ? `#/c/${back}/s/${sid}` : "#/admin/sectores";
  let list = "";
  for (const [cat, ps] of groupByCat([...state.products.values()])) {
    const all = ps.every((p) => se.sel.has(p.id));
    list += `<div class="cat row secgroup" style="margin-top:16px"><label class="row" style="margin:0;color:var(--muted)">
      <input type="checkbox" data-change="seccat" data-cat="${esc(cat)}" style="width:auto" ${all ? "checked" : ""}> ${esc(cat)}</label></div>`;
    list += ps.map((p) => `<label class="item secitem" data-cat="${esc(cat)}" data-search="${esc(norm(p.name + " " + cat))}" style="margin:0 0 6px;cursor:pointer">
      <input type="checkbox" data-change="secprod" value="${p.id}" style="width:22px;height:22px" ${se.sel.has(p.id) ? "checked" : ""}>
      <span class="name"><b>${esc(p.name)} ${p.active === false ? `<span class="badge">inactivo</span>` : ""}</b><small>${esc(p.presentation || "")}</small></span></label>`).join("");
  }
  return `<a href="${backHref}" class="muted small">← Volver</a>
    <h1 style="margin-top:8px">¿Qué se guarda en ${esc(s.name)}?</h1>
    <p class="muted small">Tildá los productos que se guardan en este sector. Los que destildes dejan de aparecer para contar acá,
      pero siguen en los demás sectores. Tocá el nombre de una categoría para tildar o destildar toda la categoría.</p>
    <div class="row" style="margin-bottom:8px">
      <button class="btn sm" data-act="secall">Tildar todos</button>
      <button class="btn sm" data-act="secnone">Destildar todos</button>
    </div>
    <input type="search" placeholder="Buscar…" data-input="searchsec" value="${esc(se.q)}" style="margin-bottom:6px">
    <div id="seclist">${list || `<p class="muted">Todavía no hay productos.</p>`}</div>
    <button class="btn primary fab" data-act="secsave" data-back="${esc(backHref)}" id="secsave">Guardar</button>`;
}
function secRefresh() {
  const n = sectorEditChanges().length;
  const b = $("#secsave");
  if (b) b.textContent = n ? `Guardar (${n} cambio${n > 1 ? "s" : ""})` : "Guardar";
  const se = state.sectorEdit;
  for (const i of $$("input[data-change=secprod]")) i.checked = se.sel.has(i.value);
  for (const g of $$("input[data-change=seccat]")) {
    const items = $$(`.secitem[data-cat="${CSS.escape(g.dataset.cat)}"] input`);
    g.checked = items.length > 0 && items.every((i) => i.checked);
  }
}
function secFilter() {
  const q = norm(state.sectorEdit?.q);
  for (const row of $$(".secitem")) row.style.display = !q || row.dataset.search.includes(q) ? "" : "none";
  for (const g of $$(".secgroup")) {
    const cat = $("input", g).dataset.cat;
    g.style.display = $$(`.secitem[data-cat="${CSS.escape(cat)}"]`).some((r) => r.style.display !== "none") ? "" : "none";
  }
}

function sectorChecks(selected = [], name = "sector") {
  return `<div class="checks">${state.sectors.map((s) =>
    `<label><input type="checkbox" name="${name}" value="${s.id}" ${selected.includes(s.id) ? "checked" : ""}> ${esc(s.name)}</label>`).join("")}</div>`;
}

function viewAdminProducts() {
  const groups = groupByCat([...state.products.values()]);
  let list = "";
  for (const [cat, ps] of groups) {
    list += `<div class="cat">${esc(cat)}</div>`;
    list += ps.map((p) => {
      const secs = (p.sectorIds || []).map((id) => state.sectors.find((s) => s.id === id)?.name).filter(Boolean);
      return `<a class="item" href="#/admin/producto/${p.id}" style="color:var(--text)" data-search="${esc(norm(p.name + " " + cat))}">
        <div class="name"><b>${esc(p.name)} ${p.active === false ? `<span class="badge">inactivo</span>` : ""}</b>
        <small>${esc(p.presentation || "")}${p.presentation ? " · " : ""}${secs.length ? esc(secs.join(", ")) : "sin sector asignado"}</small></div><span class="muted">›</span></a>`;
    }).join("");
  }
  return `<div class="card">
      <h2>Agregar productos</h2>
      <form data-form="addproducts">
        <label>Uno por renglón: <b>Nombre ; Categoría ; Presentación</b> (la presentación es opcional)</label>
        <textarea name="lines" rows="5" required placeholder="Absolut ; Vodka ; 750 ml&#10;Fernet Branca ; Fernet ; 1 L&#10;Quilmes lata ; Cervezas ; 473 ml"></textarea>
        <label>Asignar a los sectores</label>
        ${state.sectors.length ? sectorChecks([]) : `<p class="muted small">Primero creá los sectores.</p>`}
        <button class="btn primary" style="margin-top:12px">Agregar</button>
      </form>
      <p class="muted small">Categorías sugeridas: ${CATEGORIAS.join(", ")}.</p>
    </div>
    <h2>Productos (${state.products.size})</h2>
    <input type="search" placeholder="Buscar…" data-input="searchprod" style="margin-bottom:8px">
    <div id="prodlist">${list || `<p class="muted">Todavía no hay productos.</p>`}</div>`;
}

function viewProduct({ pid }) {
  if (!isAdmin()) return `<p class="muted">Solo el encargado puede ver esta sección.</p>`;
  const p = state.products.get(pid);
  if (!p) return `<p class="muted center">Cargando…</p>`;
  return `<a href="#/admin/productos" class="muted small">← Productos</a>
    <div class="card" style="margin-top:8px"><h2>Editar producto</h2>
    <form data-form="editproduct" data-pid="${pid}">
      <label>Nombre</label><input name="name" value="${esc(p.name)}" required>
      <label>Categoría</label><input name="category" value="${esc(p.category)}" list="cats" required>
      <datalist id="cats">${CATEGORIAS.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
      <label>Presentación</label><input name="presentation" value="${esc(p.presentation || "")}" placeholder="750 ml, lata 473 ml, caja x6…">
      <label>Se guarda en</label>${sectorChecks(p.sectorIds || [])}
      <label class="row" style="color:var(--text)"><input type="checkbox" name="active" style="width:auto" ${p.active !== false ? "checked" : ""}> Activo (aparece para contar)</label>
      <div class="row" style="margin-top:14px">
        <button class="btn primary">Guardar</button><span class="spacer"></span>
        <button type="button" class="btn danger" data-act="delproduct" data-pid="${pid}">Borrar</button>
      </div>
    </form></div>`;
}

// ---------- Movimientos entre sectores ----------
const sectorName = (id) => state.sectors.find((s) => s.id === id)?.name || "(sector borrado)";
const productName = (id) => state.products.get(id)?.name || "(producto borrado)";

function viewMovList() {
  if (!state.movReady) return `<p class="muted center">Cargando movimientos…</p>`;
  const today = new Date().toDateString();
  let lastDay = null;
  const rows = state.movements.map((m) => {
    const d = toDate(m.at);
    const day = d ? d.toLocaleDateString("es-AR", { weekday: "long", day: "2-digit", month: "2-digit" }) : "Pendiente de sincronizar";
    const head = day !== lastDay ? `<div class="cat">${esc(d && d.toDateString() === today ? "Hoy" : day)}</div>` : "";
    lastDay = day;
    const items = (m.items || []).map((it) => `${fmt(it.qty)} × ${esc(productName(it.productId))}`).join("<br>");
    return `${head}<div class="card" style="padding:12px;${m.voided ? "opacity:.55" : ""}">
      <div class="row"><b style="${m.voided ? "text-decoration:line-through" : ""}">${esc(sectorName(m.fromSectorId))} → ${esc(sectorName(m.toSectorId))}</b>
        <span class="spacer"></span><span class="muted small">${d ? fmtTime(m.at) : "⏳"}</span></div>
      <div class="small" style="margin:6px 0;${m.voided ? "text-decoration:line-through" : ""}">${items}</div>
      <div class="muted small">por ${esc(m.by)}${m.note ? ` · “${esc(m.note)}”` : ""}</div>
      ${m.voided ? `<div class="small" style="color:var(--danger);margin-top:4px">Anulado por ${esc(m.voidedBy)}: ${esc(m.voidReason)}</div>`
        : isAdmin() ? `<div style="margin-top:6px"><button class="btn sm danger" data-act="movvoid" data-id="${m.id}">Anular</button></div>` : ""}
    </div>`;
  }).join("");
  return `<div class="row"><h1 style="margin:0">Movimientos</h1><span class="spacer"></span>
      <a class="btn primary" href="#/mov/nuevo">＋ Nuevo</a></div>
    <p class="muted small">Traspasos de mercadería entre sectores (por ejemplo, del Depósito a la Barra VIP). Es un registro: no modifica los conteos.</p>
    <div class="row" style="margin-bottom:10px"><button class="btn sm" data-act="movcsv">⬇ Exportar CSV</button></div>
    ${rows || `<p class="muted">Todavía no hay movimientos.</p>`}`;
}

function movDraft() {
  if (!state.movDraft) {
    const dep = state.sectors.find((s) => norm(s.name).includes("deposito"));
    state.movDraft = { from: dep?.id || state.sectors[0]?.id || "", to: "", qty: {}, note: "", q: "", all: false };
  }
  return state.movDraft;
}
function movProducts(dr) {
  const list = [...state.products.values()].filter((p) => p.active !== false && (dr.all || (p.sectorIds || []).includes(dr.from)));
  return groupByCat(list);
}
function viewMovNew() {
  if (!state.sectors.length) return `<p class="muted center">Cargando…</p>`;
  const dr = movDraft();
  const opts = (sel, skip) => state.sectors.filter((s) => s.id !== skip)
    .map((s) => `<option value="${s.id}" ${s.id === sel ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  let list = "";
  for (const [cat, ps] of movProducts(dr)) {
    list += `<div class="cat movcat">${esc(cat)}</div>`;
    list += ps.map((p) => `<div class="item movitem" data-pid="${p.id}" data-search="${esc(norm(p.name + " " + cat))}">
        <div class="name"><b>${esc(p.name)}</b><small>${esc(p.presentation || "")}</small></div>
        <div class="qty">
          <button class="btn" data-act="movdec" aria-label="Restar 1">−</button>
          <input inputmode="decimal" placeholder="0" data-movqty value="${dr.qty[p.id] ? String(dr.qty[p.id]).replace(".", ",") : ""}" aria-label="Cantidad ${esc(p.name)}">
          <button class="btn" data-act="movinc" aria-label="Sumar 1">+</button>
        </div></div>`).join("");
  }
  return `<a href="#/mov" class="muted small">← Movimientos</a>
    <h1 style="margin-top:8px">Nuevo movimiento</h1>
    <div class="card">
      <div class="row" style="align-items:flex-end">
        <div style="flex:1;min-width:130px"><label style="margin-top:0">Desde</label><select data-change="movfrom">${opts(dr.from)}</select></div>
        <button class="btn" data-act="movswap" title="Invertir" aria-label="Invertir origen y destino">⇄</button>
        <div style="flex:1;min-width:130px"><label style="margin-top:0">Hacia</label><select data-change="movto">
          <option value="">Elegí…</option>${opts(dr.to, dr.from)}</select></div>
      </div>
      <label>Nota (opcional)</label><input data-input="movnote" value="${esc(dr.note)}" placeholder="Ej: reposición para el VIP">
    </div>
    <input type="search" placeholder="Buscar producto…" data-input="movsearch" value="${esc(dr.q)}" style="margin-bottom:6px">
    <label class="row small" style="margin:0 0 6px;color:var(--muted)"><input type="checkbox" data-change="movall" style="width:auto" ${dr.all ? "checked" : ""}>
      Mostrar todos los productos (no solo los de ${esc(sectorName(dr.from))})</label>
    <div id="movlist">${list || `<p class="muted">No hay productos en este sector.</p>`}</div>
    <button class="btn primary fab" data-act="movsave" id="movsave">Registrar</button>`;
}
function movRefresh() {
  const dr = state.movDraft;
  if (!dr) return;
  const n = Object.values(dr.qty).filter((v) => v > 0).length;
  const b = $("#movsave");
  if (b) b.textContent = n ? `Registrar (${n} producto${n > 1 ? "s" : ""})` : "Registrar";
  for (const row of $$(".movitem")) row.classList.toggle("done", (dr.qty[row.dataset.pid] || 0) > 0);
  const q = norm(dr.q);
  for (const row of $$(".movitem")) row.style.display = !q || row.dataset.search.includes(q) ? "" : "none";
  for (const c of $$(".movcat")) {
    let n2 = c.nextElementSibling, any = false;
    while (n2 && n2.classList.contains("movitem")) { if (n2.style.display !== "none") any = true; n2 = n2.nextElementSibling; }
    c.style.display = any ? "" : "none";
  }
}

function viewAdminSheet() {
  const cfg = state.sheetCfg;
  if (cfg === undefined) return `<p class="muted center">Cargando…</p>`;
  if (!cfg || !cfg.token) {
    return `<div class="card"><h2>Enviar totales a la planilla de Google</h2>
      <p class="muted">Al cerrar un conteo, la app agrega sola una columna con el total de cada bebida en la planilla del dueño.
      Se configura una sola vez.</p>
      <button class="btn primary" data-act="sheetinit">Empezar</button></div>`;
  }
  const ok = !!cfg.url;
  return `<div class="card"><h2>Planilla de Google</h2>
      <p>${ok ? `<span class="badge open">Conectada</span>` : `<span class="badge pend">Falta conectar</span>`}</p>
      <p class="muted small">Al tocar <b>Cerrar conteo</b> se agrega una columna nueva a la derecha de la <b>Hoja 1</b>,
      con el nombre del conteo como título y el total de cada bebida en su fila. Si reabrís y volvés a cerrar el mismo conteo,
      se reescribe la misma columna (no se duplica). Las bebidas que no estén en la planilla se agregan al final como "Nuevo (app)".</p>
    </div>
    <div class="card"><h3>Paso 1 · Pegar el script en la planilla</h3>
      <ol class="small" style="padding-left:18px;line-height:1.6">
        <li>Tocá <b>Copiar script</b>.</li>
        <li>Abrí la planilla en la compu → menú <b>Extensiones → Apps Script</b>.</li>
        <li>Borrá todo lo que hay en el editor, pegá el script y tocá el ícono de guardar 💾.</li>
      </ol>
      <button class="btn" data-act="sheetcopy">📋 Copiar script</button>
      <details style="margin-top:10px"><summary class="muted small">Si no se copia, tocá acá y copialo a mano</summary>
        <textarea id="sheetcode" rows="6" readonly style="font-family:monospace;font-size:12px;margin-top:6px" placeholder="Tocá Copiar script para generarlo"></textarea></details>
    </div>
    <div class="card"><h3>Paso 2 · Publicarlo</h3>
      <ol class="small" style="padding-left:18px;line-height:1.6">
        <li>En Apps Script: botón azul <b>Implementar → Nueva implementación</b>.</li>
        <li>En el engranaje ⚙ de "Seleccionar tipo" elegí <b>Aplicación web</b>.</li>
        <li><b>Ejecutar como:</b> Yo · <b>Quién tiene acceso:</b> Cualquier usuario → <b>Implementar</b>.</li>
        <li>Google pide permiso: <b>Autorizar acceso</b> → tu cuenta → si aparece "Google no verificó esta app": <b>Configuración avanzada → Ir a … (no seguro)</b> → <b>Permitir</b>. Es tu propio script.</li>
        <li>Copiá la <b>URL de la aplicación web</b> (termina en <code>/exec</code>).</li>
      </ol>
    </div>
    <div class="card"><h3>Paso 3 · Pegar la URL acá</h3>
      <form data-form="sheeturl">
        <input name="url" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(cfg.url || "")}" required>
        <div class="row" style="margin-top:10px">
          <button class="btn primary">Guardar</button>
          ${ok ? `<button type="button" class="btn" data-act="sheettest">Probar conexión</button>` : ""}
        </div>
      </form>
    </div>`;
}

async function postToSheet(payload) {
  const cfg = state.sheetCfg;
  if (!cfg?.url) throw new Error("La planilla no está configurada (Admin → Planilla).");
  if (!navigator.onLine) throw new Error("Sin conexión. Probá de nuevo cuando vuelva la señal.");
  let res;
  try {
    // text/plain evita el "preflight" CORS, que Apps Script no admite
    res = await fetch(cfg.url, { method: "POST", body: JSON.stringify({ token: cfg.token, ...payload }) });
  } catch (e) {
    throw new Error("No se pudo conectar con la planilla. Revisá que la URL sea la de la aplicación web y que el acceso sea 'Cualquier usuario'.");
  }
  let data;
  try { data = await res.json(); } catch (e) { throw new Error("La planilla respondió algo inesperado. Revisá la URL (tiene que terminar en /exec)."); }
  if (!data.ok) throw new Error("Planilla: " + (data.error || "error desconocido"));
  return data;
}

async function sendToSheet(cid) {
  const c = state.counts.get(cid);
  if (state.entriesCid !== cid || !state.entriesReady) throw new Error("Esperá a que cargue el conteo y probá de nuevo.");
  const { m, prods } = computeTotals();
  const items = prods.map((p) => ({ name: p.name, total: round2(Object.values(m.get(p.id) || {}).reduce((a, b) => a + b, 0)) }));
  state.sheetSending = true; render();
  try {
    const r = await postToSheet({ countId: cid, header: c.name, items });
    await updateDoc(doc(db, "counts", cid), { sheetSentAt: serverTimestamp(), sheetSentBy: myName() });
    toast(`Planilla actualizada: ${r.filas} bebidas${r.nuevos?.length ? ` · ${r.nuevos.length} nueva(s) agregada(s) al final` : ""}`);
  } finally {
    state.sheetSending = false; render();
  }
}

function viewAdminUsers() {
  const roles = { pendiente: "Pendiente", personal: "Personal", encargado: "Encargado" };
  const list = state.users.map((u) => `<div class="list-row"><div class="grow">
      <b>${esc(u.name)}</b> ${u.role === "pendiente" ? `<span class="badge pend">pendiente</span>` : ""}<br>
      <span class="muted small">${esc(u.email)}</span></div>
      <select data-change="role" data-uid="${u.id}" style="width:auto" ${u.id === state.authUser.uid ? "disabled" : ""}>
        ${Object.entries(roles).map(([k, v]) => `<option value="${k}" ${u.role === k ? "selected" : ""}>${v}</option>`).join("")}
      </select></div>`).join("");
  return `<div class="card"><h2>Usuarios</h2>
    <p class="muted small"><b>Personal</b>: carga cantidades y ve totales. <b>Encargado</b>: además administra sectores, productos, usuarios y abre/cierra conteos.
    Para sumar a alguien: que entre al link y toque "Crear usuario nuevo"; después lo habilitás acá.</p>
    ${list || `<p class="muted">Cargando…</p>`}</div>`;
}

// ---------- Acciones ----------
function saveEntry(cid, sid, pid, mode, value) {
  const key = entryKey(sid, pid);
  const prevEntry = state.entries.get(key);
  const prev = prevEntry ? round2(prevEntry.qty) : null;
  const uid = state.authUser.uid, by = myName();
  const ref = doc(db, "counts", cid, "entries", key);
  const batch = writeBatch(db);
  if (mode === "inc" && prev !== null && prev + value < 0) { mode = "set"; value = 0; }
  if (mode === "inc" && prev === null) { mode = "set"; value = Math.max(0, value); }
  batch.set(ref, {
    sectorId: sid, productId: pid, uid, by, at: serverTimestamp(),
    qty: mode === "inc" ? increment(value) : value,
  }, { merge: true });
  batch.set(doc(collection(db, "counts", cid, "log")), {
    sectorId: sid, productId: pid, action: mode, value, prev, uid, by, at: serverTimestamp(),
  });
  // No esperamos al servidor: funciona sin señal y se sincroniza al volver la conexión.
  batch.commit().catch((e) => { console.error(e); toast(errMsg(e), true); });
}

function downloadCSV(name, rows) {
  const csv = "﻿" + rows.map((r) => r.map((v) => {
    const s = typeof v === "number" ? String(round2(v)).replace(".", ",") : String(v ?? "");
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = name.replace(/[\\/:*?"<>|]/g, "-") + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function guard(fn) {
  try { await fn(); } catch (e) { console.error(e); toast(errMsg(e), true); }
}

const actions = {
  logout: () => signOut(auth),
  authmode: () => { state.authMode = state.authMode === "login" ? "register" : "login"; render(); },
  reset: () => guard(async () => {
    const email = $("input[name=email]")?.value || prompt("Tu email:");
    if (!email) return;
    await sendPasswordResetEmail(auth, email);
    toast("Te enviamos un email para cambiar la contraseña.");
  }),
  newcount: () => guard(async () => {
    const def = "Conteo " + new Date().toLocaleDateString("es-AR");
    const name = prompt("Nombre del conteo:", def);
    if (!name) return;
    const ref = await addDoc(collection(db, "counts"), {
      name: name.trim(), status: "abierto", createdAt: serverTimestamp(), createdBy: myName(), createdUid: state.authUser.uid,
    });
    location.hash = `#/c/${ref.id}`;
  }),
  closecount: (el) => guard(async () => {
    if (!confirm("¿Cerrar el conteo? Nadie podrá modificar cantidades (el encargado puede reabrirlo).")) return;
    await updateDoc(doc(db, "counts", el.dataset.cid), { status: "cerrado", closedAt: serverTimestamp(), closedBy: myName() });
    toast("Conteo cerrado");
    if (state.sheetCfg?.url) {
      try { await sendToSheet(el.dataset.cid); }
      catch (e) { toast(e.message + " Podés reintentar con 'Enviar a la planilla'.", true); }
    }
  }),
  reopencount: (el) => guard(async () => {
    if (!confirm("¿Reabrir el conteo para modificarlo?")) return;
    await updateDoc(doc(db, "counts", el.dataset.cid), { status: "abierto", reopenedAt: serverTimestamp(), reopenedBy: myName() });
  }),
  inc: (el) => qtyButton(el, 1),
  dec: (el) => qtyButton(el, -1),
  csvtotal: (el) => {
    const c = state.counts.get(el.dataset.cid);
    const { m, prods } = computeTotals();
    const rows = [["Producto", "Categoría", "Presentación", "Total", ...state.sectors.map((s) => s.name)]];
    for (const p of prods) {
      const r = m.get(p.id) || {};
      rows.push([p.name, p.category, p.presentation || "", round2(Object.values(r).reduce((a, b) => a + b, 0)),
        ...state.sectors.map((s) => r[s.id] ?? "")]);
    }
    downloadCSV(`${c.name} - total`, rows);
  },
  csvlog: (el) => {
    const c = state.counts.get(el.dataset.cid);
    const rows = [["Fecha y hora", "Usuario", "Sector", "Producto", "Acción", "Valor", "Valor anterior"]];
    for (const l of [...state.log].reverse()) {
      rows.push([fmtDate(l.at), l.by, state.sectors.find((s) => s.id === l.sectorId)?.name || l.sectorId,
        state.products.get(l.productId)?.name || l.productId, l.action === "inc" ? "suma/resta" : "carga", l.value, l.prev ?? ""]);
    }
    downloadCSV(`${c.name} - registro`, rows);
  },
  secall: () => { for (const r of $$(".secitem")) if (r.style.display !== "none") state.sectorEdit.sel.add($("input", r).value); secRefresh(); },
  secnone: () => { for (const r of $$(".secitem")) if (r.style.display !== "none") state.sectorEdit.sel.delete($("input", r).value); secRefresh(); },
  secsave: (el) => guard(async () => {
    const se = state.sectorEdit;
    const changes = sectorEditChanges();
    for (let i = 0; i < changes.length; i += 400) {
      const b = writeBatch(db);
      for (const p of changes.slice(i, i + 400)) {
        const ids = new Set(p.sectorIds || []);
        if (se.sel.has(p.id)) ids.add(se.sid); else ids.delete(se.sid);
        b.update(doc(db, "products", p.id), { sectorIds: [...ids] });
      }
      await b.commit();
    }
    toast(changes.length ? `${changes.length} cambio(s) guardado(s)` : "Sin cambios");
    state.sectorEdit = null;
    location.hash = el.dataset.back;
  }),
  movinc: (el) => movStep(el, 1),
  movdec: (el) => movStep(el, -1),
  movswap: () => {
    const dr = state.movDraft;
    if (!dr.to) { toast("Elegí primero el destino", true); return; }
    [dr.from, dr.to] = [dr.to, dr.from];
    render();
  },
  movsave: () => guard(async () => {
    const dr = state.movDraft;
    const items = Object.entries(dr.qty).filter(([, v]) => v > 0).map(([productId, qty]) => ({ productId, qty }));
    if (!dr.from || !dr.to) { toast("Elegí desde qué sector y hacia cuál", true); return; }
    if (dr.from === dr.to) { toast("El origen y el destino tienen que ser distintos", true); return; }
    if (!items.length) { toast("Cargá la cantidad de al menos un producto", true); return; }
    const resumen = items.map((it) => `• ${fmt(it.qty)} × ${productName(it.productId)}`).join("\n");
    if (!confirm(`¿Registrar movimiento?\n\n${sectorName(dr.from)} → ${sectorName(dr.to)}\n${resumen}`)) return;
    const ref = doc(collection(db, "movements"));
    // No esperamos al servidor: funciona sin señal y se sincroniza después.
    setDoc(ref, {
      fromSectorId: dr.from, toSectorId: dr.to, items, note: dr.note.trim(),
      uid: state.authUser.uid, by: myName(), at: serverTimestamp(), voided: false,
    }).catch((e) => { console.error(e); toast(errMsg(e), true); });
    toast("Movimiento registrado");
    state.movDraft = null;
    location.hash = "#/mov";
  }),
  movvoid: (el) => guard(async () => {
    const m = state.movements.find((x) => x.id === el.dataset.id);
    const reason = prompt(`Anular el movimiento ${sectorName(m.fromSectorId)} → ${sectorName(m.toSectorId)}.\nMotivo:`);
    if (!reason || !reason.trim()) return;
    await updateDoc(doc(db, "movements", m.id), { voided: true, voidedBy: myName(), voidedAt: serverTimestamp(), voidReason: reason.trim() });
    toast("Movimiento anulado");
  }),
  movcsv: () => {
    const rows = [["Fecha y hora", "Desde", "Hacia", "Producto", "Cantidad", "Usuario", "Nota", "Anulado", "Motivo anulación"]];
    for (const m of [...state.movements].reverse()) {
      for (const it of m.items || []) {
        rows.push([fmtDate(m.at), sectorName(m.fromSectorId), sectorName(m.toSectorId), productName(it.productId), it.qty,
          m.by, m.note || "", m.voided ? "SÍ" : "", m.voidReason || ""]);
      }
    }
    downloadCSV("Movimientos de stock", rows);
  },
  sheetinit: () => guard(async () => {
    const token = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/-/g, "");
    await setDoc(doc(db, "config", "sheet"), { token, url: "", createdBy: myName() });
  }),
  sheetcopy: () => guard(async () => {
    const res = await fetch("planilla.gs", { cache: "no-store" });
    const code = (await res.text()).replace("__TOKEN__", state.sheetCfg.token);
    const ta = $("#sheetcode");
    if (ta) ta.value = code;
    try { await navigator.clipboard.writeText(code); toast("Script copiado. Pegalo en Apps Script."); }
    catch (e) { ta?.closest("details")?.setAttribute("open", ""); ta?.select(); toast("Copialo a mano desde el cuadro de texto", true); }
  }),
  sheettest: () => guard(async () => {
    const r = await postToSheet({ ping: true });
    toast(`Conexión OK · pestaña "${r.hoja}" con ${r.filas} filas`);
  }),
  sheetsend: (el) => guard(() => sendToSheet(el.dataset.cid)),
  seedsectors: () => guard(async () => {
    const b = writeBatch(db);
    SECTORES_INICIALES.forEach((name, i) => b.set(doc(collection(db, "sectors")), { name, order: i }));
    await b.commit();
  }),
  sectorup: (el) => swapSectors(+el.dataset.i, +el.dataset.i - 1),
  sectordown: (el) => swapSectors(+el.dataset.i, +el.dataset.i + 1),
  sectorrename: (el) => guard(async () => {
    const s = state.sectors.find((x) => x.id === el.dataset.id);
    const name = prompt("Nuevo nombre:", s.name);
    if (name && name.trim()) await updateDoc(doc(db, "sectors", s.id), { name: name.trim() });
  }),
  sectordel: (el) => guard(async () => {
    const s = state.sectors.find((x) => x.id === el.dataset.id);
    if (!confirm(`¿Borrar el sector "${s.name}"? Las cantidades ya cargadas en conteos anteriores quedan en el registro.`)) return;
    const b = writeBatch(db);
    b.delete(doc(db, "sectors", s.id));
    for (const p of state.products.values()) {
      if ((p.sectorIds || []).includes(s.id)) b.update(doc(db, "products", p.id), { sectorIds: p.sectorIds.filter((x) => x !== s.id) });
    }
    await b.commit();
  }),
  delproduct: (el) => guard(async () => {
    const p = state.products.get(el.dataset.pid);
    if (!confirm(`¿Borrar "${p.name}"? Si solo dejó de usarse, mejor desmarcá "Activo".`)) return;
    await deleteDoc(doc(db, "products", p.id));
    location.hash = "#/admin/productos";
  }),
};

function swapSectors(i, j) {
  const a = state.sectors[i], b = state.sectors[j];
  if (!a || !b) return;
  guard(async () => {
    const batch = writeBatch(db);
    batch.update(doc(db, "sectors", a.id), { order: j });
    batch.update(doc(db, "sectors", b.id), { order: i });
    // normaliza el resto por si hay órdenes repetidos
    state.sectors.forEach((s, k) => { if (k !== i && k !== j && s.order !== k) batch.update(doc(db, "sectors", s.id), { order: k }); });
    await batch.commit();
  });
}

function movStep(el, delta) {
  const row = el.closest(".movitem");
  const dr = state.movDraft;
  const v = round2(Math.max(0, (dr.qty[row.dataset.pid] || 0) + delta));
  if (v) dr.qty[row.dataset.pid] = v; else delete dr.qty[row.dataset.pid];
  $("input[data-movqty]", row).value = v ? String(v).replace(".", ",") : "";
  movRefresh();
}

function qtyButton(el, delta) {
  const row = el.closest(".item");
  const r = currentRoute();
  const input = $("input[data-qty]", row);
  const cur = parseQty(input.value) || 0;
  const next = round2(Math.max(0, cur + delta));
  input.value = String(next).replace(".", ",");
  saveEntry(r.cid, r.sid, row.dataset.pid, "inc", delta);
}

const forms = {
  login: async (f) => {
    await signInWithEmailAndPassword(auth, f.email.value.trim(), f.pass.value);
  },
  register: async (f) => {
    const name = f.name.value.trim();
    const cred = await createUserWithEmailAndPassword(auth, f.email.value.trim(), f.pass.value);
    await updateProfile(cred.user, { displayName: name });
    await setDoc(doc(db, "users", cred.user.uid), { name, email: cred.user.email, role: "pendiente", createdAt: serverTimestamp() });
    state.authMode = "login";
  },
  sheeturl: async (f) => {
    const url = f.url.value.trim();
    if (!/^https:\/\/script\.google(usercontent)?\.com\/.+/.test(url)) { toast("La URL tiene que empezar con https://script.google.com/…", true); return; }
    await updateDoc(doc(db, "config", "sheet"), { url });
    toast("URL guardada. Tocá 'Probar conexión'.");
  },
  addsector: async (f) => {
    const name = f.name.value.trim();
    if (!name) return;
    const order = state.sectors.length ? Math.max(...state.sectors.map((s) => s.order || 0)) + 1 : 0;
    await addDoc(collection(db, "sectors"), { name, order });
    f.reset();
  },
  addproducts: async (f) => {
    const sectorIds = $$("input[name=sector]:checked", f).map((x) => x.value);
    const lines = f.lines.value.split("\n").map((l) => l.trim()).filter(Boolean);
    const existing = new Set([...state.products.values()].map((p) => norm(p.name + "|" + (p.presentation || ""))));
    const b = writeBatch(db);
    let n = 0, dup = 0;
    for (const line of lines) {
      const [name, category, presentation] = line.split(/[;\t]/).map((x) => (x || "").trim());
      if (!name) continue;
      if (existing.has(norm(name + "|" + (presentation || "")))) { dup++; continue; }
      existing.add(norm(name + "|" + (presentation || "")));
      b.set(doc(collection(db, "products")), { name, category: category || "Otros", presentation: presentation || "", sectorIds, active: true });
      n++;
    }
    if (!n) { toast(dup ? "Esos productos ya existen" : "Nada para agregar", true); return; }
    await b.commit();
    f.reset();
    toast(`${n} producto(s) agregado(s)${dup ? ` · ${dup} repetido(s) omitido(s)` : ""}`);
  },
  editproduct: async (f) => {
    await updateDoc(doc(db, "products", f.dataset.pid), {
      name: f.name.value.trim(), category: f.category.value.trim(), presentation: f.presentation.value.trim(),
      sectorIds: $$("input[name=sector]:checked", f).map((x) => x.value), active: f.active.checked,
    });
    toast("Guardado");
    location.hash = "#/admin/productos";
  },
};

// Delegación de eventos
app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (el && actions[el.dataset.act]) { e.preventDefault(); actions[el.dataset.act](el, e); }
});
$("#nav").addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (el && actions[el.dataset.act]) { e.preventDefault(); actions[el.dataset.act](el, e); }
});
app.addEventListener("submit", (e) => {
  const f = e.target.closest("form[data-form]");
  if (!f) return;
  e.preventDefault();
  const btn = $("button:not([type=button])", f);
  if (btn) btn.disabled = true;
  guard(() => forms[f.dataset.form](f)).finally(() => { if (btn) btn.disabled = false; });
});
app.addEventListener("change", (e) => {
  const el = e.target;
  if (el.matches("input[data-qty]")) {
    const row = el.closest(".item");
    const r = currentRoute();
    const v = parseQty(el.value);
    const prev = state.entries.get(row.dataset.key);
    if (v === null) { el.value = prev ? String(round2(prev.qty)).replace(".", ",") : ""; return; }
    if (Number.isNaN(v)) { toast("Cantidad no válida. Ej: 2 · 1,5 · 0,8", true); el.value = prev ? String(round2(prev.qty)).replace(".", ",") : ""; return; }
    if (prev && round2(prev.qty) === v) return;
    saveEntry(r.cid, r.sid, row.dataset.pid, "set", v);
    return;
  }
  if (el.dataset.change === "totalfilter") { state.totalFilter = el.value; render(); }
  if (el.dataset.change === "hidezero") { state.totalHideZero = el.checked; render(); }
  if (el.matches("input[data-movqty]")) {
    const pid = el.closest(".movitem").dataset.pid;
    const v = parseQty(el.value);
    if (Number.isNaN(v)) { toast("Cantidad no válida", true); el.value = state.movDraft.qty[pid] ? String(state.movDraft.qty[pid]).replace(".", ",") : ""; return; }
    if (v) state.movDraft.qty[pid] = v; else delete state.movDraft.qty[pid];
    movRefresh();
    return;
  }
  if (el.dataset.change === "movfrom") {
    state.movDraft.from = el.value;
    if (state.movDraft.to === el.value) state.movDraft.to = "";
    render();
  }
  if (el.dataset.change === "movto") state.movDraft.to = el.value;
  if (el.dataset.change === "movall") { state.movDraft.all = el.checked; render(); }
  if (el.dataset.change === "secprod") {
    if (el.checked) state.sectorEdit.sel.add(el.value); else state.sectorEdit.sel.delete(el.value);
    secRefresh();
  }
  if (el.dataset.change === "seccat") {
    for (const r of $$(`.secitem[data-cat="${CSS.escape(el.dataset.cat)}"]`)) {
      if (r.style.display === "none") continue;
      const id = $("input", r).value;
      if (el.checked) state.sectorEdit.sel.add(id); else state.sectorEdit.sel.delete(id);
    }
    secRefresh();
  }
  if (el.dataset.change === "role") {
    const u = state.users.find((x) => x.id === el.dataset.uid);
    guard(async () => {
      await updateDoc(doc(db, "users", el.dataset.uid), { role: el.value });
      toast(`${u?.name}: ${el.value}`);
    });
  }
});
app.addEventListener("input", (e) => {
  if (e.target.dataset.input === "search") filterSector();
  if (e.target.dataset.input === "movsearch") { state.movDraft.q = e.target.value; movRefresh(); }
  if (e.target.dataset.input === "movnote") state.movDraft.note = e.target.value;
  if (e.target.dataset.input === "searchsec") { state.sectorEdit.q = e.target.value; secFilter(); }
  if (e.target.dataset.input === "searchprod") {
    const q = norm(e.target.value);
    for (const row of $$("#prodlist .item")) row.style.display = !q || row.dataset.search.includes(q) ? "" : "none";
  }
});
app.addEventListener("keydown", (e) => {
  // Enter en una cantidad: guarda y pasa al siguiente producto visible
  if (e.key === "Enter" && e.target.matches("input[data-qty]")) {
    e.preventDefault();
    const inputs = $$("input[data-qty]").filter((i) => i.closest(".item").style.display !== "none");
    const next = inputs[inputs.indexOf(e.target) + 1];
    e.target.blur(); // al salir del casillero se dispara "change" y se guarda
    if (next) next.focus();
  }
});
app.addEventListener("focusin", (e) => { if (e.target.matches("input[data-qty], input[data-movqty]")) e.target.select(); });

// Indicador de conexión
function updateNet() {
  const n = $("#net");
  n.classList.toggle("off", !navigator.onLine);
  n.title = navigator.onLine ? "En línea" : "Sin conexión: los cambios se guardan y se sincronizan al volver la señal";
  if (!navigator.onLine) toast("Sin conexión: seguí cargando, se sincroniza al volver la señal");
}
window.addEventListener("online", updateNet);
window.addEventListener("offline", updateNet);
updateNet();

// PWA
if ("serviceWorker" in navigator && !useEmu) navigator.serviceWorker.register("sw.js").catch(() => {});

render();
