/* ============================================================
   1. 定数・ユーティリティ
   ============================================================ */
const LS_KEY = 'tabetora_v1';

const $  = (s,r=document)=>r.querySelector(s);
const $$ = (s,r=document)=>[...r.querySelectorAll(s)];
const num = v => { const n = Number(String(v??'').replace(/[, 　]/g,'')); return isFinite(n)?n:0; };
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = p => p + '-' + Math.random().toString(36).slice(2,8);

const today = () => { const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };

/** 'YYYY-MM-DD' から今日までの経過日数（不正な値はnull） */
function daysSince(dateStr){
  if(!dateStr) return null;
  const d = new Date(dateStr + 'T00:00:00');
  if(isNaN(d.getTime())) return null;
  return Math.max(0, Math.round((new Date(today()+'T00:00:00') - d) / 86400000));
}

/** タベタン連携データの経過日数を注意書きとして表示するHTML（古いほど目立つ色に） */
function tabetanFreshnessHTML(){
  if(!DB.tabetan.shops.length) return '';
  const d = daysSince(DB.tabetan.importedAt);
  const stale = d != null && d >= 7;
  const rel = d == null ? '' : (d === 0 ? '（今日）' : `（${d}日前）`);
  return `<p class="mini ${stale ? 'warn' : 'muted'} mt-s">
    タベタン連携データ: ${esc(DB.tabetan.importedAt)}時点${rel}読み込み
    ${stale ? '／古くなっている可能性があります。タベタンの最新バックアップを読み込み直してください。' : ''}
  </p>`;
}

/** 検索・重複判定に使う正規化（表記ゆれを吸収する） */
function normName(s){
  return String(s??'')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s　]/g,'')
    .replace(/[・･,，.、。'"’”`\-ー－—_/＼\\（）()\[\]【】「」『』〈〉!！?？&＆+＋*＊:：;；#＃@＠~〜]/g,'')
    .replace(/[ぁ-ゖ]/g, c=>String.fromCharCode(c.charCodeAt(0)+0x60));
}

/* ------------------------------------------------------------
   距離（直線距離）。実際の移動時間はRoutes APIで取るが、
   APIを叩く前の足切り（明らかに遠い候補を除く）に使う
   ------------------------------------------------------------ */
const R_EARTH = 6371000;
const toRad = d => num(d)*Math.PI/180;
function haversine(a, b){
  if(!a || !b) return null;
  if(a.lat==null || a.lng==null || b.lat==null || b.lng==null) return null;
  const la1 = toRad(a.lat), la2 = toRad(b.lat);
  const dLa = la2 - la1, dLo = toRad(b.lng) - toRad(a.lng);
  const h = Math.sin(dLa/2)**2 + Math.cos(la1)*Math.cos(la2)*Math.sin(dLo/2)**2;
  return Math.round(2*R_EARTH*Math.asin(Math.min(1, Math.sqrt(h))));
}

/* ------------------------------------------------------------
   点と線分の距離（メートル近似）。ルート沿いグルメ検索で、
   「お店がルートの線からどれくらい離れているか」を判定するのに使う。
   緯度経度を、基準点まわりの平面（メートル換算）に投影してから
   中学数学の「点と線分の最短距離」を計算する簡易版（数km圏内なら十分な精度）
   ------------------------------------------------------------ */
function pointToSegmentMeters(p, a, b){
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos(toRad(a.lat));
  const ax = 0, ay = 0;
  const bx = (b.lng - a.lng) * mPerDegLng, by = (b.lat - a.lat) * mPerDegLat;
  const px = (p.lng - a.lng) * mPerDegLng, py = (p.lat - a.lat) * mPerDegLat;
  const abx = bx - ax, aby = by - ay;
  const len2 = abx*abx + aby*aby;
  const t = len2 ? Math.max(0, Math.min(1, ((px-ax)*abx + (py-ay)*aby) / len2)) : 0;
  const cx = ax + t*abx, cy = ay + t*aby;
  const dx = px - cx, dy = py - cy;
  return Math.sqrt(dx*dx + dy*dy);
}
/** path（[{lat,lng}, ...]）に沿った線への最短距離（メートル） */
function distanceToPathMeters(p, path){
  if(!path || path.length < 2) return null;
  let min = Infinity;
  for(let i=0;i<path.length-1;i++){
    const d = pointToSegmentMeters(p, path[i], path[i+1]);
    if(d < min) min = d;
  }
  return Math.round(min);
}

/* ------------------------------------------------------------
   簡易マップ表示（④）: カードの中に、Googleの「埋め込み地図」を
   小さく表示する。Maps Embed API（Places/Routesとは別のAPIなので、
   Google Cloud側で別途「有効化」しないと表示されない）を使う。
   無料・使用量の上限なし。APIキーが未設定、または緯度経度が
   無い場所では、何も表示しない（iframeを出さない）
   ------------------------------------------------------------ */
function mapEmbedHTML(lat, lng, placeId){
  if(lat == null || lng == null) return '';
  const key = DB.settings && DB.settings.apiKey;
  if(!key) return '';
  const q = placeId ? `place_id:${placeId}` : `${lat},${lng}`;
  const src = `https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}`;
  return `<iframe class="map-embed mt-s" src="${src}" loading="lazy" allowfullscreen referrerpolicy="no-referrer-when-downgrade"></iframe>`;
}

function toast(msg){
  let t = $('#toast');
  if(!t){ t = document.createElement('div'); t.id='toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(t._t); t._t = setTimeout(()=>t.classList.remove('on'), 2600);
}
