/* ============================================================
   6. タベタン連携（③ 道中グルメ）

   読み込み済みのタベタンのお店データから近いお店を探す。
   ①のスポットデータとは一切関係ない、独立した機能。
   2つの探し方がある:
     ・radius（周辺）: 候補1件の「グルメを探す」。目的地の周り半径◯km
     ・route（ルート沿い）: 「本日のリスト」の「グルメを探す」。
       出発地点→地点1→地点2…とつないだ実際の移動ルート（線）の
       近く（◯km以内）にあるお店を探す。Routes APIで経路の形を取得し、
       そこからの距離で判定する。
   ------------------------------------------------------------ */
let GOURMET = {
  mode: 'radius',       // 'radius' | 'route'
  centers: [],          // radius用: [{ lat, lng, label }, ...]
  routePoints: null,    // route用: [{ lat, lng }, ...]（ルートの線）
  radiusKm: 1,          // radius時は半径、route時は「ルートからの判定幅」
  results: null,
  busy: false,
  genreFilter: [],       // 選択中のタベタンジャンルid（空＝絞り込みなし）
  minRating: 0,          // タベタンのMy評価でのしぼり込み（0＝絞り込みなし）
};

function toggleGourmetGenre(id){
  const i = GOURMET.genreFilter.indexOf(id);
  if(i >= 0) GOURMET.genreFilter.splice(i, 1); else GOURMET.genreFilter.push(id);
  render();
}

const GOURMET_RATING_OPTIONS = [
  { val:0, label:'すべて' },
  { val:3, label:'★3以上' },
  { val:4, label:'★4以上' },
  { val:5, label:'★5' },
];
function setGourmetMinRating(n){ GOURMET.minRating = num(n); render(); }

/** 候補1件ぶんの「グルメを探す」（目的地の周辺・半径検索） */
function searchGourmetAround(spotId){
  const sp = spotOf(spotId);
  if(!sp || sp.lat == null) return;
  GOURMET.mode = 'radius';
  GOURMET.centers = [{ lat: sp.lat, lng: sp.lng, label: sp.name }];
  GOURMET.routePoints = null;
  runGourmetSearch();
}

/** 「本日のリスト」に入っている地点すべてで探す（ルート沿い検索）
    出発地点が設定されていれば 出発地点→地点1→地点2… の順でつなぐ。
    地点が1件しかなく、ルートが組めない場合は、その地点の周辺（半径）で代用する */
async function searchGourmetForPlan(){
  const stops = PLAN.items
    .map(id => spotOf(id))
    .filter(sp => sp && sp.lat != null)
    .map(sp => ({ lat: sp.lat, lng: sp.lng, label: sp.name }));
  if(!stops.length){ alert('リストに位置情報のある地点がありません'); return; }

  const points = SUG.origin ? [SUG.origin, ...stops] : stops;
  GOURMET.centers = stops;

  if(points.length < 2){
    // 2点に満たずルートが組めないので、周辺（半径）検索にフォールバック
    GOURMET.mode = 'radius';
    GOURMET.routePoints = null;
    runGourmetSearch();
    return;
  }

  if(GOURMET.mode !== 'route') GOURMET.radiusKm = 0.5;   // ルート沿い検索の推奨初期値
  GOURMET.mode = 'route';
  GOURMET.busy = true;
  render();
  try{
    GOURMET.routePoints = await computeMultiLegRoutePoints(points, SUG.mode || 'DRIVE');
    save();
    runGourmetSearchRoute();
  }catch(e){
    alert('ルートの取得に失敗しました: ' + apiErrorHint(e));
    save();
  }finally{
    GOURMET.busy = false;
    render();
  }
}

function setGourmetRadius(km){
  GOURMET.radiusKm = Math.max(0.05, num(km));
  if(GOURMET.mode === 'route') runGourmetSearchRoute();
  else runGourmetSearch();
}

/** スライダーで選べる刻み（km）。500m・1km・3kmなど、体感で分かりやすい単位だけに絞っている */
const GOURMET_RADIUS_STEPS = [0.3, 0.5, 1, 2, 3, 5, 10];

function formatRadiusKm(km){
  return km < 1 ? `${Math.round(km * 1000)}m` : `${km}km`;
}

/** 現在のradiusKmに一番近い刻みのインデックスを返す（保存値が刻み外でもスライダー位置を出せるように） */
function gourmetRadiusStepIndex(km){
  let bestI = 0, bestDiff = Infinity;
  GOURMET_RADIUS_STEPS.forEach((v, i) => {
    const diff = Math.abs(v - km);
    if(diff < bestDiff){ bestDiff = diff; bestI = i; }
  });
  return bestI;
}

function setGourmetRadiusStep(idx){
  setGourmetRadius(GOURMET_RADIUS_STEPS[num(idx)] ?? GOURMET.radiusKm);
}

function closeGourmet(){
  GOURMET.centers = []; GOURMET.routePoints = null; GOURMET.results = null; GOURMET.mode = 'radius';
  GOURMET.genreFilter = []; GOURMET.minRating = 0;
  render();
}

function scrollToGourmetPanel(){
  const panel = document.getElementById('gourmet-panel');
  if(panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** 周辺（半径）検索：候補地点ごとの直線距離で判定 */
function runGourmetSearch(){
  const list = [];
  for(const sh of DB.tabetan.shops){
    let best = null;
    for(const c of GOURMET.centers){
      const m = haversine(c, sh);
      if(m != null && (best == null || m < best.meters)) best = { meters: m, near: c.label };
    }
    if(best && best.meters/1000 <= GOURMET.radiusKm) list.push({ shop: sh, meters: best.meters, near: best.near });
  }
  list.sort((a,b) => {
    const ra = num(a.shop.myRate) || num(a.shop.gRating) || 0;
    const rb = num(b.shop.myRate) || num(b.shop.gRating) || 0;
    return rb - ra || a.meters - b.meters;
  });
  GOURMET.results = list;
  render();
  scrollToGourmetPanel();
}

/** ルート沿い検索：ルートの線からの距離で判定 */
function runGourmetSearchRoute(){
  const list = [];
  for(const sh of DB.tabetan.shops){
    if(sh.lat == null || sh.lng == null) continue;
    const m = distanceToPathMeters(sh, GOURMET.routePoints);
    if(m != null && m/1000 <= GOURMET.radiusKm) list.push({ shop: sh, meters: m, near: '' });
  }
  list.sort((a,b) => {
    const ra = num(a.shop.myRate) || num(a.shop.gRating) || 0;
    const rb = num(b.shop.myRate) || num(b.shop.gRating) || 0;
    return rb - ra || a.meters - b.meters;
  });
  GOURMET.results = list;
  render();
  scrollToGourmetPanel();
}

function gourmetPanelHTML(){
  if(GOURMET.busy){
    return `<div class="note note-gourmet mt" id="gourmet-panel"><p class="mini muted">ルートを取得中…</p></div>`;
  }
  if(!GOURMET.centers.length) return '';
  const all = GOURMET.results || [];
  const list = all
    .filter(x => !GOURMET.genreFilter.length || (x.shop.genres || []).some(g => GOURMET.genreFilter.includes(g)))
    .filter(x => !GOURMET.minRating || num(x.shop.myRate) >= GOURMET.minRating);
  const isRoute = GOURMET.mode === 'route';
  const title = isRoute
    ? `🍴 本日のルート沿いのグルメ`
    : (GOURMET.centers.length === 1
        ? `🍴 ${esc(GOURMET.centers[0].label)} 周辺のグルメ`
        : `🍴 本日のリスト(${GOURMET.centers.length}地点)周辺のグルメ`);
  return `
    <div class="note note-gourmet mt" id="gourmet-panel">
      <div class="row between">
        <h3>${title}</h3>
        <button class="btn" onclick="closeGourmet()">閉じる</button>
      </div>
      ${isRoute ? `<p class="mini muted mt-s">移動ルートの線から下の幅(km)以内にあるお店を表示しています。</p>` : ''}
      ${tabetanFreshnessHTML()}
      <div class="row gap mt-s">
        <label class="mini">${isRoute ? 'ルートからの判定幅' : '半径'}</label>
        <input class="radius-slider" type="range" min="0" max="${GOURMET_RADIUS_STEPS.length - 1}" step="1"
               value="${gourmetRadiusStepIndex(GOURMET.radiusKm)}" oninput="setGourmetRadiusStep(this.value)">
        <span class="mini radius-slider-val">${formatRadiusKm(GOURMET.radiusKm)}</span>
      </div>
      ${gourmetGenreChipsHTML()}
      ${gourmetRatingChipsHTML()}
      ${!DB.tabetan.shops.length
        ? `<p class="mini muted mt-s">タベタンのデータが読み込まれていません。設定タブから読み込んでください。</p>`
        : !all.length
          ? `<p class="mini muted mt-s">${isRoute ? '判定幅' : '半径'}内にお店が見つかりませんでした。数値を広げてみてください。</p>`
          : !list.length
            ? `<p class="mini muted mt-s">選択した条件に合うお店はありませんでした。</p>`
            : ''}
      <div class="cards mt-s">
        ${list.map(gourmetCardHTML).join('')}
      </div>
    </div>`;
}

/** ジャンル絞り込みチップ。半径を変えるたびに選択肢が出たり消えたりして分かりにくかったため、
    現在の検索結果に限らず、タベタンに登録済みの全ジャンルを常に表示する */
function gourmetGenreChipsHTML(){
  const genres = DB.tabetan.genres;
  if(!genres.length) return '';
  return `
    <div class="chips mt-s">
      ${genres.map(g => `
        <button class="chip ${GOURMET.genreFilter.includes(g.id)?'on':''}" onclick="toggleGourmetGenre('${g.id}')">
          ${g.icon || ''} ${esc(g.label)}
        </button>`).join('')}
    </div>`;
}

/** タベタンのMy評価（お店ごとに自分でつけた評価）での絞り込みチップ */
function gourmetRatingChipsHTML(){
  return `
    <label class="mini muted mt-s" style="display:block">My評価でしぼり込み</label>
    <div class="chips mt-s">
      ${GOURMET_RATING_OPTIONS.map(o => `
        <button class="chip ${GOURMET.minRating===o.val?'on':''}" onclick="setGourmetMinRating(${o.val})">
          ${esc(o.label)}
        </button>`).join('')}
    </div>`;
}

function gourmetCardHTML(x){
  const sh = x.shop;
  const genres = (sh.genres || []).map(id => {
    const g = DB.tabetan.genres.find(gg => gg.id === id);
    return g ? `${g.icon || ''} ${esc(g.label)}` : '';
  }).filter(Boolean).join(' ');
  const rate = num(sh.myRate) || num(sh.gRating) || 0;
  const ml = mapLink(sh);
  const isRoute = GOURMET.mode === 'route';
  const nearLabel = !isRoute && GOURMET.centers.length > 1 ? `${esc(x.near)}から ` : '';
  const distLabel = isRoute ? `ルートから${(x.meters/1000).toFixed(1)}km` : `${nearLabel}${(x.meters/1000).toFixed(1)}km`;
  return `
    <div class="card">
      <div class="row between">
        <h3>${esc(sh.name) || '(名称未設定)'}</h3>
        ${rate ? `<span class="mini">★${rate.toFixed(1)}</span>` : ''}
      </div>
      <p class="mini">${esc(sh.addr || '')}</p>
      <p class="mini mt-s">${genres}${genres?' ・ ':''}${distLabel}</p>
      ${mapEmbedHTML(sh.lat, sh.lng, sh.placeId)}
      <div class="row gap mt-s">
        ${ml ? `<a class="btn" href="${esc(ml)}" target="_blank" rel="noopener">地図</a>` : ''}
        ${sh.tabelog ? `<a class="btn" href="${esc(sh.tabelog)}" target="_blank" rel="noopener">食べログ</a>` : ''}
      </div>
    </div>`;
}
