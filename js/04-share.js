/* ============================================================
   4. 共有シートからの登録

   SNSやGoogleマップで気になる場所を見つけたら、「共有」→「ヨリミチ」を
   選ぶだけで登録フォームに下書きが入るようにします。

   Android で PWA（ホーム画面に追加）にすると、manifest の share_target が効いて
   共有先の一覧にこのアプリが出ます。共有されると次の形で開きます。

     https://（このアプリのURL）/?title=...&text=...&url=...

   受け取ったらすぐ history.replaceState でURLを消します。
   消さないと、再読み込みや PWA の再開のたびに同じ下書きが復活してしまいます。
   ============================================================ */
let SHARE_DRAFT = null;   // { name, hint, srcUrl, lat, lng, placeId }

/** Googleマップの共有URLから座標・place_idを拾えるだけ拾う（軽い解析） */
function parseMapsUrl(url){
  if(!url) return {};
  const m = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url);
  const pid = /[?&]query_place_id=([^&]+)/.exec(url) || /place_id:([^&\s]+)/.exec(url);
  return {
    lat: m ? Number(m[1]) : null,
    lng: m ? Number(m[2]) : null,
    placeId: pid ? decodeURIComponent(pid[1]) : '',
  };
}

/** 起動時に1回だけ呼ぶ（06-boot.js）。共有で開かれたかを見る */
function handleShare(){
  if(typeof location === 'undefined') return;
  const q = new URLSearchParams(location.search || '');
  if(!q.has('title') && !q.has('text') && !q.has('url')) return;

  const title = q.get('title') || '', text = q.get('text') || '', url = q.get('url') || '';
  const all = [title, text].filter(Boolean).join('\n');
  const urls = all.match(/https?:\/\/\S+/g) || [];
  const link = url || urls[0] || '';

  const lines = all.split('\n')
    .map(s => s.trim())
    .filter(Boolean)
    .filter(s => !/^https?:\/\//.test(s))
    .map(s => s.replace(/https?:\/\/\S+/g, '').trim())
    .filter(Boolean);

  const ex = parseMapsUrl(link);
  SHARE_DRAFT = {
    name: lines[0] || '',
    hint: lines.slice(1).join(' '),
    srcUrl: link,
    lat: ex.lat, lng: ex.lng, placeId: ex.placeId || '',
  };

  try{ history.replaceState(null, '', location.pathname); }catch(e){}
  TAB = 'add';
}
