/* 내 일정 & 최적 동선 — localStorage 저장 · Leaflet 지도 · 최단 노선(NN + 2-opt)
   개인 일정·출발지는 이 브라우저에만 저장되고 서버로 전송하지 않는다. */
(() => {
  'use strict';

  const view = document.getElementById('view-schedule');
  if (!view) return;

  const LS_KEY = 'rh-sched-v1';
  const GEO_KEY = 'rh-sched-geo-v1';
  const SUB_KEY = 'rh-sched-sub-v1';      // 마지막으로 보던 하위 뷰(달력·리스트·지도)
  const GEO_DELAY = 1150;                 // Nominatim 이용 정책: 초당 1회 이하
  const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

  /* ---------------------------------------------------------- 출발지 프리셋 */
  const PRESETS = [
    { id: 'guro', label: '구로구', lat: 37.4952, lng: 126.8877 },
    { id: 'hwagok', label: '화곡동', lat: 37.5416, lng: 126.8405 },
    { id: 'yeongdeungpo', label: '영등포', lat: 37.5259, lng: 126.8963 },
    { id: 'gwanak', label: '관악', lat: 37.4652, lng: 126.9437 }
  ];

  /* ------------------------------------- Nominatim 실패 시 쓰는 서울 기본 좌표 */
  const FALLBACK = [
    { name: '구로디지털단지역', lat: 37.4852, lng: 126.9016, keys: ['구로디지털단지', '구디', '구로디지털'] },
    { name: '신도림역', lat: 37.5088, lng: 126.8912, keys: ['신도림'] },
    { name: '구로역', lat: 37.5031, lng: 126.8820, keys: ['구로역'] },
    { name: '대림역', lat: 37.4926, lng: 126.8957, keys: ['대림'] },
    { name: '개봉역', lat: 37.4860, lng: 126.8588, keys: ['개봉'] },
    { name: '오류동역', lat: 37.4945, lng: 126.8450, keys: ['오류동'] },
    { name: '구로구', lat: 37.4952, lng: 126.8877, keys: ['구로'] },
    { name: '영등포역', lat: 37.5157, lng: 126.9075, keys: ['영등포역'] },
    { name: '영등포구청역', lat: 37.5259, lng: 126.8963, keys: ['영등포구청'] },
    { name: '문래역', lat: 37.5179, lng: 126.8950, keys: ['문래'] },
    { name: '여의도역', lat: 37.5216, lng: 126.9244, keys: ['여의도'] },
    { name: '당산역', lat: 37.5344, lng: 126.9027, keys: ['당산'] },
    { name: '선유도역', lat: 37.5379, lng: 126.8939, keys: ['선유도'] },
    { name: '영등포구', lat: 37.5259, lng: 126.8963, keys: ['영등포'] },
    { name: '신림역', lat: 37.4842, lng: 126.9296, keys: ['신림'] },
    { name: '서울대입구역', lat: 37.4812, lng: 126.9527, keys: ['서울대입구', '샤로수길'] },
    { name: '봉천역', lat: 37.4823, lng: 126.9418, keys: ['봉천'] },
    { name: '낙성대역', lat: 37.4769, lng: 126.9636, keys: ['낙성대'] },
    { name: '사당역', lat: 37.4766, lng: 126.9816, keys: ['사당'] },
    { name: '관악구', lat: 37.4652, lng: 126.9437, keys: ['관악'] },
    { name: '화곡역', lat: 37.5416, lng: 126.8405, keys: ['화곡'] },
    { name: '마곡나루역', lat: 37.5673, lng: 126.8273, keys: ['마곡'] },
    { name: '발산역', lat: 37.5586, lng: 126.8378, keys: ['발산'] },
    { name: '강서구', lat: 37.5509, lng: 126.8495, keys: ['강서'] },
    { name: '목동역', lat: 37.5262, lng: 126.8644, keys: ['목동', '양천'] },
    { name: '금천구청역', lat: 37.4559, lng: 126.8953, keys: ['금천', '시흥', '독산'] },
    { name: '가산디지털단지역', lat: 37.4815, lng: 126.8826, keys: ['가산'] },
    { name: '용산역', lat: 37.5298, lng: 126.9648, keys: ['용산'] },
    { name: '노량진역', lat: 37.5142, lng: 126.9422, keys: ['노량진'] },
    { name: '합정역', lat: 37.5495, lng: 126.9137, keys: ['합정'] },
    { name: '홍대입구역', lat: 37.5572, lng: 126.9246, keys: ['홍대'] },
    { name: '시청역', lat: 37.5657, lng: 126.9770, keys: ['시청', '종로', '을지로'] },
    { name: '강남역', lat: 37.4979, lng: 127.0276, keys: ['강남'] },
    { name: '잠실역', lat: 37.5133, lng: 127.1001, keys: ['잠실'] }
  ];

  const FALLBACK_KEYS = (() => {
    const rows = [];
    FALLBACK.forEach((f) => f.keys.forEach((k) => rows.push({ key: k, at: f })));
    rows.sort((a, b) => b.key.length - a.key.length);
    return rows;
  })();

  /* ---------------------------------------------------------------- 상태 */
  const now0 = new Date();
  const state = {
    items: [],
    origin: { label: '구로구', lat: 37.4952, lng: 126.8877, kind: 'preset' },
    geo: {},
    mode: 'upcoming',
    status: 'all',
    pickDate: '',
    route: null,
    pickId: null,
    sub: 'calendar',                 // calendar | list | map
    calY: now0.getFullYear(),
    calM: now0.getMonth(),
    calDeadline: false,              // 달력에 체험 마감일도 표시할지
    listStatus: 'all',               // 리스트 상태 필터
    showVisited: false               // ✅ 다녀온 곳 보기 (기본 OFF)
  };

  const mapEl = document.getElementById('map');
  const mapNoteEl = document.getElementById('mapNote');
  const listEl = document.getElementById('schedList');
  const emptyEl = document.getElementById('schedEmpty');
  const noteEl = document.getElementById('schedNote');
  const routeBox = document.getElementById('routeSummary');
  const routeClear = document.getElementById('routeClear');
  const badgeEl = document.getElementById('schedBadge');
  const originSelect = document.getElementById('originPreset');
  const originInput = document.getElementById('originInput');
  const originNow = document.getElementById('originNow');
  const modal = document.getElementById('schedModal');
  const modalForm = document.getElementById('modalForm');

  const subEls = {
    calendar: document.getElementById('sub-calendar'),
    list: document.getElementById('sub-list'),
    map: document.getElementById('sub-map')
  };
  const calGridEl = document.getElementById('calGrid');
  const calTitleEl = document.getElementById('calTitle');
  const calDeadlineEl = document.getElementById('calDeadline');
  const tbodyEl = document.getElementById('schedTbody');
  const subSumEl = document.getElementById('subSum');
  const listSumEl = document.getElementById('listSum');
  const bookModal = document.getElementById('bookModal');
  const bookForm = document.getElementById('bookForm');
  const bookLinkEl = document.getElementById('bookLink');
  const bookDeleteEl = document.getElementById('bookDelete');

  /* ---------------------------------------------------------------- 유틸 */
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const pad2 = (n) => String(n).padStart(2, '0');

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function uid() {
    return 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function todayISO() {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseYmd(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso == null ? '' : iso));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function fmtDate(iso) {
    const d = parseYmd(iso);
    if (!d) return String(iso || '');
    const wd = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
    return (d.getMonth() + 1) + '/' + d.getDate() + '(' + wd + ')';
  }

  function relLabel(iso) {
    const d = parseYmd(iso);
    if (!d) return '';
    const t = parseYmd(todayISO());
    const diff = Math.round((d - t) / 86400000);
    if (diff === 0) return '오늘';
    if (diff === 1) return '내일';
    if (diff === 2) return '모레';
    if (diff < 0) return Math.abs(diff) + '일 지남';
    return diff + '일 뒤';
  }

  function daysLeft(iso) {
    const d = parseYmd(iso);
    if (!d) return null;
    const t = parseYmd(todayISO());
    return Math.round((d - t) / 86400000);
  }

  function ddayText(iso) {
    const n = daysLeft(iso);
    if (n === null) return '';
    if (n < 0) return '마감 지남';
    if (n === 0) return '오늘 마감';
    if (n === 1) return '내일 마감';
    return 'D-' + n;
  }

  /* 발표일처럼 '마감'이라는 말이 어울리지 않는 날짜에 쓰는 표기 */
  function ddayShort(iso, word) {
    const t = ddayText(iso);
    if (!t) return '';
    if (t === '마감 지남') return (word || '') + ' 지남';
    if (t === '오늘 마감') return '오늘 ' + (word || '');
    if (t === '내일 마감') return '내일 ' + (word || '');
    return t;
  }

  function weekRange() {
    const t = parseYmd(todayISO());
    const dow = t.getDay();                        // 0=일요일
    const monday = new Date(t.getTime() - ((dow + 6) % 7) * 86400000);
    const sunday = new Date(monday.getTime() + 6 * 86400000);
    const f = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    return [f(monday), f(sunday)];
  }

  function delay(ms) {
    return new Promise((res) => setTimeout(res, ms));
  }

  function kmText(km) {
    if (km < 1) return Math.round(km * 1000) + 'm';
    return (Math.round(km * 10) / 10).toFixed(1) + 'km';
  }

  function haversine(a, b) {
    const R = 6371;
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLng = (b.lng - a.lng) * rad;
    const s = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  /* 신청 중/선정됨 — 상태 표시가 없는(직접 추가한) 일정은 '선정됨'처럼 다룬다. */
  const effStatus = (it) => (it && it.status === 'applied' ? 'applied' : 'selected');
  const isShip = (it) => !!(it && it.kind === '배송형');
  /* 다녀온 곳(방문 완료) — 체크하면 달력·리스트·지도·예약 추가에서 뺀다. */
  const isVisited = (it) => !!(it && it.visited);
  const countVisited = () => state.items.filter((it) => it.visited).length;
  const countActive = () => state.items.length - countVisited();
  /* 지금 화면에 올릴 항목 — '다녀온 곳 보기'가 꺼져 있으면 다녀온 곳은 뺀다. */
  const shownItems = () => (state.showVisited ? state.items.slice() : state.items.filter((it) => !it.visited));
  /* 연동 데이터는 source, 직접 입력은 site 에 사이트명이 들어간다. */
  const siteOf = (it) => (it && (it.site || it.source)) || '';
  /* 지도·노선에 올릴 수 있는 항목: 체크됐고 다녀오지 않았고 좌표가 있고 배송형이 아닌 것 */
  function selItems() {
    return state.items.filter((it) => it.sel && !it.visited && !isShip(it) && isNum(it.lat) && isNum(it.lng));
  }

  function byId(id) {
    for (let i = 0; i < state.items.length; i += 1) {
      if (state.items[i].id === id) return state.items[i];
    }
    return null;
  }

  /* ---------------------------------------------------------------- 저장 */
  function normalizeItem(raw) {
    const it = raw || {};
    const hasDate = Object.prototype.hasOwnProperty.call(it, 'date');
    return {
      id: it.id || uid(),
      cid: it.cid || '',
      site: it.site || '',
      title: it.title || '(이름 없음)',
      address: it.address || '',
      date: hasDate ? String(it.date || '') : todayISO(),
      time: it.time || '',
      deadline: it.deadline || '',
      reviewDeadline: it.reviewDeadline || '',
      amount: it.amount || '',
      bookStatus: it.bookStatus === 'done' ? 'done' : (it.bookStatus === 'wait' ? 'wait' : ''),
      note: it.note || '',
      memo: it.memo || '',
      url: it.url || '',
      source: it.source || '',
      status: it.status === 'applied' ? 'applied' : (it.status === 'selected' ? 'selected' : ''),
      kind: it.kind || '',
      announce: it.announce || '',
      ratio: it.ratio || '',
      offers: it.offers || '',
      remote: (it.remote && typeof it.remote === 'object') ? it.remote : null,
      pin: !!it.pin,
      lat: isNum(it.lat) ? it.lat : (isNum(Number(it.lat)) && it.lat !== null && it.lat !== '' ? Number(it.lat) : null),
      lng: isNum(it.lng) ? it.lng : (isNum(Number(it.lng)) && it.lng !== null && it.lng !== '' ? Number(it.lng) : null),
      geoLabel: it.geoLabel || '',
      geoStatus: it.geoStatus || '',
      approx: !!it.approx,
      visited: !!it.visited,
      reviewed: !!it.reviewed,
      sel: it.sel === false ? false : true,
      createdAt: it.createdAt || Date.now()
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && Array.isArray(d.items)) {
          /* 신청 중(미선정) 항목은 내 일정에서 완전히 뺀다 — 예전 버전이 저장해 둔 것도 같이 정리한다. */
          const all = d.items.filter((x) => x && x.title).map(normalizeItem);
          state.items = all.filter((it) => it.status !== 'applied');
          if (state.items.length !== all.length) state.pruneApplied = true;
        }
        if (d && d.origin && isNum(Number(d.origin.lat)) && isNum(Number(d.origin.lng))) {
          state.origin = {
            label: d.origin.label || '출발지',
            lat: Number(d.origin.lat),
            lng: Number(d.origin.lng),
            kind: d.origin.kind || 'address'
          };
        }
      }
    } catch (e) {
      console.warn('[일정] 저장된 일정을 읽지 못했습니다', e);
    }
    try {
      const g = localStorage.getItem(GEO_KEY);
      if (g) {
        const parsed = JSON.parse(g);
        if (parsed && typeof parsed === 'object') state.geo = parsed;
      }
    } catch (e) { /* 캐시는 없어도 된다 */ }
  }

  function saveState() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        version: 1, items: state.items, origin: state.origin, savedAt: new Date().toISOString()
      }));
    } catch (e) {
      note('브라우저 저장 공간이 부족해 저장하지 못했습니다.');
    }
  }

  function saveGeo() {
    try {
      const keys = Object.keys(state.geo);
      if (keys.length > 120) {
        keys.slice(0, keys.length - 120).forEach((k) => { delete state.geo[k]; });
      }
      localStorage.setItem(GEO_KEY, JSON.stringify(state.geo));
    } catch (e) { /* 캐시 실패는 무시 */ }
  }

  /* -------------------------------------------------------------- 지오코딩 */
  const normQ = (q) => String(q || '').replace(/\s+/g, ' ').trim().toLowerCase();

  function withSeoul(addr) {
    const t = String(addr || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    if (/^(서울|경기|인천|부산|대구|대전|광주|울산|세종|제주|강원|충북|충남|전북|전남|경북|경남)/.test(t)) return t;
    return '서울 ' + t;
  }

  let geoChain = Promise.resolve();

  function geocodeQuery(q) {
    const key = normQ(q);
    if (!key) return Promise.resolve(null);
    if (state.geo[key]) return Promise.resolve(state.geo[key]);
    const run = () => fetch(
      'https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=kr&limit=1&accept-language=ko&q='
      + encodeURIComponent(key),
      { headers: { Accept: 'application/json' } }
    ).then((r) => (r.ok ? r.json() : [])).then((rows) => {
      const first = Array.isArray(rows) && rows.length ? rows[0] : null;
      if (!first) return null;
      const hit = {
        lat: Number(first.lat),
        lng: Number(first.lon),
        label: String(first.display_name || key).split(',')[0].trim() || key
      };
      if (!isNum(hit.lat) || !isNum(hit.lng)) return null;
      state.geo[key] = hit;
      saveGeo();
      return hit;
    }).catch(() => null);

    const p = geoChain.then(() => delay(GEO_DELAY)).then(run);
    geoChain = p.then(() => null, () => null);
    return p;
  }

  function fallbackCoords(text) {
    const t = String(text || '');
    if (!t) return null;
    for (let i = 0; i < FALLBACK_KEYS.length; i += 1) {
      const row = FALLBACK_KEYS[i];
      if (t.indexOf(row.key) !== -1) {
        return { lat: row.at.lat, lng: row.at.lng, label: row.at.name + ' 기준', approx: true };
      }
    }
    return null;
  }

  function applyHit(item, hit) {
    item.lat = hit.lat;
    item.lng = hit.lng;
    item.geoLabel = hit.label || '';
    item.approx = !!hit.approx;
    item.geoStatus = 'ok';
  }

  async function resolveItem(item) {
    if (isNum(item.lat) && isNum(item.lng)) {
      if (!item.geoStatus) item.geoStatus = 'ok';
      return true;
    }
    const queries = [];
    if (item.address) {
      queries.push(withSeoul(item.address));
      const stripped = item.address.replace(/[0-9\-~]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (stripped && stripped !== item.address.trim()) queries.push(withSeoul(stripped));
    }
    if (item.title && String(item.title).length <= 26 && item.title.indexOf('&') === -1) {
      queries.push(withSeoul(item.title));
    }
    const tried = {};
    for (let i = 0; i < queries.length; i += 1) {
      const q = normQ(queries[i]);
      if (!q || tried[q]) continue;
      tried[q] = true;
      const hit = await geocodeQuery(queries[i]);
      if (hit) { applyHit(item, hit); return true; }
    }
    const fb = fallbackCoords((item.address || '') + ' ' + (item.title || ''));
    if (fb) { applyHit(item, fb); return true; }
    item.geoStatus = 'none';
    return false;
  }

  let resolving = false;

  function resolvePending() {
    if (resolving) return;
    const todo = state.items.filter((it) => !isShip(it) && !(isNum(it.lat) && isNum(it.lng)) && it.geoStatus !== 'none');
    if (!todo.length) return;
    resolving = true;
    let left = todo.length;
    note('주소로 위치를 찾는 중… (' + left + '곳)');
    const step = () => {
      const it = todo.shift();
      if (!it) {
        resolving = false;
        saveState();
        if (state.route) computeRoute();
        else renderAll();
        note('');
        return;
      }
      resolveItem(it).then(() => {
        left -= 1;
        saveState();
        renderAll();
        if (left > 0 && it.geoStatus === 'none') note('주소로 위치를 찾는 중… (' + left + '곳 남음)');
        setTimeout(step, 130);
      });
    };
    step();
  }

  /* ------------------------------------------------------------------ 지도 */
  let map = null;
  let markerLayer = null;
  let mapMsgShown = false;

  function ensureMap() {
    if (map) return true;
    if (view.hidden) return false;          // 숨겨진 탭에서는 지도를 만들지 않는다 (크기 0 오류 방지)
    if (subEls.map && subEls.map.hidden) return false;
    if (!window.L) {
      if (!mapMsgShown) {
        mapEl.innerHTML = '<div class="map-empty">지도(Leaflet)를 불러오지 못했습니다.<br>'
          + '네트워크나 CDN 차단을 확인해 주세요. 일정 목록은 그대로 사용할 수 있습니다.</div>';
        mapMsgShown = true;
      }
      return false;
    }
    mapEl.innerHTML = '';
    mapMsgShown = false;
    map = L.map(mapEl, { scrollWheelZoom: true });
    L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(map);
    markerLayer = L.layerGroup().addTo(map);
    map.setView([state.origin.lat, state.origin.lng], 12);
    map.on('click', onMapClick);
    return true;
  }

  function numIcon(n, cls) {
    return L.divIcon({
      className: 'map-pin' + (cls ? ' ' + cls : ''),
      html: '<span><i>' + n + '</i></span>',
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -16]
    });
  }

  function originIcon() {
    return L.divIcon({
      className: 'map-pin origin',
      html: '<span><i>출발</i></span>',
      iconSize: [44, 44],
      iconAnchor: [22, 22],
      popupAnchor: [0, -22]
    });
  }

  function naverDir(f, t, mode) {
    const fname = encodeURIComponent(f.name || '출발');
    const tname = encodeURIComponent(t.name || '도착');
    return 'https://map.naver.com/p/directions/' + f.lng + ',' + f.lat + ',' + fname
      + '/' + t.lng + ',' + t.lat + ',' + tname + '/-/' + (mode || 'transit');
  }

  const naverSearch = (name) => 'https://map.naver.com/p/search/' + encodeURIComponent(name || '');

  function itemAsPoint(it) {
    return { lat: it.lat, lng: it.lng, name: it.title };
  }

  function originAsPoint() {
    return { lat: state.origin.lat, lng: state.origin.lng, name: state.origin.label };
  }

  function popupHtml(it) {
    const out = ['<h4>' + esc(it.title) + '</h4>'];
    const meta = [];
    meta.push(fmtDate(it.date) + (it.time ? ' ' + it.time : ''));
    if (it.address) meta.push(esc(it.address));
    out.push('<div class="pop-meta">' + meta.join(' · ') + '</div>');
    if (it.memo) out.push('<div>' + esc(it.memo) + '</div>');
    if (it.deadline) out.push('<div class="pop-meta">마감 ' + fmtDate(it.deadline) + ' · ' + ddayText(it.deadline) + '</div>');
    if (it.approx) out.push('<div class="pop-meta">동네 기준 대략 위치</div>');
    const links = ['<a href="' + esc(naverDir(originAsPoint(), itemAsPoint(it))) + '" target="_blank" rel="noopener">🧭 출발지→여기</a>'];
    links.push('<a href="' + esc(naverSearch(it.title)) + '" target="_blank" rel="noopener">🔎 매장 찾기</a>');
    if (it.url) links.push('<a href="' + esc(it.url) + '" target="_blank" rel="noopener">🔗 체험단</a>');
    out.push('<div class="pop-links">' + links.join('') + '</div>');
    return out.join('');
  }

  function renderMap() {
    if (!ensureMap()) return;
    if (subEls.map && subEls.map.hidden) return;   // 지도 뷰가 아닐 때는 그리지 않음
    map.invalidateSize({ animate: false });
    markerLayer.clearLayers();

    const list = selItems();
    const order = state.route && state.route.ids ? state.route.ids : [];
    const points = [[state.origin.lat, state.origin.lng]];

    const om = L.marker([state.origin.lat, state.origin.lng], {
      icon: originIcon(), title: '출발지: ' + state.origin.label, zIndexOffset: 400
    }).addTo(markerLayer);
    om.bindPopup('<h4>출발지 · ' + esc(state.origin.label) + '</h4>'
      + '<div class="pop-meta">' + state.origin.lat.toFixed(4) + ', ' + state.origin.lng.toFixed(4) + '</div>');

    list.forEach((it, i) => {
      if (!isNum(it.lat) || !isNum(it.lng)) return;
      const pos = order.indexOf(it.id);
      const n = pos >= 0 ? pos + 1 : (i + 1);
      let cls = '';
      if (pos >= 0) cls += ' route';
      if (it.visited) cls += ' done';
      if (it.approx) cls += ' nofix';
      const m = L.marker([it.lat, it.lng], { icon: numIcon(n, cls.trim()), title: it.title }).addTo(markerLayer);
      m.bindPopup(popupHtml(it));
      points.push([it.lat, it.lng]);
    });

    if (state.route && state.route.ids.length > 1) {
      const latlngs = [[state.origin.lat, state.origin.lng]];
      state.route.ids.forEach((id) => {
        const it = byId(id);
        if (it && isNum(it.lat) && isNum(it.lng)) latlngs.push([it.lat, it.lng]);
      });
      if (latlngs.length > 1) {
        L.polyline(latlngs, { color: '#059669', weight: 4, opacity: 0.85, lineJoin: 'round' }).addTo(markerLayer);
      }
    }

    if (points.length > 1) {
      map.fitBounds(L.latLngBounds(points), { padding: [42, 42], maxZoom: 15 });
      if (map.getZoom() > 15) map.setZoom(15);
    } else {
      map.setView([state.origin.lat, state.origin.lng], 13);
    }
    if (state.pickId) mapEl.classList.add('picking');
    else mapEl.classList.remove('picking');
    renderMapNote(list);
  }

  function renderMapNote(list) {
    const picked = list.length;
    const selectedNoFix = state.items.filter((it) => it.sel && !it.visited && !isShip(it) && !(isNum(it.lat) && isNum(it.lng)));
    const selectedShip = state.items.filter((it) => it.sel && !it.visited && isShip(it));
    const selectedVisited = state.items.filter((it) => it.sel && it.visited && !isShip(it));
    const parts = [];
    if (!picked) {
      parts.push('🗺️ 일정 카드에서 <b>지도에 띄울 체험단을 선택해 주세요.</b>');
    } else {
      parts.push('체크한 <b>' + picked + '곳</b>만 지도에 표시 중 · 핀을 누르면 매장 정보와 <b>네이버 길찾기</b>가 열립니다.');
    }
    const approx = list.filter((it) => it.approx && it.geoStatus === 'ok');
    if (approx.length) parts.push('동네 기준 대략 위치 <b>' + approx.length + '곳</b>');
    if (selectedNoFix.length) parts.push('위치 미확인 <b>' + selectedNoFix.length + '곳</b> — 카드의 <b>📍 위치</b>로 직접 찍어 주세요');
    if (selectedShip.length) parts.push('배송형 <b>' + selectedShip.length + '곳</b>은 지도에서 빠집니다');
    if (selectedVisited.length) parts.push('다녀온 <b>' + selectedVisited.length + '곳</b>은 지도·노선에서 빠집니다');
    if (state.pickId) parts.push('<b>지도를 클릭</b>하면 위치를 지정합니다 (Esc 취소)');
    mapNoteEl.innerHTML = parts.join(' · ');
  }

  function onMapClick(e) {
    if (!state.pickId) return;
    const it = byId(state.pickId);
    if (!it) { state.pickId = null; return; }
    it.pin = true;
    it.lat = e.latlng.lat;
    it.lng = e.latlng.lng;
    it.geoLabel = '지도에서 직접 지정';
    it.geoStatus = 'ok';
    it.approx = false;
    state.pickId = null;
    saveState();
    if (state.route) computeRoute();
    else renderAll();
    note('「' + esc(it.title) + '」 위치를 지도에서 지정했습니다.');
  }

  /* -------------------------------------------------------------- 목록·필터 */
  function compareItems(a, b) {
    const ad = a.date || '9999-99-99';   // 예약일 미정은 뒤로 보낸다
    const bd = b.date || '9999-99-99';
    if (ad !== bd) return ad < bd ? -1 : 1;
    const at = a.time || '99:99';
    const bt = b.time || '99:99';
    if (at !== bt) return at < bt ? -1 : 1;
    return (a.createdAt || 0) - (b.createdAt || 0);
  }

  /* 상태 필터(선정·신청 중·예약 완료·예약 대기) 공통 처리 */
  function matchStatus(it, status) {
    if (status === 'applied') return effStatus(it) === 'applied';
    if (status === 'selected') return effStatus(it) === 'selected';
    if (status === 'booked') return it.bookStatus === 'done';
    if (status === 'waiting') return it.bookStatus === 'wait';
    return true;
  }

  function visibleItems(statusOverride) {
    const t = todayISO();
    let arr = shownItems();
    arr = arr.filter((it) => matchStatus(it, statusOverride || state.status));
    if (state.mode === 'today') {
      arr = arr.filter((it) => it.date === t);
    } else if (state.mode === 'week') {
      const r = weekRange();
      arr = arr.filter((it) => it.date && it.date >= r[0] && it.date <= r[1]);
    } else if (state.mode === 'date') {
      arr = arr.filter((it) => it.date === state.pickDate);
    } else if (state.mode === 'upcoming') {
      /* 신청 중 항목은 '발표일'이 지나도 목록에서 사라지지 않게 하고,
         예약일이 아직 없는 항목(예약 대기)도 계속 보이게 한다. */
      arr = arr.filter((it) => !it.date || it.date >= t || effStatus(it) === 'applied');
    }
    arr.sort(compareItems);
    if (state.route && state.route.ids && state.route.ids.length) {
      const rank = (it) => {
        const k = state.route.ids.indexOf(it.id);
        return k < 0 ? 9999 : k;
      };
      arr.sort((a, b) => (rank(a) - rank(b)) || compareItems(a, b));
    }
    return arr;
  }

  function dateHead(iso, count) {
    const div = document.createElement('div');
    div.className = 'sched-date-head';
    div.innerHTML = iso
      ? '<b>' + fmtDate(iso) + '</b><span>' + relLabel(iso) + ' · ' + count + '곳</span>'
      : '<b>📌 예약일 미정</b><span>' + count + '곳</span>';
    return div;
  }

  function itemCard(it, index) {
    const el = document.createElement('article');
    el.className = 'sched-card';
    el.dataset.id = it.id;
    if (it.visited) el.classList.add('is-visited');
    if (it.sel) el.classList.add('is-sel');
    const order = state.route && state.route.ids ? state.route.ids.indexOf(it.id) : -1;
    if (order >= 0) el.classList.add('in-route');

    const ship = isShip(it);
    const applied = effStatus(it) === 'applied';

    const badges = [];
    badges.push('<span class="st ' + (applied ? 'applied' : 'selected') + '">'
      + (applied ? '⏳ 신청 중' : '✅ 선정됨') + '</span>');
    if (it.source) badges.push('<span class="src">' + esc(it.source) + '</span>');
    if (ship) badges.push('<span class="st ship">📦 배송형</span>');
    else if (it.kind && it.kind !== '방문형') badges.push('<span class="where">' + esc(it.kind) + '</span>');

    if (it.bookStatus === 'done') badges.push('<span class="st booked">🟢 예약 완료</span>');
    else if (it.bookStatus === 'wait') badges.push('<span class="st waitb">🟡 예약 대기</span>');
    if (it.visited) badges.push('<span class="st visited">✅ 다녀옴</span>');

    if (applied) {
      badges.push(it.announce
        ? '<span class="when">📣 발표 ' + fmtDate(it.announce) + ' ' + ddayShort(it.announce, '발표') + '</span>'
        : '<span class="when">📣 발표일 미정</span>');
    } else {
      badges.push('<span class="when">' + (it.date ? fmtDate(it.date) + (it.time ? ' ' + it.time : ' 시간 미정') : '📌 예약일 미정') + '</span>');
    }

    if (it.address) {
      badges.push('<span class="where">📍 ' + esc(it.address) + '</span>');
    } else if (!ship) {
      badges.push('<span class="where none">📍 위치 미지정</span>');
    }
    if (it.ratio) badges.push('<span title="신청 / 모집 인원">👥 ' + esc(it.ratio) + '</span>');
    if (it.deadline) {
      const n = daysLeft(it.deadline);
      badges.push('<span class="due' + (n !== null && n <= 2 ? ' warn' : '') + '">' + (applied ? '리뷰 마감 ' : '마감 ') + fmtDate(it.deadline) + ' ' + ddayText(it.deadline) + '</span>');
    }

    const links = [];
    if (isNum(it.lat) && isNum(it.lng)) {
      links.push('<a href="' + esc(naverDir(originAsPoint(), itemAsPoint(it))) + '" target="_blank" rel="noopener" title="출발지에서 이 매장까지 네이버 길찾기">🧭 길찾기</a>');
    }
    links.push('<a href="' + esc(naverSearch(it.title)) + '" target="_blank" rel="noopener">🔎 매장</a>');
    if (it.url) links.push('<a href="' + esc(it.url) + '" target="_blank" rel="noopener">🔗 체험단</a>');

    const check = (ship || it.visited)
      ? '<span class="sched-check dim" title="' + (ship ? '배송형' : '다녀온 곳') + '은 지도·노선에서 제외됩니다"><span>지도 제외</span></span>'
      : '<label class="sched-check' + (it.sel ? ' on' : '') + '" title="체크하면 지도와 최적 노선에 들어갑니다">'
        + '<input type="checkbox" data-sact="sel"' + (it.sel ? ' checked' : '') + ' aria-label="지도·노선 포함">'
        + '<span>지도·노선</span></label>';

    const offerShort = String(it.offers || '').replace(/\([^)]*\)/g, '').trim();
    const offer = (offerShort && it.memo && it.memo.indexOf(offerShort) >= 0) ? '' : it.offers;
    const memoText = [offer, it.memo].filter(Boolean).join(' · ');

    el.innerHTML = ''
      + check
      + '<div class="sched-order">' + (order >= 0 ? order + 1 : index + 1) + '</div>'
      + '<div class="sched-main">'
      + '  <div class="sched-head">'
      + '    <h3>' + esc(it.title) + '</h3>'
      + '  </div>'
      + '  <div class="sched-meta">' + badges.join('') + '</div>'
      + (memoText ? '<p class="sched-memo">' + esc(memoText) + '</p>' : '')
      + '  <div class="sched-actions">'
      + '    <button type="button" class="tgl' + (it.visited ? ' on' : '') + '" data-sact="visited" title="다녀온 곳으로 체크하면 달력·리스트·지도에서 빠집니다">' + (it.visited ? '✅ 다녀옴' : '다녀옴') + '</button>'
      + '    <button type="button" class="tgl' + (it.reviewed ? ' on' : '') + '" data-sact="reviewed">' + (it.reviewed ? '✅ 리뷰 완료' : '리뷰 완료') + '</button>'
      + links.join('')
      + '    <button type="button" data-sact="pin" title="지도에서 위치 직접 지정">📍 위치</button>'
      + '    <button type="button" class="del" data-sact="del">🗑 삭제</button>'
      + '  </div>'
      + '</div>';
    return el;
  }

  function renderStatusCounts() {
    const base = shownItems();
    const map = {
      all: base.length,
      selected: base.length,
      applied: 0,
      booked: base.filter((it) => it.bookStatus === 'done').length,
      waiting: base.filter((it) => it.bookStatus === 'wait').length
    };
    document.querySelectorAll('#statusChips [data-count]').forEach((el) => {
      el.textContent = String(map[el.dataset.count] || 0);
    });
  }

  function renderSelCount() {
    const el = document.getElementById('selCount');
    if (!el) return;
    const n = state.items.filter((it) => it.sel && !isShip(it) && !it.visited).length;
    const m = selItems().length;
    el.textContent = n
      ? ('선택 ' + n + '곳' + (m < n ? ' (지도 ' + m + '곳)' : ''))
      : '0곳 선택';
  }

  function renderList() {
    const list = visibleItems();
    listEl.innerHTML = '';
    const showHeads = !(state.route && state.route.ids && state.route.ids.length);
    if (!list.length) {
      emptyEl.hidden = false;
      const total = state.items.length;
      if (total) {
        const chip = document.querySelector('#dateChips .chip');
        const hiddenVisited = countVisited() && !state.showVisited;
        emptyEl.innerHTML = '<p class="empty-emoji">🔍</p><p><b>이 조건에 맞는 일정이 없습니다.</b></p>'
          + '<p class="muted">' + (hiddenVisited
            ? '다녀온 곳 <b>' + countVisited() + '건</b>이 빠져 있습니다. 위의 <b>✅ 다녀온 곳 보기</b>를 켜면 볼 수 있습니다.'
            : '다른 날짜·상태를 고르거나 <b>전체 예정</b>·<b>지난 일정 포함</b>을 눌러 보세요. (저장된 일정 ' + total + '건)')
          + '</p>'
          + '<div class="empty-actions"><button type="button" class="ghost-btn" data-sact="mode-all">지난 일정 포함</button></div>';
        void chip;
      } else {
        emptyEl.innerHTML = '<p class="empty-emoji">🗓️</p><p><b>아직 담은 일정이 없습니다.</b></p>'
          + '<p class="muted">‘체험단 찾기’에서 <b>📅 일정 담기</b>를 누르거나 위의 <b>➕ 일정 추가</b>로 매장을 등록해 보세요.</p>';
      }
      return;
    }
    emptyEl.hidden = true;

    const frag = document.createDocumentFragment();
    let lastDate = '';
    let count = 0;
    list.forEach((it, i) => {
      if (showHeads && it.date !== lastDate) {
        if (lastDate) void 0;
        lastDate = it.date;
        count = list.filter((x) => x.date === it.date).length;
        frag.appendChild(dateHead(it.date, count));
      }
      frag.appendChild(itemCard(it, i));
    });
    listEl.appendChild(frag);
  }

  /* -------------------------------------------------------------- 노선 계산 */
  function nearestNeighbor(start, pts) {
    const rest = pts.slice();
    const out = [];
    let cur = start;
    while (rest.length) {
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < rest.length; i += 1) {
        const d = haversine(cur, rest[i]);
        if (d < bestD) { bestD = d; best = i; }
      }
      const pick = rest.splice(best, 1)[0];
      out.push(pick);
      cur = pick;
    }
    return out;
  }

  function pathLength(seq) {
    let d = 0;
    for (let i = 1; i < seq.length; i += 1) d += haversine(seq[i - 1], seq[i]);
    return d;
  }

  function twoOpt(seq) {
    let best = seq.slice();
    let improved = true;
    let guard = 0;
    while (improved && guard < 40) {
      improved = false;
      guard += 1;
      for (let i = 1; i < best.length - 1; i += 1) {
        for (let j = i + 1; j < best.length; j += 1) {
          const cand = best.slice(0, i).concat(best.slice(i, j + 1).reverse(), best.slice(j + 1));
          if (pathLength(cand) < pathLength(best) - 1e-9) {
            best = cand;
            improved = true;
          }
        }
      }
    }
    return best;
  }

  function computeRoute() {
    const base = state.items;
    const usable = selItems();
    const skipped = base.filter((it) => it.sel && !it.visited && !isShip(it) && !(isNum(it.lat) && isNum(it.lng)));
    const pickedCount = base.filter((it) => it.sel && !it.visited && !isShip(it)).length;
    if (!usable.length) {
      state.route = null;
      renderAll();
      if (!pickedCount) {
        note('먼저 일정 카드에서 <b>지도·노선 포함</b>을 체크해 주세요. 체크한 곳만 지도와 노선에 반영됩니다.');
      } else {
        note('체크한 곳의 위치를 아직 모릅니다. 카드의 <b>📍 위치</b>로 좌표를 지정해 주세요.');
      }
      return;
    }
    const pts = usable.map((it) => ({ id: it.id, lat: it.lat, lng: it.lng }));
    const start = { id: '__origin__', lat: state.origin.lat, lng: state.origin.lng };
    const ordered = twoOpt([start].concat(nearestNeighbor(start, pts)));
    const seq = ordered.slice(1);

    let prev = { lat: state.origin.lat, lng: state.origin.lng };
    let total = 0;
    const legs = seq.map((p) => {
      const km = haversine(prev, p);
      total += km;
      const leg = { id: p.id, km: km };
      prev = p;
      return leg;
    });

    state.route = {
      ids: seq.map((p) => p.id),
      total: total,
      legs: legs,
      skipped: skipped.map((it) => it.id),
      at: Date.now()
    };
    renderAll();
    note(skipped.length
      ? '위치를 못 찾은 <b>' + skipped.length + '곳</b>은 노선에서 빠졌습니다. 카드의 <b>📍 위치</b>로 지정한 뒤 다시 계산하세요.'
      : '');
  }

  function renderRoute() {
    if (!state.route) {
      routeBox.hidden = true;
      routeClear.hidden = true;
      return;
    }
    const ids = state.route.ids;
    const rows = [];
    rows.push('<li class="origin-row"><span class="idx">출</span><span><b>' + esc(state.origin.label) + '</b></span>'
      + '<span class="km">출발</span></li>');
    ids.forEach((id, i) => {
      const it = byId(id);
      if (!it) return;
      const leg = state.route.legs[i];
      rows.push('<li><span class="idx">' + (i + 1) + '</span>'
        + '<a href="' + esc(naverDir(originAsPoint(), itemAsPoint(it))) + '" target="_blank" rel="noopener" title="네이버 길찾기 열기">'
        + esc(it.title) + '</a>'
        + '<span class="km">' + (leg ? kmText(leg.km) : '') + '</span></li>');
    });
    routeBox.innerHTML = '<div class="route-head">🧭 최적 노선 · ' + ids.length + '곳 '
      + '<small>직선 총 ' + kmText(state.route.total) + '</small></div>'
      + '<ol class="route-steps">' + rows.join('') + '</ol>'
      + '<div class="route-total">직선거리 기준 최단 순서입니다. 실제 이동 경로·시간은 각 지점의 '
      + '<b>🧭 길찾기</b>로 네이버지도에서 확인하세요.</div>';
    routeBox.hidden = false;
    routeClear.hidden = false;
  }

  /* ================================================================ 하위 뷰
     📅 달력 · 📋 체험단 리스트 · 🗺️ 지도 & 최적 동선 */
  function loadSub() {
    try {
      const v = localStorage.getItem(SUB_KEY);
      if (v === 'calendar' || v === 'list' || v === 'map') state.sub = v;
    } catch (e) { /* 기본값(달력) 사용 */ }
  }

  function setSub(name) {
    if (!subEls[name]) name = 'calendar';
    state.sub = name;
    Object.keys(subEls).forEach((k) => {
      if (subEls[k]) subEls[k].hidden = k !== name;
    });
    document.querySelectorAll('#schedSubtabs .subtab').forEach((b) => {
      const on = b.dataset.sub === name;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    try { localStorage.setItem(SUB_KEY, name); } catch (e) { /* 무시 */ }
    if (name === 'calendar') renderCalendar();
    else if (name === 'list') renderTable(true);
    else {
      if (ensureMap()) map.invalidateSize({ animate: false });
      renderMap();
    }
  }

  /* ------------------------------------------------------------ 달력 */
  /* 대한민국 공휴일(2026~2027) — 날짜 칸 색과 이름 표시에만 쓴다. */
  const HOLIDAYS = {
    '2026-01-01': '신정',
    '2026-02-16': '설 연휴', '2026-02-17': '설날', '2026-02-18': '설 연휴',
    '2026-03-01': '삼일절',
    '2026-05-05': '어린이날', '2026-05-24': '부처님오신날',
    '2026-06-03': '지방선거', '2026-06-06': '현충일',
    '2026-08-15': '광복절',
    '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴',
    '2026-10-03': '개천절', '2026-10-09': '한글날', '2026-12-25': '성탄절',
    '2027-01-01': '신정',
    '2027-02-06': '설 연휴', '2027-02-07': '설날', '2027-02-08': '설 연휴',
    '2027-03-01': '삼일절',
    '2027-05-05': '어린이날', '2027-05-13': '부처님오신날', '2027-06-06': '현충일',
    '2027-08-15': '광복절',
    '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
    '2027-10-03': '개천절', '2027-10-09': '한글날', '2027-12-25': '성탄절'
  };

  const ymdOf = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());

  /* 달력에 올릴 항목: 예약 완료·예약 대기, 그리고 예약일을 따로 정한 선정 체험단.
     신청 중(발표일) 항목과 배송형, 마감일이 그대로 기본값인 항목은 달력에서 뺀다. */
  function itemsOnDate(iso) {
    return state.items.filter((it) => {
      if (it.visited && !state.showVisited) return false;   // 다녀온 곳은 기본으로 빼둔다
      if (it.date !== iso || isShip(it)) return false;
      if (it.bookStatus === 'done' || it.bookStatus === 'wait') return true;
      if (effStatus(it) !== 'selected') return false;
      if (!it.deadline) return true;              // 마감일 없이 직접 담은 일정
      return it.date !== it.deadline;             // 마감일과 다른 방문 예약일을 정한 경우
    }).sort((a, b) => {
      const at = a.time || '99:99';
      const bt = b.time || '99:99';
      if (at !== bt) return at < bt ? -1 : 1;
      return String(a.title).localeCompare(String(b.title), 'ko');
    });
  }

  function calTip(it) {
    const bits = [];
    if (it.time) bits.push(it.time);
    bits.push(it.title);
    const site = siteOf(it);
    if (site) bits.push('(' + site + ')');
    bits.push('· ' + (it.bookStatus === 'done' ? '예약 완료' : (it.bookStatus === 'wait' ? '예약 대기' : '예약일 미정')));
    if (it.note) bits.push('· ' + it.note);
    return bits.join(' ');
  }

  function renderCalendar() {
    if (!calGridEl) return;
    const y = state.calY;
    const m = state.calM;
    calTitleEl.textContent = y + '년 ' + (m + 1) + '월';
    const startPad = new Date(y, m, 1).getDay();          // 일요일 시작
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const weeks = Math.ceil((startPad + daysInMonth) / 7);
    const t = todayISO();
    const out = [];

    for (let i = 0; i < weeks * 7; i += 1) {
      const day = 1 - startPad + i;
      const d = new Date(y, m, day);
      const iso = ymdOf(d);
      const dow = d.getDay();
      const inMonth = d.getMonth() === m;
      const hol = HOLIDAYS[iso] || '';
      const booked = itemsOnDate(iso);
      const deads = state.calDeadline
        ? state.items.filter((it) => it.deadline === iso && !isShip(it) && !it.visited && !booked.some((x) => x.id === it.id))
        : [];

      const cls = ['cal-cell'];
      if (!inMonth) cls.push('out');
      if (dow === 0) cls.push('sun');
      if (dow === 6) cls.push('sat');
      if (hol) cls.push('hol');
      if (iso === t) cls.push('is-today');

      const chips = booked.map((it) => {
        const k = it.bookStatus === 'done' ? 'done' : (it.bookStatus === 'wait' ? 'wait' : 'none');
        return '<button type="button" class="cal-item ' + k + (it.visited ? ' is-visited' : '') + '" data-id="' + esc(it.id) + '" title="' + esc(calTip(it)) + '">'
          + (it.time ? '<b>' + esc(it.time) + '</b> ' : '')
          + esc(it.title)
          + (siteOf(it) ? ' <small>(' + esc(siteOf(it)) + ')</small>' : '') + '</button>';
      }).join('');

      const deadChips = deads.map((it) => '<button type="button" class="cal-item dead"'
        + ' data-dead="' + esc(it.id) + '" title="체험 마감 · ' + esc(it.title) + '">'
        + '<b>마감</b> ' + esc(it.title) + '</button>').join('');

      out.push('<div class="' + cls.join(' ') + '" data-date="' + iso + '" role="gridcell" tabindex="0"'
        + ' aria-label="' + esc(fmtDate(iso) + (booked.length ? ' · 일정 ' + booked.length + '건' : '')) + '">'
        + '<div class="cal-top"><span class="cal-num">' + d.getDate() + '</span>'
        + (hol ? '<em class="cal-hol">' + esc(hol) + '</em>' : '') + '</div>'
        + '<div class="cal-items">' + chips + deadChips + '</div>'
        + '</div>');
    }
    calGridEl.innerHTML = out.join('');
  }

  function calShift(delta) {
    const d = new Date(state.calY, state.calM + delta, 1);
    state.calY = d.getFullYear();
    state.calM = d.getMonth();
    renderCalendar();
  }

  function calGoToday() {
    const d = new Date();
    state.calY = d.getFullYear();
    state.calM = d.getMonth();
    renderCalendar();
  }

  function bindCalendar() {
    if (!calGridEl) return;
    calGridEl.addEventListener('click', (e) => {
      const dead = e.target.closest('[data-dead]');
      if (dead) { openBookModal(dead.dataset.dead); return; }
      const chip = e.target.closest('.cal-item');
      if (chip && chip.dataset.id) { openBookModal(chip.dataset.id); return; }
      const cell = e.target.closest('.cal-cell');
      if (cell && cell.dataset.date) openBookModal(null, { date: cell.dataset.date });
    });
    calGridEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('.cal-item')) return;      // 일정 버튼은 자기 클릭을 그대로 쓴다
      const cell = e.target.closest('.cal-cell');
      if (!cell) return;
      e.preventDefault();
      openBookModal(null, { date: cell.dataset.date });
    });
  }

  /* ------------------------------------------------------ 체험단 리스트 표 */
  const fmtDot = (iso) => {
    const mm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return mm ? mm[1] + '.' + mm[2] + '.' + mm[3] : '';
  };

  /* 표 순서: 예약 잡은 것(날짜·시간순) → 나머지(체험 마감일순) */
  function listRows() {
    const arr = shownItems().filter((it) => matchStatus(it, state.listStatus));
    const rank = (it) => (it.bookStatus ? 0 : (it.deadline ? 1 : 2));
    arr.sort((a, b) => {
      const r = rank(a) - rank(b);
      if (r) return r;
      if (rank(a) === 0) return compareItems(a, b);
      const ad = a.deadline || '9999-99-99';
      const bd = b.deadline || '9999-99-99';
      if (ad !== bd) return ad < bd ? -1 : 1;
      return compareItems(a, b);
    });
    return arr;
  }

  function renderListCounts() {
    const base = shownItems();
    const map = {
      all: base.length,
      selected: base.length,
      applied: 0,
      booked: base.filter((it) => it.bookStatus === 'done').length,
      waiting: base.filter((it) => it.bookStatus === 'wait').length
    };
    document.querySelectorAll('#listStatusChips [data-lcount]').forEach((el) => {
      el.textContent = String(map[el.dataset.lcount] || 0);
    });
    if (listSumEl) {
      const pending = base.filter((it) => !it.bookStatus).length;
      listSumEl.innerHTML = '체험단 <b>' + map.all + '</b>건 · 예약 완료 <b>' + map.booked
        + '</b> · 예약 대기 <b>' + map.waiting + '</b> · 예약 미정 <b>' + pending + '</b>';
    }
  }

  function bookPillHtml(it) {
    const k = it.bookStatus === 'done' ? 'done' : (it.bookStatus === 'wait' ? 'wait' : 'none');
    const label = k === 'done' ? '🟢 예약 완료' : (k === 'wait' ? '🟡 예약 대기' : '예약 미정');
    return '<button type="button" class="bst ' + k + '" data-row-act="book"'
      + ' title="눌러서 예약 상태 바꾸기">' + label + '</button>';
  }

  /* 신청 중(발표 대기)이고 예약 상태도 없는 항목 — date는 발표일이므로 예약일로 보여주지 않는다. */
  const onlyApplied = (it) => effStatus(it) === 'applied' && !it.bookStatus;

  function rowClass(it) {
    const cls = ['row'];
    if (it.bookStatus === 'done') cls.push('row-done');
    else if (it.bookStatus === 'wait') cls.push('row-wait');
    if (isShip(it)) cls.push('row-ship');
    if (it.visited) cls.push('row-visited');
    return cls.join(' ');
  }

  function dateCellHtml(iso) {
    if (!iso) return '<span class="t-dash">—</span>';
    const n = daysLeft(iso);
    const soon = n !== null && n <= 3;
    const label = n === null ? '' : (n < 0 ? (Math.abs(n) + '일 지남') : (n === 0 ? '오늘' : 'D-' + n));
    return '<span class="t-date">' + esc(fmtDot(iso)) + '</span>'
      + (label ? '<span class="t-dday' + (soon ? ' soon' : '') + '">' + esc(label) + '</span>' : '');
  }

  function tableRow(it) {
    const title = it.url
      ? '<a class="t-title" href="' + esc(it.url) + '" target="_blank" rel="noopener">' + esc(it.title) + '</a>'
      : '<span class="t-title">' + esc(it.title) + '</span>';
    const sub = [];
    if (isShip(it)) sub.push('<span class="ship">📦 배송형</span>');
    if (effStatus(it) === 'applied') sub.push('⏳ 신청 중' + (it.announce ? ' · 발표 ' + fmtDot(it.announce) : ''));
    if (it.visited) sub.push('<span class="done-tag">✅ 다녀옴</span>');
    const amount = it.amount || it.offers || '';
    const note = it.note || '';
    const mapCell = isShip(it)
      ? '<span class="map-off">제외</span>'
      : '<input type="checkbox" data-row-field="sel"' + (it.sel ? ' checked' : '') + ' aria-label="지도·노선 포함">';

    return '<tr data-id="' + esc(it.id) + '" class="' + rowClass(it) + '">'
      + '<td class="c-visited"><input type="checkbox" data-row-field="visited"' + (it.visited ? ' checked' : '')
      + ' aria-label="다녀옴" title="체크하면 다녀온 곳으로 빼서 달력·리스트·지도에서 숨깁니다"></td>'
      + '<td class="c-site">' + (siteOf(it) ? '<span class="site-tag">' + esc(siteOf(it)) + '</span>' : '<span class="t-dash">—</span>') + '</td>'
      + '<td class="c-title">' + title + (sub.length ? '<span class="t-sub">' + sub.join(' ') + '</span>' : '') + '</td>'
      + '<td class="c-amount">' + (amount ? '<span class="t-amount" title="' + esc(amount) + '">' + esc(amount) + '</span>' : '<span class="t-dash">—</span>') + '</td>'
      + '<td class="c-date">' + dateCellHtml(it.deadline) + '</td>'
      + '<td class="c-date">' + dateCellHtml(it.reviewDeadline) + '</td>'
      + '<td class="c-book">' + bookPillHtml(it) + '</td>'
      + '<td class="c-date">' + (onlyApplied(it) ? '<span class="t-dash" title="아직 예약 전입니다">—</span>'
        : '<input type="date" data-row-field="date" value="' + esc(it.date || '') + '" aria-label="예약 날짜">') + '</td>'
      + '<td class="c-time">' + (onlyApplied(it) ? '<span class="t-dash">—</span>'
        : '<input type="time" data-row-field="time" value="' + esc(it.time || '') + '" aria-label="예약 시간">') + '</td>'
      + '<td class="c-note"><input type="text" data-row-field="note" value="' + esc(note) + '" placeholder="—" aria-label="비고"></td>'
      + '<td class="c-map">' + mapCell + '</td>'
      + '</tr>';
  }

  function renderTable(force) {
    if (!tbodyEl) return;
    if (!force && tbodyEl.contains(document.activeElement)) return;  // 입력 중에는 다시 그리지 않는다
    renderListCounts();
    const rows = listRows();
    if (!rows.length) {
      tbodyEl.innerHTML = '<tr><td colspan="11"><div class="table-empty"><b>이 조건에 맞는 일정이 없습니다.</b><br>'
        + (state.items.length ? (countVisited() && !state.showVisited
          ? '다녀온 곳 ' + countVisited() + '건은 빠져 있습니다. 위의 ✅ 다녀온 곳 보기를 켜면 볼 수 있습니다.'
          : '다른 상태를 골라 보세요.')
          : '‘체험단 찾기’에서 일정을 담거나 위의 ‘일정 추가’로 등록해 보세요.')
        + '</div></td></tr>';
      return;
    }
    tbodyEl.innerHTML = rows.map(tableRow).join('');
  }

  function paintBookPill(btn, status) {
    const k = status === 'done' ? 'done' : (status === 'wait' ? 'wait' : 'none');
    btn.className = 'bst ' + k;
    btn.textContent = k === 'done' ? '🟢 예약 완료' : (k === 'wait' ? '🟡 예약 대기' : '예약 미정');
  }

  function bindTable() {
    if (!tbodyEl) return;
    tbodyEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-row-act="book"]');
      if (!btn) return;
      const tr = btn.closest('tr');
      const it = tr ? byId(tr.dataset.id) : null;
      if (!it) return;
      it.bookStatus = it.bookStatus === 'done' ? 'wait' : 'done';
      saveState();
      paintBookPill(btn, it.bookStatus);
      tr.className = rowClass(it);
      renderListCounts();
      renderCalendar();
      renderSubSum();
      renderList();
      toast(it.bookStatus === 'done' ? '🟢 예약 완료로 바꿨습니다' : '🟡 예약 대기로 바꿨습니다');
    });

    tbodyEl.addEventListener('change', (e) => {
      const field = e.target.closest('[data-row-field]');
      if (!field) return;
      const tr = field.closest('tr');
      const it = tr ? byId(tr.dataset.id) : null;
      if (!it) return;
      const name = field.dataset.rowField;
      if (name === 'sel') {
        it.sel = field.checked;
        afterSelChange();
        return;
      }
      if (name === 'visited') {
        it.visited = field.checked;
        afterVisitedChange(it);
        return;
      }
      if (name === 'date') it.date = field.value || '';
      else if (name === 'time') it.time = field.value || '';
      else if (name === 'note') it.note = field.value.trim();
      saveState();
      renderCalendar();
      renderSubSum();
      if (name !== 'note') renderList();
      if (state.route) computeRoute();
    });
  }

  /* ------------------------------------------------- 예약 잡기 · 일정 추가
     새 일정은 매장을 손으로 적지 않는다. 지금 선정된 체험단 중에서 골라
     예약 날짜·시간·상태·비고만 정한다. 목록에 없는 일정은 '직접 입력'으로만 추가한다. */
  let bookCtx = null;

  const bookPickEl = () => document.getElementById('bookPick');

  function bookOptionLabel(it) {
    const bits = [it.title];
    if (siteOf(it)) bits.push(siteOf(it));
    if (it.deadline) bits.push('마감 ' + fmtDate(it.deadline));
    return bits.join(' · ');
  }

  /* 예약 날짜가 아직 비어 있는 항목을 위에, 이미 날짜를 잡아 둔 항목은 아래에 따로 모은다. */
  function bookCandidates() {
    /* 다녀온 곳은 예약 추가 드롭다운에서도 뺀다. */
    const all = state.items.filter((it) => effStatus(it) === 'selected' && !it.visited);
    const pending = all.filter((it) => !it.date).sort((a, b) => {
      const ad = a.deadline || '9999-99-99';
      const bd = b.deadline || '9999-99-99';
      if (ad !== bd) return ad < bd ? -1 : 1;
      return String(a.title).localeCompare(String(b.title), 'ko');
    });
    const booked = all.filter((it) => !!it.date).sort(compareItems);
    return { pending: pending, booked: booked };
  }

  function fillBookPick() {
    const pick = bookPickEl();
    if (!pick) return;
    const g = bookCandidates();
    const parts = ['<option value="">— 체험단을 고르세요 —</option>'];
    if (g.pending.length) {
      parts.push('<optgroup label="⏳ 예약 날짜 없음 · ' + g.pending.length + '곳">'
        + g.pending.map((it) => '<option value="' + esc(it.id) + '">' + esc(bookOptionLabel(it)) + '</option>').join('')
        + '</optgroup>');
    }
    if (g.booked.length) {
      parts.push('<optgroup label="✅ 예약 날짜 있음 · ' + g.booked.length + '곳">'
        + g.booked.map((it) => '<option value="' + esc(it.id) + '">' + esc(bookOptionLabel(it))
          + ' — ' + (it.bookStatus === 'done' ? '🟢 예약 완료' : (it.bookStatus === 'wait' ? '🟡 예약 대기' : '예약 미정'))
          + ' · ' + fmtDate(it.date) + '</option>').join('')
        + '</optgroup>');
    }
    if (!g.pending.length && !g.booked.length) {
      parts.push('<option value="" disabled>선정된 체험단이 아직 없습니다 — ‘직접 입력’으로 추가하세요</option>');
    }
    pick.innerHTML = parts.join('');
    pick.selectedIndex = 0;
  }

  function showPickInfo(it) {
    const box = document.getElementById('bookPickInfo');
    if (!box) return;
    if (!it) { box.hidden = true; box.innerHTML = ''; return; }
    const bits = [];
    if (siteOf(it)) bits.push('<span><b>' + esc(siteOf(it)) + '</b></span>');
    if (it.amount || it.offers) bits.push('<span>' + esc(it.amount || it.offers) + '</span>');
    if (it.kind) bits.push('<span>' + esc(it.kind) + '</span>');
    if (it.deadline) bits.push('<span>체험 마감 ' + fmtDate(it.deadline) + ' ' + ddayText(it.deadline) + '</span>');
    if (it.reviewDeadline) bits.push('<span>리뷰 마감 ' + fmtDate(it.reviewDeadline) + '</span>');
    if (it.bookStatus) {
      bits.push('<span>' + (it.bookStatus === 'done' ? '🟢 예약 완료' : '🟡 예약 대기')
        + (it.date ? ' · ' + fmtDate(it.date) : '') + '</span>');
    }
    box.innerHTML = bits.join('');
    box.hidden = !bits.length;
  }

  /* 고른 체험단의 사이트·금액·마감일을 폼에 채운다. 날짜·시간·상태는 사용자가 정한다. */
  function autoFillFromItem(it) {
    const f = bookForm.elements;
    f.title.value = it.title || '';
    f.site.value = siteOf(it);
    f.amount.value = it.amount || it.offers || '';
    f.deadline.value = it.deadline || '';
    f.reviewDeadline.value = it.reviewDeadline || '';
    if (!f.time.value) f.time.value = it.time || '';
    if (!f.note.value && it.note) f.note.value = it.note;
    if (!f.date.value) f.date.value = it.date || '';
    if (it.bookStatus) f.bookStatus.value = it.bookStatus;
    if (it.url) { bookLinkEl.href = it.url; bookLinkEl.hidden = false; }
    else { bookLinkEl.removeAttribute('href'); bookLinkEl.hidden = true; }
    showPickInfo(it);
  }

  function setBookMode(mode) {
    bookForm.classList.toggle('mode-pick', mode === 'pick');
    bookForm.classList.toggle('mode-manual', mode === 'manual');
    const wrap = document.getElementById('bookPickWrap');
    if (wrap) wrap.hidden = mode !== 'pick';
    try { bookForm.elements.title.required = mode !== 'pick'; } catch (e) { /* 무시 */ }
  }

  function openBookModal(id, opts) {
    if (!bookModal) return;
    const it = id ? byId(id) : null;
    const o = opts || {};
    bookForm.reset();
    const f = bookForm.elements;
    const titleEl = document.getElementById('bookTitle');
    const subEl = document.getElementById('bookSub');
    const saveEl = document.getElementById('bookSave');
    const pick = bookPickEl();
    const infoBox = document.getElementById('bookPickInfo');
    if (pick) pick.innerHTML = '';
    if (infoBox) { infoBox.hidden = true; infoBox.innerHTML = ''; }
    bookDeleteEl.hidden = true;
    bookLinkEl.removeAttribute('href');
    bookLinkEl.hidden = true;

    if (it) {
      bookCtx = { mode: 'edit', id: it.id };
      setBookMode('edit');
      f.title.value = it.title || '';
      f.site.value = siteOf(it);
      f.amount.value = it.amount || '';
      f.deadline.value = it.deadline || '';
      f.reviewDeadline.value = it.reviewDeadline || '';
      f.bookStatus.value = it.bookStatus || '';
      f.date.value = it.date || '';
      f.time.value = it.time || '';
      f.note.value = it.note || '';
      f.visited.checked = !!it.visited;
      titleEl.textContent = '📋 예약 수정';
      subEl.textContent = (siteOf(it) ? siteOf(it) + ' · ' : '')
        + '바꾼 내용은 이 브라우저에 바로 저장되고 달력·리스트에 반영됩니다.';
      bookDeleteEl.hidden = false;
      if (it.url) { bookLinkEl.href = it.url; bookLinkEl.hidden = false; }
      saveEl.textContent = '저장';
    } else if (o.manual) {
      bookCtx = { mode: 'manual', id: '' };
      setBookMode('manual');
      if (o.date) f.date.value = o.date;
      f.bookStatus.value = o.date ? 'wait' : '';
      titleEl.textContent = '➕ 일정 직접 추가';
      subEl.textContent = '목록에 없는 매장이나 외부 일정만 직접 적습니다.';
      saveEl.textContent = '추가';
    } else {
      bookCtx = { mode: 'pick', id: '' };
      setBookMode('pick');
      fillBookPick();
      if (o.date) f.date.value = o.date;
      f.bookStatus.value = 'wait';
      titleEl.textContent = o.date ? '📅 ' + fmtDate(o.date) + ' 예약 잡기' : '➕ 일정 추가';
      subEl.textContent = '선정된 체험단을 고르면 사이트·금액·마감일이 자동으로 채워집니다. 예약 날짜·시간·상태만 정하면 됩니다.';
      saveEl.textContent = '저장';
    }
    bookModal.hidden = false;
    document.body.classList.add('modal-open');
    setTimeout(() => {
      try { (bookCtx.mode === 'pick' ? pick : f.title).focus(); } catch (e) { /* 무시 */ }
    }, 30);
  }

  function closeBookModal() {
    if (!bookModal || bookModal.hidden) return;
    bookModal.hidden = true;
    bookCtx = null;
    if (!modal || modal.hidden) document.body.classList.remove('modal-open');
  }

  function submitBookForm(e) {
    e.preventDefault();
    if (!bookCtx) return;
    const f = bookForm.elements;

    /* 1) 선정된 체험단을 골라 예약만 잡는 경우 — 그 항목에 예약 정보를 채운다. */
    if (bookCtx.mode === 'pick') {
      const pick = bookPickEl();
      const it = pick && pick.value ? byId(pick.value) : null;
      if (!it) {
        toast('체험단을 먼저 골라 주세요');
        if (pick) pick.focus();
        return;
      }
      it.date = f.date.value || '';
      it.time = f.time.value || '';
      it.bookStatus = f.bookStatus.value || '';
      it.note = f.note.value.trim();
      it.visited = !!f.visited.checked;
      if (state.pickId === it.id && it.visited) state.pickId = null;
      saveState();
      closeBookModal();
      if (state.route) computeRoute();
      else renderAll();
      resolvePending();
      toast('「' + it.title + '」 ' + (it.bookStatus === 'done' ? '예약 완료'
        : (it.bookStatus === 'wait' ? '예약 대기' : '예약 미정'))
        + (it.date ? ' · ' + fmtDate(it.date) + (it.time ? ' ' + it.time : '') : ''));
      return;
    }

    const title = f.title.value.trim();
    if (!title) { f.title.focus(); return; }
    const data = {
      title: title,
      site: f.site.value.trim(),
      amount: f.amount.value.trim(),
      deadline: f.deadline.value,
      reviewDeadline: f.reviewDeadline.value,
      bookStatus: f.bookStatus.value,
      date: f.date.value,
      time: f.time.value,
      note: f.note.value.trim(),
      visited: !!f.visited.checked
    };
    /* 2) 이미 있는 일정의 예약 정보를 고치는 경우 */
    if (bookCtx.mode === 'edit' && bookCtx.id) {
      const it = byId(bookCtx.id);
      if (!it) { closeBookModal(); return; }
      Object.assign(it, data);
      if (data.site) it.source = data.site;      // 연동 항목은 source로 사이트를 구분한다
      if (state.pickId === it.id && it.visited) state.pickId = null;
      saveState();
      closeBookModal();
      if (state.route) computeRoute();
      else renderAll();
      toast('예약 정보를 저장했습니다');
      return;
    }
    /* 3) 목록에 없는 일정을 직접 추가하는 경우 */
    const it = normalizeItem(Object.assign({ status: 'selected', source: data.site }, data));
    state.items.push(it);
    saveState();
    closeBookModal();
    renderAll();
    resolvePending();
    toast('일정을 추가했습니다');
  }

  function bindBookModal() {
    if (!bookModal) return;
    bookForm.addEventListener('submit', submitBookForm);
    document.getElementById('bookCancel').addEventListener('click', closeBookModal);
    bookModal.addEventListener('click', (e) => { if (e.target === bookModal) closeBookModal(); });

    const pick = bookPickEl();
    if (pick) {
      pick.addEventListener('change', () => {
        const it = pick.value ? byId(pick.value) : null;
        if (!it) { showPickInfo(null); return; }
        autoFillFromItem(it);
      });
    }

    const manualBtn = document.getElementById('bookManual');
    if (manualBtn) {
      manualBtn.addEventListener('click', () => {
        if (!bookCtx || bookCtx.mode !== 'pick') return;
        bookCtx.mode = 'manual';
        setBookMode('manual');
        document.getElementById('bookTitle').textContent = '➕ 일정 직접 추가';
        document.getElementById('bookSub').textContent = '목록에 없는 매장이나 외부 일정만 직접 적습니다.';
        document.getElementById('bookSave').textContent = '추가';
        bookForm.elements.title.focus();
      });
    }

    bookDeleteEl.addEventListener('click', () => {
      if (!bookCtx || !bookCtx.id) return;
      const it = byId(bookCtx.id);
      state.items = state.items.filter((x) => x.id !== bookCtx.id);
      if (state.pickId === bookCtx.id) state.pickId = null;
      if (state.route && state.route.ids.indexOf(bookCtx.id) >= 0) state.route = null;
      saveState();
      closeBookModal();
      renderAll();
      toast(it ? '「' + it.title + '」 일정을 삭제했습니다' : '일정을 삭제했습니다');
    });
  }

  function renderSubSum() {
    if (!subSumEl) return;
    const base = shownItems();
    const done = base.filter((it) => it.bookStatus === 'done').length;
    const wait = base.filter((it) => it.bookStatus === 'wait').length;
    const pending = base.filter((it) => !it.bookStatus).length;
    const vis = countVisited();
    subSumEl.innerHTML = '체험단 <b>' + base.length + '</b> · 예약 완료 <b>' + done
      + '</b> · 예약 대기 <b>' + wait + '</b> · 미정 <b>' + pending + '</b>'
      + (state.showVisited && vis ? ' · <b>다녀옴 ' + vis + '</b>' : '');
  }

  /* ✅ 다녀온 곳 보기 토글 — 달력·리스트·지도 필터 바의 버튼을 같은 상태로 맞춘다. */
  function renderVisitedToggles() {
    const n = countVisited();
    document.querySelectorAll('[data-vtoggle]').forEach((btn) => {
      btn.classList.toggle('on', state.showVisited);
      btn.setAttribute('aria-pressed', state.showVisited ? 'true' : 'false');
      btn.classList.toggle('empty', n === 0);
      btn.title = n
        ? (state.showVisited ? '다녀온 ' + n + '건을 흐리게 보는 중 — 누르면 다시 뺍니다' : '다녀온 ' + n + '건을 흐리게 보여 줍니다')
        : '아직 다녀옴으로 체크한 곳이 없습니다';
      const c = btn.querySelector('[data-vcount]');
      if (c) c.textContent = String(n);
    });
  }

  /* ---------------------------------------------------------------- 렌더 */
  function renderBadge() {
    const n = countActive();
    badgeEl.textContent = String(n);
    badgeEl.hidden = n === 0;
  }

  function renderAll() {
    renderBadge();
    renderStatusCounts();
    renderSelCount();
    renderVisitedToggles();
    renderList();
    renderCalendar();
    renderTable();
    renderSubSum();
    renderMap();
    renderRoute();
    updateOriginUI();
    syncCardButtons();
    renderSync();
  }

  function note(html) {
    if (!html) {
      noteEl.hidden = true;
      noteEl.innerHTML = '';
      return;
    }
    noteEl.hidden = false;
    noteEl.innerHTML = html;
  }

  /* ------------------------------------------------------------- 출발지 UI */
  function buildOriginSelect() {
    const opts = PRESETS.map((p) => '<option value="p:' + p.id + '">' + p.label + '</option>');
    opts.push('<option value="geo">📍 현재 위치</option>');
    opts.push('<option value="manual">✏️ 직접 입력</option>');
    originSelect.innerHTML = opts.join('');
  }

  function updateOriginUI() {
    let matched = '';
    PRESETS.forEach((p) => {
      if (!matched && Math.abs(p.lat - state.origin.lat) < 1e-5 && Math.abs(p.lng - state.origin.lng) < 1e-5) {
        matched = 'p:' + p.id;
      }
    });
    if (state.origin.kind === 'geo') matched = 'geo';
    if (!matched && state.origin.kind === 'address') matched = 'manual';
    originSelect.value = matched || 'manual';
    originNow.innerHTML = '출발 <b>' + esc(state.origin.label) + '</b> · '
      + state.origin.lat.toFixed(4) + ', ' + state.origin.lng.toFixed(4);
  }

  function setOrigin(label, lat, lng, kind) {
    state.origin = { label: label, lat: lat, lng: lng, kind: kind || 'address' };
    saveState();
    updateOriginUI();
    renderMap();
    if (state.route) computeRoute();
    else renderRoute();
    renderList();
    syncCardButtons();
  }

  async function applyOriginInput() {
    const raw = originInput.value.trim();
    if (!raw) {
      note('출발지로 쓸 주소나 역 이름을 입력해 주세요.');
      return;
    }
    note('출발지 「' + esc(raw) + '」 위치를 찾는 중…');
    const hit = await geocodeQuery(withSeoul(raw));
    if (hit) {
      setOrigin(raw, hit.lat, hit.lng, 'address');
      note('출발지를 「' + esc(raw) + '」(' + esc(hit.label) + ')로 설정했습니다.');
      return;
    }
    const fb = fallbackCoords(raw);
    if (fb) {
      setOrigin(raw + ' (' + fb.label + ')', fb.lat, fb.lng, 'address');
      note('정확한 주소를 찾지 못해 동네 기준 좌표로 설정했습니다.');
      return;
    }
    note('출발지 주소를 찾지 못했습니다. 역 이름이나 ‘구로구’처럼 동네 이름으로 다시 시도해 주세요.');
  }

  function useGeoLocation() {
    if (!navigator.geolocation) {
      note('이 브라우저에서는 현재 위치를 쓸 수 없습니다.');
      return;
    }
    note('현재 위치를 확인하는 중…');
    navigator.geolocation.getCurrentPosition((pos) => {
      setOrigin('현재 위치', pos.coords.latitude, pos.coords.longitude, 'geo');
      note('출발지를 현재 위치로 설정했습니다.');
    }, () => {
      note('현재 위치를 가져오지 못했습니다. 위치 권한을 확인하거나 출발지를 직접 골라 주세요.');
    }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
  }

  /* ------------------------------------------------------------- 일정 담기 */
  let modalCtx = null;

  function toast(msg) {
    let el = document.getElementById('rhToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'rhToast';
      el.className = 'rh-toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function guessAddress(region) {
    const r = String(region || '').trim();
    if (!r) return '';
    if (r.indexOf('배송') !== -1) return '';
    return r;
  }

  function openSchedModal(d) {
    modalCtx = d;
    document.getElementById('modalSub').textContent = '「' + (d.title || '') + '」'
      + (d.site ? ' · ' + d.site : '') + (d.region ? ' · ' + d.region : '');
    modalForm.reset();
    const already = d.cid ? state.items.find((it) => it.cid === d.cid) : null;
    modalForm.elements.date.value = already && already.date ? already.date : todayISO();
    modalForm.elements.time.value = already ? already.time : '';
    modalForm.elements.address.value = already && already.address
      ? already.address
      : guessAddress(d.region);
    modalForm.elements.memo.value = already ? already.memo : '';
    document.querySelector('#modalForm button[type="submit"]').textContent = already
      ? '일정 수정' : '일정에 담기';
    modal.hidden = false;
    document.body.classList.add('modal-open');
    setTimeout(() => { modalForm.elements.date.focus(); }, 30);
  }

  function closeSchedModal() {
    modal.hidden = true;
    modalCtx = null;
    document.body.classList.remove('modal-open');
  }

  function upsertItem(data) {
    let hit = null;
    if (data.cid) {
      hit = state.items.find((it) => it.cid === data.cid) || null;
    }
    if (hit) {
      hit.date = data.date || hit.date;
      hit.time = data.time || '';
      hit.address = data.address || hit.address;
      hit.memo = data.memo || hit.memo;
      if (data.deadline) hit.deadline = data.deadline;
      if (data.url) hit.url = data.url;
      hit.geoStatus = '';
      delete hit.lat;
      delete hit.lng;
      hit.lat = null;
      hit.lng = null;
      hit.geoLabel = '';
      hit.approx = false;
      return { item: hit, updated: true };
    }
    const item = normalizeItem({
      cid: data.cid || '',
      site: data.site || '',
      title: data.title || '(이름 없음)',
      address: data.address || '',
      date: data.date || todayISO(),
      time: data.time || '',
      deadline: data.deadline || '',
      memo: data.memo || '',
      url: data.url || ''
    });
    state.items.push(item);
    return { item: item, updated: false };
  }

  function afterChange(res) {
    saveState();
    if (state.route) computeRoute();
    else renderAll();
    resolvePending();
    if (res && res.item) {
      toast(res.updated ? '📅 일정을 수정했습니다' : '📅 일정에 담았습니다 — 🗺️ 내 일정 탭에서 확인');
    }
  }

  /* ------------------------------------------------------------ 체험단 연동
     data/my_schedule.enc.json (PBKDF2-SHA256 100,000 + AES-256-GCM)을 페이지가 열리면
     바로 풀어서 보여 준다. 사용자는 비밀번호를 넣지 않는다. 파일과 포맷은 정기 갱신 작업이
     쓰는 것과 그대로 같고, 이 브라우저에서 고친 예약 정보는 계속 보존해 병합한다. */
  const SRC_URL = 'data/my_schedule.enc.json';
  const KEY_LS = 'rh-sched-key-v1';
  const KDF_ITER = 100000;
  const AUTO_PW = '5956';            // 정기 갱신 작업의 암호화 열쇠 (encrypt_schedule.py)

  const syncState = {
    on: false,
    count: 0,
    generatedAt: '',
    syncedAt: '',
    busy: false
  };

  const syncInfoEl = document.getElementById('syncInfo');
  const syncMsgEl = document.getElementById('syncMsg');
  const syncRefreshEl = document.getElementById('syncRefresh');

  const hasCrypto = !!(window.crypto && window.crypto.subtle && window.TextEncoder);

  function b64ToBuf(b64) {
    const bin = atob(String(b64 || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bufToB64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function readKeyStore() {
    try {
      const raw = localStorage.getItem(KEY_LS);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || !d.key || !d.salt) return null;
      return d;
    } catch (e) { return null; }
  }

  function writeKeyStore(saltB64, keyB64) {
    try {
      localStorage.setItem(KEY_LS, JSON.stringify({
        salt: saltB64, key: keyB64, at: new Date().toISOString()
      }));
    } catch (e) { /* 저장 실패는 무시하고 세션 안에서만 쓴다 */ }
  }

  function dropKeyStore() {
    try { localStorage.removeItem(KEY_LS); } catch (e) { /* noop */ }
  }

  async function deriveRawKey(password, saltBuf) {
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBuf, iterations: KDF_ITER, hash: 'SHA-256' }, base, 256
    );
    return bufToB64(bits);
  }

  async function decryptWithKey(payload, keyB64) {
    const key = await crypto.subtle.importKey(
      'raw', b64ToBuf(keyB64), { name: 'AES-GCM' }, false, ['decrypt']
    );
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBuf(payload.iv), tagLength: 128 }, key, b64ToBuf(payload.ciphertext)
    );
    return JSON.parse(new TextDecoder().decode(plain));
  }

  async function fetchPayload() {
    const res = await fetch(SRC_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('연동 파일을 불러오지 못했습니다 (HTTP ' + res.status + ')');
    const payload = await res.json();
    if (!payload || !payload.salt || !payload.iv || !payload.ciphertext) {
      throw new Error('연동 파일 형식이 올바르지 않습니다');
    }
    return payload;
  }

  function remoteToItem(r) {
    const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
    const lat = num(r.lat);
    const lng = num(r.lng);
    return {
      id: String(r.id || ''),
      source: r.source || '',
      title: String(r.title || ''),
      address: r.address || '',
      deadline: r.deadline || '',
      reviewDeadline: r.reviewDeadline || '',
      amount: r.amount || '',
      bookStatus: r.bookStatus === 'done' ? 'done' : (r.bookStatus === 'wait' ? 'wait' : ''),
      note: r.note || '',
      date: r.date || '',
      time: r.time || '',
      memo: r.memo || '',
      url: r.url || '',
      status: r.status === 'applied' ? 'applied' : (r.status === 'selected' ? 'selected' : ''),
      kind: r.kind || '',
      announce: r.announce || '',
      ratio: r.ratio || '',
      offers: r.offers || '',
      lat: isNum(lat) ? lat : null,
      lng: isNum(lng) ? lng : null
    };
  }

  /* 원격 일정과 로컬 일정을 id로 병합한다.
     신청 중(status=applied) 항목은 내 일정에서 완전히 빼고(예전에 저장된 것도 지운다),
     선정된 항목만 넣는다. 사용자가 바꾼 값(예약 상태·날짜·시간·비고·주소·메모·지도 핀)과
     방문/리뷰 체크는 그대로 두고, 손대지 않은 항목만 새 값으로 갱신한다. */
  function mergeRemote(remoteItems) {
    let added = 0;
    let updated = 0;
    remoteItems.forEach((r) => {
      if (!r || !r.id || !r.title) return;
      if (r.status === 'applied') return;      // 신청 중·미선정은 담지 않는다
      const rem = remoteToItem(r);
      let it = state.items.find((x) => x.id === rem.id) || null;
      if (!it) {
        it = normalizeItem({
          id: rem.id, source: rem.source, title: rem.title, address: rem.address,
          date: rem.date, time: rem.time, deadline: rem.deadline,
          reviewDeadline: rem.reviewDeadline, amount: rem.amount,
          bookStatus: rem.bookStatus, note: rem.note,
          memo: rem.memo, url: rem.url, lat: rem.lat, lng: rem.lng,
          status: rem.status, kind: rem.kind, announce: rem.announce,
          ratio: rem.ratio, offers: rem.offers,
          sel: false, remote: rem, createdAt: Date.now()
        });
        if (isNum(rem.lat) && isNum(rem.lng)) it.geoStatus = 'ok';
        state.items.push(it);
        added += 1;
        return;
      }
      const prev = it.remote;
      /* 예전 버전의 원격 스냅숏에는 없던 필드(예약 상태·비고·금액 등)는
         사용자가 손대지 않은 것으로 보고 원격 값을 그대로 받아들인다. */
      const pick = (field) => {
        if (!prev) return rem[field];
        if (!Object.prototype.hasOwnProperty.call(prev, field)) return rem[field];
        return it[field] !== prev[field] ? it[field] : rem[field];
      };
      it.title = rem.title;
      it.source = rem.source;
      it.url = rem.url;
      it.deadline = pick('deadline');
      it.reviewDeadline = pick('reviewDeadline');
      it.amount = rem.amount || pick('amount');
      const pickedDate = pick('date');
      if (pickedDate) it.date = pickedDate;
      else if (rem.bookStatus) it.date = '';        // 예약일이 비워진 원격값을 따른다
      it.time = pick('time');
      it.note = pick('note');
      it.bookStatus = pick('bookStatus');
      it.address = pick('address');
      it.memo = pick('memo');
      /* 상태(신청 중 → 선정됨)는 언제나 원격 최신값을 따른다. */
      if (rem.status && rem.status !== it.status) it.status = rem.status;
      else if (!it.status && rem.status) it.status = rem.status;
      if (rem.kind) it.kind = rem.kind;
      if (rem.announce) it.announce = rem.announce;
      if (rem.ratio) it.ratio = rem.ratio;
      if (rem.offers) it.offers = rem.offers;
      if (!it.pin && isNum(rem.lat) && isNum(rem.lng)) {
        it.lat = rem.lat;
        it.lng = rem.lng;
        it.approx = false;
        it.geoLabel = '';
        it.geoStatus = 'ok';
      }
      it.remote = rem;
      updated += 1;
    });
    /* 예전 버전이 localStorage에 남긴 신청 중 항목도 정리한다. */
    const before = state.items.length;
    state.items = state.items.filter((it) => it.status !== 'applied');
    return { added: added, updated: updated, dropped: before - state.items.length };
  }

  function syncMsg(el, text, kind) {
    if (!el) return;
    if (!text) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = text;
    el.classList.toggle('bad', kind === 'bad');
  }

  function renderSync() {
    if (!syncInfoEl) return;
    if (!syncState.on) return;
    const parts = ['선정 ' + syncState.count + '건'];
    if (syncState.generatedAt) parts.push('데이터 ' + syncState.generatedAt.replace('T', ' ').slice(0, 16));
    if (syncState.syncedAt) parts.push(syncState.syncedAt + ' 확인');
    syncInfoEl.textContent = parts.join(' · ');
  }

  function syncShellOk() {
    if (!hasCrypto) {
      syncMsg(syncMsgEl, '이 브라우저에서는 암호화 기능(Web Crypto)을 쓸 수 없습니다. 최신 브라우저에서 열어 주세요.', 'bad');
      return false;
    }
    if (location.protocol === 'file:') {
      syncMsg(syncMsgEl, '연동은 웹 주소(https://)로 열었을 때 동작합니다.', 'bad');
      return false;
    }
    return true;
  }

  async function applyPayload(payload, keyB64) {
    const plain = await decryptWithKey(payload, keyB64);
    const items = Array.isArray(plain.items) ? plain.items : [];
    const res = mergeRemote(items);
    syncState.on = true;
    syncState.count = state.items.length;
    syncState.generatedAt = String(plain.generatedAt || payload.generatedAt || '');
    syncState.syncedAt = new Date().toTimeString().slice(0, 5);
    saveState();
    renderSync();
    renderAll();
    resolvePending();
    const bits = ['선정 ' + state.items.length + '건 자동 연동'];
    if (res.added) bits.push('새로 ' + res.added + '건 추가');
    if (res.dropped) bits.push('신청 중 ' + res.dropped + '건 정리');
    syncMsg(syncMsgEl, bits.join(' · '));
    return res;
  }

  /* 페이지를 열면 곧바로 연동한다. 저장해 둔 열쇠가 지금 파일의 salt와 다르면
     정해진 열쇠로 다시 파생한다(정기 갱신이 파일을 새로 암호화하기 때문). */
  async function syncNow(opts) {
    if (!syncInfoEl) return false;
    if (syncState.busy) return false;
    if (!syncShellOk()) return false;
    syncState.busy = true;
    if (syncRefreshEl) syncRefreshEl.disabled = true;
    if (!syncState.on) syncInfoEl.textContent = '불러오는 중…';
    try {
      const payload = await fetchPayload();
      const store = readKeyStore();
      let done = false;
      if (store && store.salt === payload.salt) {
        try {
          await applyPayload(payload, store.key);
          done = true;
        } catch (e) {
          dropKeyStore();
        }
      }
      if (!done) {
        const keyB64 = await deriveRawKey(AUTO_PW, b64ToBuf(payload.salt));
        await applyPayload(payload, keyB64);
        writeKeyStore(payload.salt, keyB64);
      }
      if (opts && opts.manual) toast('🔄 최신 선정 내역으로 맞췄습니다');
      return true;
    } catch (err) {
      const msg = (err && err.message) ? err.message : '연동에 실패했습니다.';
      syncMsg(syncMsgEl, msg + ' — 저장된 일정으로 표시합니다.', 'bad');
      if (!syncState.on) syncInfoEl.textContent = '연동 대기 — 🔄 새로고침으로 다시 시도해 주세요';
      return false;
    } finally {
      syncState.busy = false;
      if (syncRefreshEl) syncRefreshEl.disabled = false;
    }
  }

  async function syncInit() {
    if (!syncInfoEl) return;
    renderSync();
    await syncNow({});
  }

  function bindSync() {
    if (!syncRefreshEl) return;
    syncRefreshEl.addEventListener('click', () => {
      if (syncState.busy) return;
      syncMsg(syncMsgEl, '');
      syncNow({ manual: true });
    });
  }


  /* ---------------------------------------------------------------- 이벤트 */
  function afterSelChange() {
    saveState();
    if (state.route) computeRoute();
    else renderAll();
  }

  /* 다녀옴 체크/해제 — 즉시 저장하고 달력·리스트·지도·드롭다운을 다시 그린다. */
  function afterVisitedChange(it) {
    if (state.pickId === it.id) state.pickId = null;
    saveState();
    if (state.route) computeRoute();
    else renderAll();
    renderTable(true);        // 입력 중이던 칸이 있어도 바로 다시 그려 즉시 빠지게 한다
    toast(it.visited
      ? '✅ 「' + it.title + '」 다녀온 곳으로 뺐습니다 — ‘다녀온 곳 보기’로 확인'
      : '「' + it.title + '」 다시 목록에 넣었습니다');
  }

  function bind() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.view));
    });

    /* 하위 뷰(달력 · 리스트 · 지도) 전환 */
    const subs = document.getElementById('schedSubtabs');
    if (subs) {
      subs.addEventListener('click', (e) => {
        const btn = e.target.closest('.subtab');
        if (!btn || !btn.dataset.sub) return;
        setSub(btn.dataset.sub);
      });
    }

    const calPrev = document.getElementById('calPrev');
    const calNext = document.getElementById('calNext');
    const calTodayBtn = document.getElementById('calToday');
    if (calPrev) calPrev.addEventListener('click', () => calShift(-1));
    if (calNext) calNext.addEventListener('click', () => calShift(1));
    if (calTodayBtn) calTodayBtn.addEventListener('click', calGoToday);
    if (calDeadlineEl) {
      calDeadlineEl.addEventListener('change', () => {
        state.calDeadline = calDeadlineEl.checked;
        renderCalendar();
      });
    }

    const listChips = document.getElementById('listStatusChips');
    if (listChips) {
      listChips.addEventListener('click', (e) => {
        const btn = e.target.closest('.chip');
        if (!btn) return;
        state.listStatus = btn.dataset.lstatus || 'all';
        listChips.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', b === btn));
        renderTable(true);
      });
    }
    const listAddBtn = document.getElementById('listAdd');
    if (listAddBtn) listAddBtn.addEventListener('click', () => openBookModal(null, {}));

    /* ✅ 다녀온 곳 보기 토글 (달력·리스트·지도 필터 바 공통) */
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vtoggle]');
      if (!btn) return;
      state.showVisited = !state.showVisited;
      renderAll();
      const n = countVisited();
      note(state.showVisited
        ? '다녀온 곳 <b>' + n + '건</b>을 흐리게 표시합니다. 체크를 풀면 다시 목록으로 돌아갑니다.'
        : '다녀온 곳 <b>' + n + '건</b>을 다시 뺐습니다.');
    });

    const statusChips = document.getElementById('statusChips');
    if (statusChips) {
      statusChips.addEventListener('click', (e) => {
        const btn = e.target.closest('.chip');
        if (!btn) return;
        state.status = btn.dataset.status || 'all';
        statusChips.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', b === btn));
        renderAll();
      });
    }

    const selChips = document.getElementById('selChips');
    if (selChips) {
      selChips.addEventListener('click', (e) => {
        const btn = e.target.closest('.chip');
        if (!btn) return;
        const mode = btn.dataset.sel;
        if (mode === 'none') {
          state.items.forEach((it) => { it.sel = false; });
          note('지도·노선 선택을 모두 해제했습니다.');
        } else if (mode === 'selected') {
          state.items.forEach((it) => { it.sel = !isShip(it) && !it.visited && effStatus(it) === 'selected'; });
          note('선정된 체험단만 지도에 올렸습니다. 몇 곳만 남기려면 카드의 체크를 풀어 주세요.');
        } else {
          const ids = {};
          visibleItems().forEach((it) => { ids[it.id] = true; });
          state.items.forEach((it) => { it.sel = !!ids[it.id] && !isShip(it); });
          note('지금 보고 있는 목록의 체험단을 지도에 올렸습니다.');
        }
        state.route = null;
        afterSelChange();
      });
    }

    document.getElementById('dateChips').addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      state.mode = btn.dataset.date;
      document.querySelectorAll('#dateChips .chip').forEach((b) => b.classList.toggle('on', b === btn));
      document.getElementById('datePick').classList.remove('on');
      state.route = null;
      renderAll();
    });

    document.getElementById('datePick').addEventListener('change', (e) => {
      const v = e.target.value;
      if (!v) return;
      state.mode = 'date';
      state.pickDate = v;
      document.querySelectorAll('#dateChips .chip').forEach((b) => b.classList.remove('on'));
      e.target.classList.add('on');
      state.route = null;
      renderAll();
    });

    document.getElementById('routeBtn').addEventListener('click', () => {
      computeRoute();
      if (state.route) {
        note('체크한 <b>' + state.route.ids.length + '곳</b>으로 노선을 계산했습니다. 지도의 초록 선과 번호 순서를 확인하세요.');
      }
    });

    routeClear.addEventListener('click', () => {
      state.route = null;
      renderAll();
      note('경로 표시를 지웠습니다.');
    });

    /* 지도 탭의 '➕ 일정 추가'도 선정된 체험단에서 고르는 같은 모달을 쓴다. */
    document.getElementById('addToggle').addEventListener('click', () => openBookModal(null, {}));

    document.getElementById('exportBtn').addEventListener('click', exportJson);
    document.getElementById('importBtn').addEventListener('click', () => {
      document.getElementById('importFile').click();
    });
    document.getElementById('importFile').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) importJson(file);
      e.target.value = '';
    });

    originSelect.addEventListener('change', () => {
      const v = originSelect.value;
      if (v.indexOf('p:') === 0) {
        const id = v.slice(2);
        const p = PRESETS.find((x) => x.id === id);
        if (p) setOrigin(p.label, p.lat, p.lng, 'preset');
      } else if (v === 'geo') {
        useGeoLocation();
      } else {
        originInput.focus();
      }
    });

    document.getElementById('originApply').addEventListener('click', applyOriginInput);
    originInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyOriginInput();
      }
    });
    document.getElementById('originGeo').addEventListener('click', useGeoLocation);

    listEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sact]');
      if (!btn) return;
      const act = btn.dataset.sact;
      if (act === 'mode-all') {
        state.mode = 'all';
        document.querySelectorAll('#dateChips .chip').forEach((b) => b.classList.toggle('on', b.dataset.date === 'all'));
        renderAll();
        return;
      }
      const card = btn.closest('.sched-card');
      if (!card) return;
      const it = byId(card.dataset.id);
      if (!it) return;
      if (act === 'visited') {
        it.visited = !it.visited;
        afterVisitedChange(it);
      } else if (act === 'reviewed') {
        it.reviewed = !it.reviewed;
        afterChange();
      } else if (act === 'pin') {
        state.pickId = it.id;
        note('지도를 클릭하면 「' + esc(it.title) + '」 위치를 지정합니다. (Esc 취소)');
        renderMapNote(selItems());
        if (map) mapEl.classList.add('picking');
      } else if (act === 'del') {
        state.items = state.items.filter((x) => x.id !== it.id);
        if (state.pickId === it.id) state.pickId = null;
        afterChange();
        toast('일정을 삭제했습니다');
      }
    });

    listEl.addEventListener('change', (e) => {
      const box = e.target.closest('[data-sact="sel"]');
      if (!box) return;
      const card = box.closest('.sched-card');
      const it = card ? byId(card.dataset.id) : null;
      if (!it) return;
      it.sel = box.checked;
      afterSelChange();
    });

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sched-add]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      openSchedModal({
        cid: btn.dataset.cid,
        site: btn.dataset.site,
        title: btn.dataset.title,
        region: btn.dataset.region,
        url: btn.dataset.url,
        deadline: btn.dataset.deadline
      });
    }, true);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeSchedModal();
    });
    document.getElementById('modalCancel').addEventListener('click', closeSchedModal);

    modalForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!modalCtx) return;
      const f = modalForm.elements;
      const res = upsertItem({
        cid: modalCtx.cid,
        site: modalCtx.site,
        title: modalCtx.title,
        url: modalCtx.url,
        deadline: modalCtx.deadline,
        address: f.address.value.trim(),
        date: f.date.value || todayISO(),
        time: f.time.value,
        memo: f.memo.value.trim()
      });
      closeSchedModal();
      afterChange(res);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (bookModal && !bookModal.hidden) { closeBookModal(); return; }
      if (!modal.hidden) { closeSchedModal(); return; }
      if (state.pickId) {
        state.pickId = null;
        mapEl.classList.remove('picking');
        renderMapNote(selItems());
        note('');
      }
    });

    const grid = document.getElementById('grid');
    if (grid && window.MutationObserver) {
      let t = null;
      new MutationObserver(() => {
        clearTimeout(t);
        t = setTimeout(syncCardButtons, 60);
      }).observe(grid, { childList: true });
    }
  }

  function syncCardButtons() {
    const nodes = document.querySelectorAll('[data-sched-add]');
    for (let i = 0; i < nodes.length; i += 1) {
      const btn = nodes[i];
      const cid = btn.dataset.cid;
      const hit = cid ? state.items.find((it) => it.cid === cid) : null;
      btn.classList.toggle('added', !!hit);
      btn.textContent = hit ? '✅ ' + (hit.date ? fmtDate(hit.date) : '예약일 미정') + ' 담김' : '📅 일정 담기';
      btn.title = hit ? '내 일정에 담겨 있습니다 — 눌러서 날짜·메모 수정' : '방문 날짜·시간을 정해 내 일정에 담기';
    }
  }

  function switchTab(name) {
    document.querySelectorAll('.tab-btn').forEach((b) => {
      const on = b.dataset.view === name;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.getElementById('view-finder').hidden = name !== 'finder';
    view.hidden = name !== 'schedule';
    if (name === 'schedule') {
      renderAll();
      setSub(state.sub);
      resolvePending();
      if (map && state.sub === 'map') {
        setTimeout(() => { map.invalidateSize({ animate: false }); renderMap(); }, 120);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  /* --------------------------------------------------------------- 내보내기 */
  function exportJson() {
    const payload = {
      app: 'review-hub',
      version: 1,
      exportedAt: new Date().toISOString(),
      origin: state.origin,
      items: state.items
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'review-hub-일정-' + todayISO() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    note('일정 ' + state.items.length + '건을 JSON 파일로 내려받았습니다.');
  }

  function importJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const d = JSON.parse(String(reader.result));
        const incoming = Array.isArray(d) ? d : (d && Array.isArray(d.items) ? d.items : null);
        if (!incoming) throw new Error('items 배열을 찾지 못했습니다');
        let added = 0;
        let updated = 0;
        incoming.forEach((raw) => {
          if (!raw || !raw.title) return;
          const it = normalizeItem(raw);
          let hit = state.items.find((x) => x.id === it.id) || null;
          if (!hit && it.cid) hit = state.items.find((x) => x.cid === it.cid) || null;
          if (hit) {
            const keepId = hit.id;
            Object.assign(hit, it);
            hit.id = keepId;
            updated += 1;
          } else {
            state.items.push(it);
            added += 1;
          }
        });
        if (d && d.origin && isNum(Number(d.origin.lat))) {
          state.origin = {
            label: d.origin.label || '출발지',
            lat: Number(d.origin.lat),
            lng: Number(d.origin.lng),
            kind: d.origin.kind || 'address'
          };
        }
        saveState();
        renderAll();
        resolvePending();
        note('일정 <b>' + added + '건</b> 추가, <b>' + updated + '건</b> 갱신했습니다.');
      } catch (err) {
        note('JSON을 읽지 못했습니다: ' + esc(err.message));
      }
    };
    reader.readAsText(file);
  }

  /* ------------------------------------------------ 선택 초기값(한 번만) */
  const SEL_INIT_KEY = 'rh-sched-sel-v2';

  function initSelectionDefault() {
    try {
      if (localStorage.getItem(SEL_INIT_KEY)) return;
    } catch (e) { return; }
    state.items.forEach((it) => { it.sel = false; });
    if (state.items.length) saveState();
    try { localStorage.setItem(SEL_INIT_KEY, '1'); } catch (e) { /* 무시 */ }
  }

  /* ------------------------------------------------------------------ 시작 */
  loadState();
  if (state.pruneApplied) { saveState(); state.pruneApplied = false; }   // 예전에 저장된 신청 중 항목 정리
  initSelectionDefault();
  loadSub();
  buildOriginSelect();
  updateOriginUI();
  bind();
  bindCalendar();
  bindTable();
  bindBookModal();
  bindSync();
  renderAll();
  setSub(state.sub);
  syncInit();
  resolvePending();
})();
