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

function toast(msg){
  let t = $('#toast');
  if(!t){ t = document.createElement('div'); t.id='toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(t._t); t._t = setTimeout(()=>t.classList.remove('on'), 2600);
}
