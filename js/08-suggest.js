/* ============================================================
   8. 提案画面

   気分タグ・出発地点・移動手段・使える時間（移動時間）から、
   ①に登録済みのスポットの中で条件に合う候補を一覧で出します。
   日程の自動組み立てはしません（候補を出すところまで）。
   ============================================================ */
const ROUTE_MODES = [
  { id:'WALK',     label:'徒歩',   emoji:'🚶', prefilterKmh: 6  },
  { id:'BICYCLE',  label:'自転車', emoji:'🚲', prefilterKmh: 20 },
  { id:'DRIVE',    label:'車',     emoji:'🚗', prefilterKmh: 80 },
  { id:'TRANSIT',  label:'電車',   emoji:'🚃', prefilterKmh: 60 },
];
const routeModeOf = id => ROUTE_MODES.find(m => m.id === id);

const TIME_OPTIONS = [
  { minutes:30,  label:'30分' },
  { minutes:60,  label:'1時間' },
  { minutes:180, label:'3時間' },
  { minutes:360, label:'6時間' },
  { minutes:900, label:'それ以上' },
];

let SUG = {
  moods: [],
  mode: 'WALK',
  minutes: 60,
  origin: null,          // { lat, lng, label }
  sortBy: 'priority',    // 'priority' | 'time'
  results: null,         // null = 未検索。配列 = 検索結果
  excluded: 0,           // 位置情報未取得で対象外にした件数
  busy: false,
};

/* 「本日のリスト」。提案結果から複数のスポットを選んでまとめておくだけで、
   順番の自動組み立てや地点間の移動時間計算はしない（手動で並び替えるのみ） */
let PLAN = { items: [] };   // spot id の配列（並び順）

const isInPlan = id => PLAN.items.includes(id);
function togglePlanItem(id){
  const i = PLAN.items.indexOf(id);
  if(i >= 0) PLAN.items.splice(i,1); else PLAN.items.push(id);
  render();
}
function movePlanItem(id, dir){
  const i = PLAN.items.indexOf(id); if(i < 0) return;
  const j = i + dir; if(j < 0 || j >= PLAN.items.length) return;
  [PLAN.items[i], PLAN.items[j]] = [PLAN.items[j], PLAN.items[i]];
  render();
}
function removePlanItem(id){ PLAN.items = PLAN.items.filter(x => x !== id); render(); }

/** 気分タグを指定したidの並びだけ描画する（2行レイアウトの行分け用） */
function moodChipsHTML(ids){
  return ids.map(id => moodOf(id)).filter(Boolean).map(m => `
    <button class="chip ${SUG.moods.includes(m.id)?'on':''}" onclick="toggleSugMood('${m.id}')">
      ${m.emoji} ${esc(m.label)}
    </button>`).join('');
}

function toggleSugMood(id){
  const i = SUG.moods.indexOf(id);
  if(i >= 0) SUG.moods.splice(i,1); else SUG.moods.push(id);
  render();
}
function setSugMode(id){ SUG.mode = id; render(); }
function setSugMinutes(m){ SUG.minutes = m; render(); }
function setSugSort(by){ SUG.sortBy = by; render(); }
function clearOrigin(){ SUG.origin = null; render(); }

function useCurrentLocation(){
  if(!navigator.geolocation){ alert('この端末では位置情報が使えません'); return; }
  toast('現在地を取得中…');
  navigator.geolocation.getCurrentPosition(
    pos => {
      SUG.origin = { lat: pos.coords.latitude, lng: pos.coords.longitude, label: '現在地' };
      render(); toast('現在地を取得しました');
    },
    err => { alert('現在地を取得できませんでした: ' + err.message); },
    { timeout: 10000 }
  );
}

async function geocodeOriginFromText(){
  const text = (($('#sug-origin-text')||{}).value || '').trim();
  if(!text){ alert('出発地点を入力してください'); return; }
  if(!DB.settings.apiKey){ alert('設定タブでAPIキーを入れてください'); return; }
  if(quotaLeft() <= 0){ alert('本日のAPI取得上限に達しました'); return; }
  try{
    const places = await searchPlace(text, '');
    save();
    if(!places.length){ alert('見つかりませんでした'); return; }
    const np = normPlace(places[0]);
    if(np.lat == null){ alert('座標を取得できませんでした'); return; }
    SUG.origin = { lat: np.lat, lng: np.lng, label: np.addr || np.name || text };
    toast('出発地点を設定しました');
    render();
  }catch(e){ save(); alert(apiErrorHint(e)); }
}

async function runSuggest(){
  if(!SUG.origin){ alert('出発地点を設定してください'); return; }
  if(!DB.settings.apiKey){ alert('設定タブでAPIキーを入れてください'); return; }
  if(quotaLeft() <= 0){ alert('本日のAPI取得上限に達しました'); return; }

  const pool = DB.spots.filter(sp => !SUG.moods.length || sp.moods.some(m => SUG.moods.includes(m)));
  const withLoc = pool.filter(sp => sp.lat != null);
  SUG.excluded = pool.length - withLoc.length;

  /* Routes APIを叩く前に、直線距離からの概算で明らかに遠い候補を除く
     （余裕を持たせた速度×1.3倍で足切り。APIの消費を抑えるためで、精度は求めない） */
  const mode = routeModeOf(SUG.mode);
  const maxDistKm = (SUG.minutes/60) * mode.prefilterKmh * 1.3;
  const rough = withLoc.filter(sp => {
    const d = haversine(SUG.origin, sp);
    return d != null && (d/1000) <= maxDistKm;
  });

  if(!rough.length){ SUG.results = []; render(); return; }

  SUG.busy = true; render();
  try{
    const minutesArr = await computeTravelMinutes(SUG.origin, rough, SUG.mode);
    save();
    const results = [];
    rough.forEach((sp, i) => {
      const r = minutesArr[i];
      if(r && r.minutes <= SUG.minutes) results.push({ spot: sp, minutes: r.minutes, meters: r.meters });
    });
    SUG.results = results;
  }catch(e){
    save();
    alert(apiErrorHint(e));
    SUG.results = null;
  }
  SUG.busy = false;
  render();
}

function sortedResults(){
  const list = (SUG.results || []).slice();
  if(SUG.sortBy === 'time') list.sort((a,b) => a.minutes - b.minutes);
  else list.sort((a,b) => b.spot.priority - a.spot.priority || a.minutes - b.minutes);
  return list;
}

function suggestHTML(){
  return `
    <div class="pad">
      <h2>行き先を提案</h2>

      <label class="lbl">気分タグ<span class="mini muted">（空なら全件対象）</span></label>
      <div class="chips mood-row">${moodChipsHTML(['heal','wild'])}</div>
      <div class="chips mood-row mt-s">${moodChipsHTML(['scenic','gourmet','hidden'])}</div>

      <label class="lbl mt">出発地点</label>
      <div class="row gap">
        <button class="btn ${SUG.origin && SUG.origin.label === '現在地' ? 'active' : ''}" onclick="useCurrentLocation()" title="現在地を使う">📍</button>
        <input id="sug-origin-text" class="fld grow" type="text" placeholder="地名・駅名・住所など"
               value="${SUG.origin && SUG.origin.label !== '現在地' ? esc(SUG.origin.label) : ''}">
        <button class="btn" onclick="geocodeOriginFromText()">設定</button>
        ${SUG.origin ? `<button class="btn" onclick="clearOrigin()" title="クリア">✕</button>` : ''}
      </div>
      ${SUG.origin ? `<p class="mini muted mt-s">📍 ${esc(SUG.origin.label)} を使用中</p>` : ''}

      <label class="lbl mt">移動手段</label>
      <div class="chips">
        ${ROUTE_MODES.map(m => `
          <button class="chip ${SUG.mode===m.id?'on':''}" onclick="setSugMode('${m.id}')">${m.emoji} ${esc(m.label)}</button>`).join('')}
      </div>

      <label class="lbl mt">使える時間</label>
      <div class="chips">
        ${TIME_OPTIONS.map(t => `
          <button class="chip ${SUG.minutes===t.minutes?'on':''}" onclick="setSugMinutes(${t.minutes})">${esc(t.label)}</button>`).join('')}
      </div>

      <button class="pri mt grow" onclick="runSuggest()" ${SUG.busy?'disabled':''}>
        ${SUG.busy ? '検索中…' : '提案する'}
      </button>

      ${suggestResultsHTML()}
      ${planPanelHTML()}
      ${gourmetPanelHTML()}
    </div>`;
}

function suggestResultsHTML(){
  if(SUG.results == null) return '';
  const list = sortedResults();
  return `
    <div class="mt">
      <div class="row between">
        <h3>候補 ${list.length}件</h3>
      </div>
      <div class="chips mt-s">
        <button class="chip ${SUG.sortBy==='priority'?'on':''}" onclick="setSugSort('priority')">行きたい順</button>
        <button class="chip ${SUG.sortBy==='time'?'on':''}" onclick="setSugSort('time')">近い順</button>
      </div>
      ${SUG.excluded ? `<p class="mini muted mt-s">位置情報未取得のため ${SUG.excluded}件を対象外にしました</p>` : ''}
      ${!list.length ? `<p class="mini muted mt-s">条件に合う場所が見つかりませんでした。時間を増やすか、気分タグを変えてみてください。</p>` : ''}
      <div class="cards mt-s">
        ${list.map(suggestCardHTML).join('')}
      </div>
    </div>`;
}

function planPanelHTML(){
  if(!PLAN.items.length) return '';
  const items = PLAN.items.map(id => spotOf(id)).filter(Boolean);
  const hasLatLng = items.filter(sp => sp.lat != null).length;
  const willRoute = (SUG.origin ? 1 : 0) + hasLatLng >= 2;
  return `
    <div class="note mt">
      <h3>📋 本日のリスト(${items.length}件)</h3>
      <div class="cards mt-s">
        ${items.map((sp,i) => `
          <div class="card">
            <div class="row between">
              <h3>${i+1}. ${esc(sp.name) || '(名称未設定)'}</h3>
              <span class="stars">${starsHTML(sp.priority)}</span>
            </div>
            <p class="mini">${esc(sp.addr || '')}</p>
            <div class="row gap mt-s">
              <button class="btn" onclick="movePlanItem('${sp.id}',-1)" ${i===0?'disabled':''}>▲</button>
              <button class="btn" onclick="movePlanItem('${sp.id}',1)" ${i===items.length-1?'disabled':''}>▼</button>
              <button class="btn danger" onclick="removePlanItem('${sp.id}')">外す</button>
            </div>
          </div>`).join('')}
      </div>
      <button class="pri mt-s grow" onclick="searchGourmetForPlan()" ${GOURMET.busy?'disabled':''}>
        ${GOURMET.busy ? 'ルート取得中…' : (willRoute ? '🍴 ルート沿いでグルメを探す' : '🍴 周辺でグルメを探す')}
      </button>
      <p class="mini muted mt-s">
        ${willRoute
          ? '出発地点から各地点へ実際に移動する道筋（ルート）沿いにあるお店を探します。'
          : '出発地点が未設定、または地点が1件のみのため、その地点の周辺（半径）で探します。'}
      </p>
    </div>`;
}

function suggestCardHTML(r){
  const sp = r.spot;
  const moods = sp.moods.map(id => moodOf(id)).filter(Boolean)
    .map(m => `<span class="chip mini-chip">${m.emoji} ${esc(m.label)}</span>`).join('');
  const ml = mapLink(sp);
  return `
    <div class="card">
      <div class="row between">
        <h3>${esc(sp.name) || '(名称未設定)'}</h3>
        <span class="stars">${starsHTML(sp.priority)}</span>
      </div>
      <p class="mini">${esc(sp.addr || sp.typeJa || '')}</p>
      <p class="mini mt-s">${routeModeOf(SUG.mode).emoji} 約${r.minutes}分${r.meters!=null ? `・${(r.meters/1000).toFixed(1)}km` : ''}</p>
      ${moods ? `<div class="chips mt-s">${moods}</div>` : ''}
      ${mapEmbedHTML(sp.lat, sp.lng, sp.placeId)}
      <div class="row gap mt-s">
        ${ml ? `<a class="btn" href="${esc(ml)}" target="_blank" rel="noopener">地図</a>` : ''}
        <button class="btn" onclick="openEdit('${sp.id}')">編集</button>
        <button class="btn" onclick="searchGourmetAround('${sp.id}')">🍴 グルメを探す</button>
        <button class="chip ${isInPlan(sp.id)?'on':''}" onclick="togglePlanItem('${sp.id}')">
          ${isInPlan(sp.id) ? '✓ リストに追加済み' : '+ リストに追加'}
        </button>
      </div>
    </div>`;
}
