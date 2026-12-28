/* ============================================================
   5. 画面
   ============================================================ */
let TAB = 'list';
let SEL = { filterMoods: [], search: '', visitFilter: 'all' };   // visitFilter: 'all' | 'todo' | 'done'
let FORM = null;         // 登録・編集中の下書き（スポット1件分）
let FORM_CANDS = null;   // 候補が複数出たときの一覧

const NAV = [['suggest','検索','🧭'],['list','一覧','📍'],['add','追加','＋'],['settings','設定','⚙']];

function render(){
  const info = $('#hdr-info');
  if(info) info.textContent = `登録 ${DB.spots.length} 件 ・ 本日のAPI使用 ${DB.settings.usage.n}/${DB.settings.dailyLimit}`;
  $('#nav').innerHTML = navHTML();
  const view = $('#view');
  if(TAB === 'add'){
    if(!FORM) FORM = SHARE_DRAFT ? draftFromShare() : newSpot();
    view.innerHTML = addFormHTML();
  }else if(TAB === 'suggest'){
    view.innerHTML = suggestHTML();
  }else if(TAB === 'settings'){
    view.innerHTML = settingsHTML();
  }else{
    TAB = 'list';
    view.innerHTML = listHTML();
  }
}

function draftFromShare(){
  const d = SHARE_DRAFT; SHARE_DRAFT = null;
  return newSpot({
    name: d.name, memo: d.hint, srcUrl: d.srcUrl,
    lat: d.lat, lng: d.lng, placeId: d.placeId,
    status: d.lat != null ? 'ok' : 'manual',
    sourceType: 'SNS',
  });
}

function goTab(t){
  if(t === 'add'){ openAdd(); return; }
  TAB = t; FORM = null; FORM_CANDS = null; render();
}

function navHTML(){
  return NAV.map(([t,label,icon]) => `
    <button class="navbtn ${t==='add'?'navbtn-add':''} ${TAB===t?'active':''}" onclick="goTab('${t}')">
      <span class="navicon">${icon}</span><span class="navlabel">${label}</span>
    </button>`).join('');
}

/* ------------------------------------------------------------
   一覧
   ------------------------------------------------------------ */
function listHTML(){
  return `
    <div class="pad">
      <input id="spot-search" class="fld" type="text" placeholder="名前・住所・メモで検索"
             value="${esc(SEL.search)}" oninput="filterSpots(this.value)">
      <div class="chips mt">
        <button class="chip ${SEL.visitFilter==='all'?'on':''}" onclick="setVisitFilter('all')">すべて</button>
        <button class="chip ${SEL.visitFilter==='todo'?'on':''}" onclick="setVisitFilter('todo')">📍 行きたい</button>
        <button class="chip ${SEL.visitFilter==='done'?'on':''}" onclick="setVisitFilter('done')">✅ 行った</button>
      </div>
      <div class="chips mt-s">
        ${MOODS.map(m => `
          <button class="chip ${SEL.filterMoods.includes(m.id)?'on':''}" onclick="toggleFilterMood('${m.id}')">
            ${m.emoji} ${esc(m.label)}
          </button>`).join('')}
      </div>
    </div>
    <div id="spot-list">${spotListHTML()}</div>`;
}

function filterSpots(v){ SEL.search = v; const el = $('#spot-list'); if(el) el.innerHTML = spotListHTML(); }
function toggleFilterMood(id){
  const i = SEL.filterMoods.indexOf(id);
  if(i >= 0) SEL.filterMoods.splice(i,1); else SEL.filterMoods.push(id);
  render();
}
function setVisitFilter(v){ SEL.visitFilter = v; render(); }

function visibleSpots(){
  const q = normName(SEL.search);
  return DB.spots
    .filter(sp => !SEL.filterMoods.length || sp.moods.some(m => SEL.filterMoods.includes(m)))
    .filter(sp => SEL.visitFilter === 'all' || (SEL.visitFilter === 'done' ? sp.visited : !sp.visited))
    .filter(sp => !q || normName(sp.name+sp.addr+sp.memo).includes(q))
    .sort((a,b) => b.priority - a.priority || b.createdAt.localeCompare(a.createdAt));
}

function spotListHTML(){
  const list = visibleSpots();
  if(!list.length) return `<p class="pad mini muted">まだ登録がありません。「追加」から行きたい場所を登録してみましょう。</p>`;
  return `<div class="pad cards">${list.map(spotCardHTML).join('')}</div>`;
}

const mapLink = sp => sp.mapsUri || (sp.lat != null ? `https://www.google.com/maps/search/?api=1&query=${sp.lat},${sp.lng}` : '');

function spotCardHTML(sp){
  const moods = sp.moods.map(id => moodOf(id)).filter(Boolean)
    .map(m => `<span class="chip mini-chip">${m.emoji} ${esc(m.label)}</span>`).join('');
  const loc = sp.lat != null
    ? esc(sp.addr || sp.typeJa || '位置情報あり')
    : '<span class="muted">位置情報未取得</span>';
  const ml = mapLink(sp);
  return `
    <div class="card">
      <div class="row between">
        <h3>${esc(sp.name) || '(名称未設定)'}</h3>
        <span class="stars">${starsHTML(sp.priority)}</span>
      </div>
      <p class="mini">${loc}</p>
      ${moods ? `<div class="chips mt-s">${moods}</div>` : ''}
      <p class="mini muted mt-s">${esc(sp.sourceType)}${sp.memo ? ' ・ ' + esc(sp.memo) : ''}</p>
      ${mapEmbedHTML(sp.lat, sp.lng, sp.placeId)}
      ${visitHTML(sp)}
      <div class="row gap mt-s">
        ${ml ? `<a class="btn" href="${esc(ml)}" target="_blank" rel="noopener">地図</a>` : ''}
        <button class="btn" onclick="openEdit('${sp.id}')">編集</button>
        <button class="btn danger" onclick="deleteSpot('${sp.id}')">削除</button>
      </div>
    </div>`;
}

/** 「行きたい／行った」の訪問記録。①の登録データ(①)とは別の、②の訪問ステータス */
function visitHTML(sp){
  if(!sp.visited){
    return `
      <div class="row gap mt-s">
        <button class="chip" onclick="toggleVisited('${sp.id}')">📍 行きたい（タップで「行った」にする）</button>
      </div>`;
  }
  return `
    <div class="note mt-s">
      <div class="row between">
        <span class="chip on">✅ 行った</span>
        <button class="btn" onclick="toggleVisited('${sp.id}')">「行きたい」に戻す</button>
      </div>
      <div class="row gap mt-s">
        <label class="mini">訪問日</label>
        <input class="fld" type="date" value="${esc(sp.visitedAt)}" onchange="setVisitDate('${sp.id}', this.value)">
      </div>
      <div class="stars mt-s">
        ${[1,2,3,4,5].map(i => `<span class="${i<=sp.visitRating?'star on':'star'}" onclick="setVisitRating('${sp.id}', ${i})">★</span>`).join('')}
      </div>
      <textarea class="fld mt-s" rows="2" placeholder="感想メモ"
                onchange="setVisitMemo('${sp.id}', this.value)">${esc(sp.visitMemo)}</textarea>
    </div>`;
}

function toggleVisited(id){
  const sp = spotOf(id); if(!sp) return;
  sp.visited = !sp.visited;
  if(sp.visited && !sp.visitedAt) sp.visitedAt = today();
  putSpot(sp); save(); render();
}
function setVisitDate(id, v){
  const sp = spotOf(id); if(!sp) return;
  sp.visitedAt = v; putSpot(sp); save();
}
function setVisitRating(id, n){
  const sp = spotOf(id); if(!sp) return;
  sp.visitRating = num(n); putSpot(sp); save(); render();
}
function setVisitMemo(id, v){
  const sp = spotOf(id); if(!sp) return;
  sp.visitMemo = v; putSpot(sp); save();
}

function starsHTML(n){
  return [1,2,3,4,5].map(i => `<span class="${i<=n?'star on':'star'}">★</span>`).join('');
}

function deleteSpot(id){
  if(!confirm('この場所を削除しますか？')) return;
  delSpot(id); save(); render(); toast('削除しました');
}

/* ------------------------------------------------------------
   登録・編集フォーム
   ------------------------------------------------------------ */
function openAdd(){ FORM = SHARE_DRAFT ? draftFromShare() : newSpot(); FORM_CANDS = null; TAB = 'add'; render(); }
function openEdit(id){
  const sp = spotOf(id); if(!sp) return;
  FORM = JSON.parse(JSON.stringify(sp)); FORM_CANDS = null; TAB = 'add'; render();
}
function cancelForm(){ FORM = null; FORM_CANDS = null; TAB = 'list'; render(); }

function addFormHTML(){
  const sp = FORM;
  const isEdit = !!spotOf(sp.id);
  return `
    <div class="pad">
      <h2>${isEdit ? '場所を編集' : '行きたい場所を登録'}</h2>

      <label class="lbl">名称</label>
      <div class="row gap">
        <input id="f-name" class="fld grow" type="text" value="${esc(sp.name)}" placeholder="店名・スポット名">
      </div>
      <input id="f-hint" class="fld mt-s" type="text" placeholder="エリアや駅名など（検索の手がかり・任意）">
      <div class="row gap mt-s">
        <button class="btn" onclick="searchFormPlace()">候補を検索</button>
        <span class="mini muted">Google Places APIで座標・住所を自動取得します</span>
      </div>

      ${FORM_CANDS && FORM_CANDS.length ? candidatesHTML(FORM_CANDS) : ''}
      ${!FORM_CANDS && sp.lat != null ? `
        <div class="row between mt-s">
          <p class="mini">📍 ${esc(sp.addr || sp.typeJa || '')}</p>
          <button class="btn" onclick="saveForm()">保存</button>
        </div>` : ''}
      ${!FORM_CANDS && sp.status === 'failed' ? `<p class="mini ng mt-s">見つかりませんでした。名称を変えて再検索するか、位置情報なしで登録できます。</p>` : ''}

      <label class="lbl mt">出典</label>
      <select id="f-source" class="fld">
        ${SOURCES.map(s => `<option value="${esc(s)}" ${sp.sourceType===s?'selected':''}>${esc(s)}</option>`).join('')}
      </select>

      <label class="lbl mt">メモ<span class="mini muted">（誰が紹介していたか、URLなど・任意）</span></label>
      <textarea id="f-memo" class="fld" rows="2" placeholder="例: @xxx が紹介してた／6月号の記事">${esc(sp.memo)}</textarea>

      <label class="lbl mt">画像URL<span class="mini muted">（任意）</span></label>
      <input id="f-image" class="fld" type="text" value="${esc(sp.imageUrl)}" placeholder="https://...">

      <label class="lbl mt">気分タグ<span class="mini muted">（複数選択可）</span></label>
      <div class="chips">
        ${MOODS.map(m => `
          <button class="chip ${sp.moods.includes(m.id)?'on':''}" onclick="toggleMood('${m.id}')">
            ${m.emoji} ${esc(m.label)}
          </button>`).join('')}
      </div>

      <label class="lbl mt">行きたい度</label>
      <div class="stars big" id="f-priority">
        ${[1,2,3,4,5].map(i => `<span class="${i<=sp.priority?'star on':'star'}" onclick="setPriority(${i})">★</span>`).join('')}
      </div>

      <div class="row gap mt">
        <button class="pri grow" onclick="saveForm()">保存</button>
        <button class="btn" onclick="cancelForm()">キャンセル</button>
      </div>
    </div>`;
}

function candidatesHTML(cands){
  return `
    <div class="note mt-s">
      <p class="mini">候補が複数あります。正しいものを選んでください。</p>
      ${cands.map((c,i) => `
        <div class="cand-row">
          <button class="cand" onclick="chooseFormCand(${i})">
            <b>${esc(c.name)}</b><br><span class="mini muted">${esc(c.addr)}</span>
          </button>
          <button class="btn" onclick="chooseFormCandAndSave(${i})">保存</button>
        </div>`).join('')}
      <button class="btn mt-s" onclick="clearFormCands()">どれでもない（位置情報なしで登録）</button>
    </div>`;
}

async function searchFormPlace(){
  const name = (($('#f-name')||{}).value || '').trim();
  if(!name){ alert('名称を入れてください'); return; }
  FORM.name = name;
  if(!DB.settings.apiKey){ alert('設定タブでAPIキーを入れてください'); return; }
  if(quotaLeft() <= 0){ alert('本日のAPI取得上限に達しました'); return; }
  const hint = (($('#f-hint')||{}).value || '').trim();
  try{
    const places = await searchPlace(name, hint);
    save();
    if(!places.length){ FORM.status = 'failed'; FORM_CANDS = null; toast('見つかりませんでした'); render(); return; }
    const { pick, cands } = pickCandidate(name, places);
    if(pick){ applyPlaceToSpot(FORM, pick); FORM_CANDS = null; toast('位置情報を取得しました'); }
    else{ FORM.status = 'ambiguous'; FORM_CANDS = cands; }
  }catch(e){
    save();
    alert(apiErrorHint(e));
  }
  render();
}

function chooseFormCand(i){
  const c = FORM_CANDS && FORM_CANDS[num(i)]; if(!c) return;
  applyPlaceToSpot(FORM, c); FORM_CANDS = null;
  render(); toast('確定しました');
}
function clearFormCands(){ FORM_CANDS = null; FORM.status = 'manual'; render(); }

/** 候補を選ぶと同時に、名称・出典・メモなど残りの入力内容ごと保存する */
function chooseFormCandAndSave(i){
  const c = FORM_CANDS && FORM_CANDS[num(i)]; if(!c) return;
  applyPlaceToSpot(FORM, c); FORM_CANDS = null;
  saveForm();
}

function toggleMood(id){
  const i = FORM.moods.indexOf(id);
  if(i >= 0) FORM.moods.splice(i,1); else FORM.moods.push(id);
  render();
}
function setPriority(n){ FORM.priority = num(n); render(); }

function saveForm(){
  FORM.name = (($('#f-name')||{}).value || '').trim();
  if(!FORM.name){ alert('名称を入れてください'); return; }
  FORM.sourceType = ($('#f-source')||{}).value || 'SNS';
  FORM.memo = (($('#f-memo')||{}).value || '').trim();
  FORM.imageUrl = (($('#f-image')||{}).value || '').trim();
  const isNew = !DB.spots.some(x => x.id === FORM.id);
  putSpot(FORM);
  FORM = null; FORM_CANDS = null; TAB = 'list';
  save(); render();
  toast('登録しました');
  if(isNew) maybeNudgeBackup();
}

/* ------------------------------------------------------------
   設定
   ------------------------------------------------------------ */
function settingsHTML(){
  const s = DB.settings;
  return `
    <div class="pad">
      <h2>設定</h2>

      <label class="lbl">Google Places API キー</label>
      <input id="api-key" class="fld" type="text" value="${esc(s.apiKey)}" placeholder="タベタンと同じキーを使い回せます">
      <div class="row gap mt-s">
        <button class="btn" onclick="saveApiKey()">保存</button>
        <button class="btn" onclick="testApiKey()">接続テスト</button>
        <span id="api-test" class="mini"></span>
      </div>
      <p class="mini muted mt-s">
        場所の検索（Places API）は月5,000回ほど、行き先の提案で使う移動時間の計算
        （Routes API）は月10,000件ほど無料（2026年12月時点、いずれもGoogle側の無料枠）。
        どちらも Google Cloud Console で有効化し、このキーの「APIの制限」に
        <b>Places API (New)</b> と <b>Routes API</b> の両方を許可してください。
        タベタンと同じキーを使う場合、Places APIの呼び出し回数は両アプリで合算されます。
      </p>
      <p class="mini muted mt-s">
        各カードに出る簡易地図には、別の <b>Maps Embed API</b> を使います。
        無料で回数制限もありませんが、Google Cloud Console で個別に有効化し、
        このキーの「APIの制限」に <b>Maps Embed API</b> も追加してください。
        有効化していない間は、地図の部分は表示されません。
      </p>

      <label class="lbl mt">1日の取得上限（自主制限・Places/Routes合算）</label>
      <div class="row gap">
        <input id="daily-limit" class="fld" type="number" min="1" value="${num(s.dailyLimit)}">
        <button class="btn" onclick="saveDailyLimit()">保存</button>
      </div>
      <p class="mini muted mt-s">本日の使用: ${num(s.usage.n)} / ${num(s.dailyLimit)} 回</p>

      <label class="lbl mt">バックアップ</label>
      <div class="row gap">
        <button class="btn" onclick="exportJSON()">書き出す</button>
        <label class="btn file">
          読み込む<input type="file" accept="application/json" onchange="importJSON(this)" hidden>
        </label>
      </div>
      <p class="mini muted mt-s">書き出したJSONはタベタンとの連携にも使う想定です（APIキーは含みません）。</p>

      <label class="lbl mt">タベタン連携</label>
      <p class="mini muted">
        タベタンの設定タブで書き出した「バックアップ」JSONを読み込むと、
        提案画面の各候補から周辺のおすすめグルメを探せます（①のデータとは独立しています）。
      </p>
      <div class="row gap">
        <label class="btn file">
          読み込む<input type="file" accept="application/json" onchange="importTabetanJSON(this)" hidden>
        </label>
        ${DB.tabetan.shops.length ? `<button class="btn danger" onclick="clearTabetanData()">消す</button>` : ''}
      </div>
      <p class="mini muted mt-s">
        ${DB.tabetan.shops.length ? `読み込み済み: ${DB.tabetan.shops.length}件` : '未読み込み'}
      </p>
      ${tabetanFreshnessHTML()}

      <label class="lbl mt">初期化</label>
      <button class="btn danger" onclick="resetAll()">すべて削除する</button>
    </div>`;
}

function saveApiKey(){ DB.settings.apiKey = (($('#api-key')||{}).value || '').trim(); save(); toast('保存しました'); }
function saveDailyLimit(){ DB.settings.dailyLimit = Math.max(1, num(($('#daily-limit')||{}).value)); save(); toast('保存しました'); }
