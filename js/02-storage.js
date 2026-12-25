/* ============================================================
   2. データ定義・ストレージ

   データはブラウザの localStorage に入ります（サーバー通信なし）。
   端末を変えるときは設定タブの「バックアップを書き出す」で
   JSONファイルに書き出し、新しい端末で読み込んでください。
   ============================================================ */

/** 気分タグ。5つに絞って、登録の手間を増やさないようにしてある */
const MOODS = [
  { id:'heal',    label:'癒し・のんびり',   emoji:'🌿' },
  { id:'wild',    label:'非日常・アクティブ', emoji:'⚡' },
  { id:'scenic',  label:'映え・観光',       emoji:'📸' },
  { id:'gourmet', label:'グルメ',           emoji:'🍽️' },
  { id:'hidden',  label:'穴場・ディープ',   emoji:'🕵️' },
];
const moodOf = id => MOODS.find(m => m.id === id);

/** 出典の種類 */
const SOURCES = ['SNS', '雑誌', 'テレビ', '口コミ', 'その他'];

let DB, MEM = null;

function seed(){
  return {
    spots: [],
    settings: {
      apiKey: '',                 // Places API キー（リポジトリには絶対に置かない）
      dailyLimit: 100,            // アプリ側の自主上限（暴走を止める最後の砦）
      usage: { date: today(), n: 0 },
      backupNudgeAt: 0,           // 直近でバックアップを促した件数（30件ごとの節目）
    },
    /* タベタンのバックアップJSONを読み込んだ内容（③連携）。
       ①の spots とは独立していて、設定タブから読み込む／消すだけ */
    tabetan: { shops: [], genres: [], importedAt: '' },
    _v: 1,
  };
}

/** 1件ぶんの空データ。フィールドを増やすときは migrate() にも追記すること */
function newSpot(o){
  return Object.assign({
    id: uid('P'), name: '', nameKey: '',
    /* --- Places 由来 --- */
    placeId: '', lat: null, lng: null, addr: '', typeJa: '', mapsUri: '',
    status: 'manual',           // manual | ok | ambiguous | failed
    cands: null,
    /* --- ユーザー資産 --- */
    sourceType: 'SNS', memo: '', imageUrl: '',
    moods: [], priority: 3,
    srcUrl: '',                  // 共有シートから登録した場合の元URL
    /* --- 訪問記録（② 行きたい／行った） --- */
    visited: false, visitedAt: '', visitRating: 0, visitMemo: '',
    createdAt: today(), updatedAt: today(),
  }, o||{});
}

function load(){
  try{
    const raw = localStorage.getItem(LS_KEY);
    if(raw){ DB = JSON.parse(raw); migrate(); return; }
  }catch(e){ console.warn('localStorage が使えないためメモリ動作に切り替えます', e); }
  DB = MEM || seed();
  migrate();
}

function migrate(){
  DB.spots ||= [];
  DB.settings ||= {};
  const s = DB.settings;
  if(s.apiKey     == null) s.apiKey = '';
  if(s.dailyLimit == null) s.dailyLimit = 100;
  if(s.usage      == null) s.usage = { date: today(), n: 0 };
  if(s.usage.date !== today()) s.usage = { date: today(), n: 0 };
  if(s.backupNudgeAt == null) s.backupNudgeAt = 0;

  DB.spots = DB.spots.map(x => {
    const sp = newSpot(x);
    sp.nameKey = normName(sp.name);
    if(sp.lat != null) sp.lat = num(sp.lat);
    if(sp.lng != null) sp.lng = num(sp.lng);
    if(!Array.isArray(sp.moods)) sp.moods = [];
    return sp;
  });

  if(!DB.tabetan) DB.tabetan = { shops: [], genres: [], importedAt: '' };
  if(!Array.isArray(DB.tabetan.shops)) DB.tabetan.shops = [];
  if(!Array.isArray(DB.tabetan.genres)) DB.tabetan.genres = [];

  DB._v = 1;
}

function save(){
  const json = JSON.stringify(DB);
  try{ localStorage.setItem(LS_KEY, json); }
  catch(e){ MEM = DB; console.warn('保存できませんでした（メモリ動作）', e); }
}

const spotOf = id => DB.spots.find(s => s.id === id) || null;

function putSpot(sp){
  sp.nameKey   = normName(sp.name);
  sp.updatedAt = today();
  const i = DB.spots.findIndex(x => x.id === sp.id);
  if(i >= 0) DB.spots[i] = sp; else DB.spots.push(sp);
  return sp;
}
function delSpot(id){
  DB.spots = DB.spots.filter(s => s.id !== id);
}

/* ------------------------------------------------------------
   バックアップ
   ------------------------------------------------------------ */
function backupJSON(){
  return JSON.stringify(DB, (k, v) => k === 'apiKey' ? '' : v, 2);
}
/** 登録件数が30件ごとの節目に達したら、バックアップ書き出しを促す */
function maybeNudgeBackup(){
  const n = DB.spots.length;
  if(n === 0 || n % 30 !== 0) return;
  if(DB.settings.backupNudgeAt === n) return;   // この節目は案内済み
  DB.settings.backupNudgeAt = n;
  save();
  if(confirm(`登録が${n}件になりました。\n機種変更やブラウザのデータ削除で消えないよう、設定タブの「バックアップ」から書き出しておくことをおすすめします。\n\n今すぐ書き出しますか？`)){
    exportJSON();
  }
}
function exportJSON(){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([backupJSON()], { type:'application/json' }));
  a.download = `ヨリミチバックアップ_${today()}.json`;
  a.click();
  toast('バックアップを書き出しました（APIキーは含まれません）');
}
function importJSON(inp){
  const f = inp.files[0]; if(!f) return;
  const r = new FileReader();
  r.onload = e => {
    try{
      const next = JSON.parse(e.target.result);
      if(!next || !Array.isArray(next.spots)) throw new Error('形式が違います');
      if(!confirm(`${next.spots.length} 件のデータで置き換えます。今のデータは消えます。よろしいですか？`)) return;
      const key = (DB && DB.settings && DB.settings.apiKey) || '';
      DB = next; migrate();
      if(!DB.settings.apiKey) DB.settings.apiKey = key;
      save(); render();
      toast(`${DB.spots.length} 件を復元しました`);
    }catch(err){ alert('読み込めませんでした: ' + err.message); }
  };
  r.readAsText(f, 'utf-8');
  inp.value = '';
}
function resetAll(){
  if(!confirm('登録した場所をすべて消して初期状態に戻します。よろしいですか？')) return;
  if(!confirm('本当に消してよろしいですか？ この操作は取り消せません。')) return;
  const key = DB.settings.apiKey;
  DB = seed(); DB.settings.apiKey = key;
  save(); render();
  toast('初期化しました');
}

/* ------------------------------------------------------------
   タベタン連携（③）

   タベタンの設定タブで書き出した「バックアップ」JSONをそのまま読み込む。
   ①の spots とは別領域（DB.tabetan）に保持するだけで、互いのデータは
   一切書き換えない
   ------------------------------------------------------------ */
function importTabetanJSON(inp){
  const f = inp.files[0]; if(!f) return;
  const r = new FileReader();
  r.onload = e => {
    try{
      const next = JSON.parse(e.target.result);
      if(!next || !Array.isArray(next.shops)) throw new Error('形式が違います（タベタンのバックアップJSONを選んでください）');
      const shops = next.shops.filter(s => s && s.lat != null && s.lng != null);
      DB.tabetan = { shops, genres: Array.isArray(next.genres) ? next.genres : [], importedAt: today() };
      save(); render();
      toast(`タベタンのお店 ${shops.length}件を読み込みました`);
    }catch(err){ alert('読み込めませんでした: ' + err.message); }
  };
  r.readAsText(f, 'utf-8');
  inp.value = '';
}
function clearTabetanData(){
  if(!confirm('読み込んだタベタンのデータを消しますか？')) return;
  DB.tabetan = { shops: [], genres: [], importedAt: '' };
  save(); render();
  toast('消しました');
}
