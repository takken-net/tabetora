/* ============================================================
   3. Google Places API (New) 連携

   店名・場所名から座標・住所・カテゴリを取ってきます。
   タベタン（食べ探）と同じ仕組み・同じ課金事故防止ルールです。

   ■ 課金事故を防ぐための決まり（勝手に緩めないこと）
     1. API を叩くのはこのファイルの中だけ
     2. 検索は人が「候補を検索」を押したときだけ（自動では叩かない）
     3. 自動リトライのループを作らない
     4. 日次上限に達したら止める

   無料枠（2026年12月時点）: このファイルが使う範囲（Pro帯：
   座標・住所・カテゴリまで）は Google Places API (New) の
   Text Search で月5,000回ほど無料。タベタンと同じAPIキー・同じ
   プロジェクトを使い回す前提なので、呼び出し回数は両アプリで合算される。
   ============================================================ */
const PLACES_SEARCH = 'https://places.googleapis.com/v1/places:searchText';
const PLACES_FIELDS = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.location',
  'places.primaryTypeDisplayName', 'places.googleMapsUri', 'places.businessStatus',
].join(',');

/** API呼び出し1回ぶんの消費を記録する。Routes APIのMatrixは1リクエストで
    複数件（候補数ぶん）消費するので、n に件数を渡せるようにしてある */
function bumpUsage(n = 1){
  const s = DB.settings;
  if(s.usage.date !== today()) s.usage = { date: today(), n: 0 };
  s.usage.n = num(s.usage.n) + num(n);
}
function quotaLeft(){
  const s = DB.settings;
  if(s.usage.date !== today()) return num(s.dailyLimit);
  return Math.max(0, num(s.dailyLimit) - num(s.usage.n));
}

function needKey(){
  if(DB.settings.apiKey) return null;
  const e = new Error('APIキーが設定されていません');
  e.status = 0;
  return e;
}

async function callPlaces(url, init){
  const res = await fetch(url, init);
  if(!res.ok){
    let detail = '';
    try{ const j = await res.json(); detail = (j && j.error && j.error.message) || ''; }catch(e){}
    const err = new Error(detail || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/** 名称（+ 任意のヒント語）で検索する。候補を最大5件返す */
async function searchPlace(name, hint){
  const e = needKey(); if(e) throw e;
  const body = {
    textQuery: [name, hint].filter(Boolean).join(' '),
    languageCode: 'ja', regionCode: 'JP', maxResultCount: 5,
  };
  bumpUsage();
  const j = await callPlaces(PLACES_SEARCH, {
    method: 'POST',
    headers: { 'Content-Type':'application/json',
               'X-Goog-Api-Key': DB.settings.apiKey,
               'X-Goog-FieldMask': PLACES_FIELDS },
    body: JSON.stringify(body),
  });
  return (j && j.places) || [];
}

function normPlace(p){
  if(!p) return null;
  const loc = p.location || {};
  return {
    placeId: p.id || '',
    name:    (p.displayName && p.displayName.text) || '',
    lat:     loc.latitude  != null ? Number(loc.latitude)  : null,
    lng:     loc.longitude != null ? Number(loc.longitude) : null,
    addr:    p.formattedAddress || '',
    typeJa:  (p.primaryTypeDisplayName && p.primaryTypeDisplayName.text) || '',
    mapsUri: p.googleMapsUri || '',
    bizStatus: p.businessStatus || '',
  };
}

/** 候補から1つに決められるか判断する。決められなければ候補を返して人に選んでもらう */
function pickCandidate(name, places){
  const list = (places || []).map(normPlace).filter(Boolean);
  if(!list.length) return { pick: null, cands: [] };

  const key = normName(name);
  const alive = list.filter(p => p.bizStatus !== 'CLOSED_PERMANENTLY');
  const exact = alive.filter(p => normName(p.name) === key);
  if(exact.length === 1) return { pick: exact[0], cands: [] };

  if(alive.length === 1){
    const k = normName(alive[0].name);
    if(k && key && (k.includes(key) || key.includes(k))) return { pick: alive[0], cands: [] };
  }
  return { pick: null, cands: list.slice(0, 3) };
}

/** 取得した内容をスポットに反映する。ユーザーが付けた名称・タグ・メモは触らない */
function applyPlaceToSpot(sp, np){
  if(!np) return sp;
  sp.placeId = np.placeId || sp.placeId;
  if(np.lat != null){ sp.lat = np.lat; sp.lng = np.lng; }
  if(np.addr)    sp.addr    = np.addr;
  if(np.typeJa)  sp.typeJa  = np.typeJa;
  if(np.mapsUri) sp.mapsUri = np.mapsUri;
  sp.status = 'ok';
  return sp;
}

/** 403 のときに何を直せばよいか具体的に伝える */
function apiErrorHint(e){
  if(e.status === 0) return 'APIキーが設定されていません。設定タブで入れてください。';
  if(e.status === 403) return 'APIキーが拒否されました（403）。次のどれかが原因です：\n'
       + '・キーの「アプリケーションの制限」に、いま開いている URL が入っていない\n'
       + '・キーの「API の制限」で Places API (New) が許可されていない\n'
       + '・Google Cloud で Places API (New) が有効になっていない\n'
       + '・請求先アカウントが紐づいていない\n'
       + `（Google からの返答: ${e.message}）`;
  if(e.status === 429) return 'Google 側の上限に達しました。時間をおいてから再開してください。';
  return e.message || '通信エラーが発生しました';
}

/** 設定画面の「接続テスト」。1回だけ叩いて、つながるか確かめる。
    「保存」を押し忘れていても、入力欄の値をそのまま使ってテストする */
async function testApiKey(){
  const el = $('#api-test');
  const keyEl = $('#api-key');
  const key = ((keyEl ? keyEl.value : DB.settings.apiKey) || '').trim();
  if(!key){ if(el) el.innerHTML = '<span class="ng">キーが空です</span>'; return; }
  DB.settings.apiKey = key; save();
  if(el) el.innerHTML = '<span class="mini">確認中…</span>';
  try{
    const places = await searchPlace('東京駅', '');
    save();
    if(el) el.innerHTML = places.length
      ? '<span class="okmsg">つながりました</span>'
      : '<span class="ng">つながりましたが結果が空でした</span>';
  }catch(e){
    if(el) el.innerHTML = `<span class="ng">${esc(apiErrorHint(e))}</span>`;
    save();
  }
}
