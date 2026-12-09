/* ============================================================
   7. Google Routes API (Compute Route Matrix) 連携

   出発地点から複数の候補地までの移動時間を、まとめて1回のリクエストで
   取得します（候補1件ごとにAPIを叩かない）。

   ■ 課金事故を防ぐための決まり
     1. API を叩くのは「提案する」ボタンを押したときだけ
     2. 呼ぶ前に、直線距離からの概算で明らかに遠い候補を除いておく
     3. 自動リトライのループを作らない
     4. 消費量は「候補の件数ぶん」として dailyLimit に加算する
        （Matrixは1リクエストでも候補数ぶんの要素を消費するため）

   無料枠（2026年12月時点）: routingPreference を指定しない場合
   （本アプリの使い方）は Essentials 帯で、月10,000件ほど無料。
   Places API とは別製品なので無料枠も別枠。
   ============================================================ */
const ROUTES_MATRIX_URL = 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix';
const ROUTES_FIELD_MASK = 'originIndex,destinationIndex,status,condition,distanceMeters,duration';
const ROUTES_MAX_DESTINATIONS = 100;   // 1回のリクエストで送る候補数の上限（念のための自主制限）

/** 候補地点(lat/lng)への移動時間をまとめて取得する。
    destinations は [{lat,lng}, ...]。戻り値は destinations と同じ並びの配列で、
    経路が見つからなかった要素は null になる */
async function computeTravelMinutes(origin, destinations, travelMode){
  const e = needKey(); if(e) throw e;
  if(!destinations.length) return [];
  const list = destinations.slice(0, ROUTES_MAX_DESTINATIONS);

  bumpUsage(list.length);
  const res = await fetch(ROUTES_MATRIX_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': DB.settings.apiKey,
      'X-Goog-FieldMask': ROUTES_FIELD_MASK,
    },
    body: JSON.stringify({
      origins: [{ waypoint: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } } }],
      destinations: list.map(d => ({ waypoint: { location: { latLng: { latitude: d.lat, longitude: d.lng } } } })),
      travelMode,
      /* routingPreference は DRIVE/TWO_WHEELER 以外では送るとエラーになるため
         常に省略する（省略時はEssentials帯のまま、交通状況を考慮しない時間になる） */
    }),
  });
  if(!res.ok){
    let detail = '';
    try{ const j = await res.json(); detail = (j && j.error && j.error.message) || ''; }catch(err){}
    const err = new Error(detail || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const arr = await res.json();

  const out = new Array(list.length).fill(null);
  for(const el of (arr || [])){
    if(el.condition !== 'ROUTE_EXISTS') continue;
    if(el.status && Object.keys(el.status).length) continue;   // 空オブジェクト以外はエラー
    const i = el.destinationIndex;
    if(i == null || i < 0 || i >= out.length) continue;
    const sec = Number(String(el.duration || '0').replace(/s$/, ''));
    out[i] = { minutes: Math.ceil(sec / 60), meters: el.distanceMeters != null ? Number(el.distanceMeters) : null };
  }
  return out;
}
