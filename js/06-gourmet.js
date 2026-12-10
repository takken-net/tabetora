/* ============================================================
   6. タベタン連携（③ 道中グルメ）

   提案結果の目的地（1件、または「本日のリスト」の複数件）を中心に、
   読み込み済みのタベタンのお店データから近いお店を探す。
   ①のスポットデータとは一切関係ない、独立した機能。

   いまは各地点「周辺（半径◯km）」で探す簡易版。
   地点間の移動ルート沿いでの検索は、Routes APIの経路（ポリライン）を
   解析する実装が別途必要なため、将来の拡張として見送っている。
   ------------------------------------------------------------ */
let GOURMET = {
  centers: [],         // [{ lat, lng, label }, ...]
  radiusKm: 1,
  results: null,
};

/** 候補1件ぶんの「グルメを探す」 */
function searchGourmetAround(spotId){
  const sp = spotOf(spotId);
  if(!sp || sp.lat == null) return;
  GOURMET.centers = [{ lat: sp.lat, lng: sp.lng, label: sp.name }];
  runGourmetSearch();
}

/** 「本日のリスト」に入っている地点すべてで探す */
function searchGourmetForPlan(){
  const centers = PLAN.items
    .map(id => spotOf(id))
    .filter(sp => sp && sp.lat != null)
    .map(sp => ({ lat: sp.lat, lng: sp.lng, label: sp.name }));
  if(!centers.length){ alert('リストに位置情報のある地点がありません'); return; }
  GOURMET.centers = centers;
  runGourmetSearch();
}

function setGourmetRadius(km){
  GOURMET.radiusKm = Math.max(0.1, num(km));
  runGourmetSearch();
}

function closeGourmet(){ GOURMET.centers = []; GOURMET.results = null; render(); }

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
  /* ボタンを押しても画面の下の方に追加されるだけで分かりづらいので、
     結果（または案内メッセージ）が見える位置まで自動でスクロールする */
  const panel = document.getElementById('gourmet-panel');
  if(panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function gourmetPanelHTML(){
  if(!GOURMET.centers.length) return '';
  const list = GOURMET.results || [];
  const title = GOURMET.centers.length === 1
    ? `🍴 ${esc(GOURMET.centers[0].label)} 周辺のグルメ`
    : `🍴 本日のリスト(${GOURMET.centers.length}地点)周辺のグルメ`;
  return `
    <div class="note mt" id="gourmet-panel">
      <div class="row between">
        <h3>${title}</h3>
        <button class="btn" onclick="closeGourmet()">閉じる</button>
      </div>
      <div class="row gap mt-s">
        <label class="mini">半径(km)</label>
        <input class="fld" type="number" min="0.1" step="0.1" style="width:90px"
               value="${GOURMET.radiusKm}" onchange="setGourmetRadius(this.value)">
      </div>
      ${!DB.tabetan.shops.length
        ? `<p class="mini muted mt-s">タベタンのデータが読み込まれていません。設定タブから読み込んでください。</p>`
        : !list.length
          ? `<p class="mini muted mt-s">半径内にお店が見つかりませんでした。半径を広げてみてください。</p>`
          : ''}
      <div class="cards mt-s">
        ${list.map(gourmetCardHTML).join('')}
      </div>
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
  const nearLabel = GOURMET.centers.length > 1 ? `${esc(x.near)}から ` : '';
  return `
    <div class="card">
      <div class="row between">
        <h3>${esc(sh.name) || '(名称未設定)'}</h3>
        ${rate ? `<span class="mini">★${rate.toFixed(1)}</span>` : ''}
      </div>
      <p class="mini">${esc(sh.addr || '')}</p>
      <p class="mini mt-s">${genres}${genres?' ・ ':''}${nearLabel}${(x.meters/1000).toFixed(1)}km</p>
      <div class="row gap mt-s">
        ${ml ? `<a class="btn" href="${esc(ml)}" target="_blank" rel="noopener">地図</a>` : ''}
        ${sh.tabelog ? `<a class="btn" href="${esc(sh.tabelog)}" target="_blank" rel="noopener">食べログ</a>` : ''}
      </div>
    </div>`;
}
