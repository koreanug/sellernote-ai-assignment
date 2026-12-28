// 선사 통합 스케줄 조회
// 여러 선사 스케줄을 한 화면(캘린더·리스트·노선)에서 비교. 시연용 가상 선사·가상 선박 데이터를 생성하고,
// 선사에서 받은 스케줄 메일·표를 붙여넣으면 (AI 또는 규칙으로) 읽어 같은 화면에 합칩니다.

const CARRIERS = [
  { code: "BOL", name: "블루오션라인", color: "#2563eb", fleet: ["BLUE HORIZON", "BLUE CORAL", "BLUE MERIDIAN"] },
  { code: "HSL", name: "하버스타", color: "#16a34a", fleet: ["HARBOR STAR", "HARBOR DAWN", "HARBOR GRACE"] },
  { code: "NPX", name: "노스퍼시픽", color: "#7c3aed", fleet: ["NORTH PEARL", "NORTH BREEZE", "NORTH ARROW"] },
  { code: "SWS", name: "씨웨이", color: "#dc2626", fleet: ["SEAWAY ORCHID", "SEAWAY MAPLE", "SEAWAY JADE"] },
  { code: "EAC", name: "이스트아시아", color: "#ea580c", fleet: ["EAST CROWN", "EAST LOTUS", "EAST SUMMIT"] },
  { code: "GML", name: "골든마스트", color: "#a16207", fleet: ["GOLDEN MAST", "GOLDEN TIDE", "GOLDEN WAVE"] },
  { code: "PCS", name: "퍼시픽크레스트", color: "#0d9488", fleet: ["CREST VOYAGER", "CREST AURORA", "CREST HALO"] },
  { code: "MRL", name: "마린루트", color: "#475569", fleet: ["MARINE ROUTE", "MARINE ECHO", "MARINE SPIRIT"] },
  { code: "OCL", name: "오리엔트코스트", color: "#db2777", fleet: ["ORIENT COAST", "ORIENT BLOSSOM", "ORIENT FALCON"] },
  { code: "SKL", name: "스카이라인", color: "#0284c7", fleet: ["SKY ROSE", "SKY CEDAR", "SKY HARMONY"] },
  { code: "JDL", name: "제이드라인", color: "#059669", fleet: ["JADE RIVER", "JADE PHOENIX", "JADE STAR"] },
  { code: "TRL", name: "트라이던트", color: "#9333ea", fleet: ["TRIDENT ONE", "TRIDENT BAY", "TRIDENT GLORY"] },
  { code: "ANC", name: "앵커해운", color: "#b45309", fleet: ["ANCHOR PRIDE", "ANCHOR MIST", "ANCHOR VALE"] },
  { code: "SEA", name: "씨엣지", color: "#be123c", fleet: ["SEA EDGE", "SEA LUMEN", "SEA COMPASS"] },
  { code: "WVL", name: "웨이브라인", color: "#4d7c0f", fleet: ["WAVE RUNNER", "WAVE CREST", "WAVE NOBLE"] }
];
const CMAP = Object.fromEntries(CARRIERS.map(c => [c.code, c]));

const PORTS = {
  PUS: { name: "BUSAN", ko: "부산", tml: ["신항 T1", "신항 T2", "신항 T3", "북항 T1"] },
  INC: { name: "INCHEON", ko: "인천", tml: ["신항 T1", "남항 T1"] },
  SHA: { name: "SHANGHAI", ko: "상해", tml: ["T1", "T2", "T3"] },
  NGB: { name: "NINGBO", ko: "닝보", tml: ["T1", "T2"] },
  SHK: { name: "SHEKOU", ko: "서커우", tml: ["T1", "T2"] },
  TAO: { name: "QINGDAO", ko: "칭다오", tml: ["T1", "T2"] },
  HKG: { name: "HONG KONG", ko: "홍콩", tml: ["T1"] },
  SGN: { name: "HO CHI MINH", ko: "호치민", tml: ["T1", "T2"] },
  HPH: { name: "HAIPHONG", ko: "하이퐁", tml: ["T1"] },
  BKK: { name: "BANGKOK", ko: "방콕", tml: ["T1"] },
  TYO: { name: "TOKYO", ko: "도쿄", tml: ["T1", "T2"] },
  OSA: { name: "OSAKA", ko: "오사카", tml: ["T1"] }
};
// 한국 기준 편도 기본 운송일(직항)
const BASE_TT = { SHA: 2, NGB: 3, SHK: 4, TAO: 2, HKG: 4, SGN: 7, HPH: 5, BKK: 8, TYO: 2, OSA: 2 };
const TS_HUB = { SHA: "PUS", NGB: "SHA", SHK: "HKG", TAO: "SHA", HKG: "SHK", SGN: "HKG", HPH: "HKG", BKK: "SGN", TYO: "OSA", OSA: "TYO" };

function rng(seedStr) { let h = 2166136261; for (const ch of seedStr) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } let t = h >>> 0; return () => { t = (t + 0x6D2B79F5) >>> 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x ^= x + Math.imul(x ^ (x >>> 7), 61 | x); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

function lanePortsOK(pol, pod) { return PORTS[pol] && PORTS[pod] && pol !== pod && ((["PUS", "INC"].includes(pod) && BASE_TT[pol]) || (["PUS", "INC"].includes(pol) && BASE_TT[pod])); }

// ---------- 선사 어댑터 (시연용) ----------
// 실제 운영에서는 각 선사의 스케줄 API·EDI·웹 조회를 서버에서 호출하는 어댑터로 바꿉니다.
// 여기서는 GitHub Pages(정적 사이트)라 같은 형식의 가상 응답을 만들고, 응답 지연도 흉내 냅니다.
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 노선·서비스 레인: 선사별로 이 구간을 어떤 서비스가 무슨 요일, 어느 터미널, 며칠에 가는지
async function adapterLanes(c, pol, pod) {
  await sleep(150 + Math.random() * 350);
  const foreign = BASE_TT[pol] ? pol : pod, ci = CARRIERS.indexOf(c);
  const r = rng(`${c.code}-${pol}-${pod}`);
  if (r() > 0.55) return [];
  const out = [], n = r() > 0.72 ? 2 : 1;
  for (let s = 0; s < n; s++) {
    const ts = r() < 0.22;
    out.push({
      carrier: c.code, service: `${c.code.slice(0, 2)}${String.fromCharCode(65 + ((ci + s) % 6))}${1 + s}`, sIdx: s,
      dow: Math.floor(r() * 7), tt: BASE_TT[foreign] + (ts ? 3 + Math.floor(r() * 3) : Math.floor(r() * 2)),
      polTml: PORTS[pol].tml[Math.floor(r() * PORTS[pol].tml.length)], podTml: PORTS[pod].tml[Math.floor(r() * PORTS[pod].tml.length)],
      route: ts ? "T/S" : "Direct", via: ts ? ([pol, pod].includes(TS_HUB[foreign]) ? "HKG" : TS_HUB[foreign]) : ""
    });
  }
  return out;
}

// 항차 스케줄: 레인 정보 + 해당 월의 실제 선박·항차·마감
async function adapterCalls(c, lanes, pol, pod, year, month) {
  await sleep(200 + Math.random() * 500);
  const rows = [], bound = ["PUS", "INC"].includes(pod) ? "N" : "S", first = new Date(year, month - 1, 1);
  lanes.filter(l => l.carrier === c.code).forEach(l => {
    let d = addDays(first, (l.dow - first.getDay() + 7) % 7), k = 0;
    while (d.getMonth() === month - 1) {
      if (rng(`${c.code}${pol}${pod}${l.sIdx}${ymd(d)}`)() >= 0.06) {   // 6%는 결항(블랭크 세일링)
        const doy = Math.floor((d - new Date(year, 0, 1)) / 864e5) + 1;
        rows.push({ carrier: c.code, vessel: c.fleet[(k + l.sIdx) % c.fleet.length], voyage: `${String(year).slice(2)}${pad(Math.ceil(doy / 7))}${bound}${l.sIdx ? "A" : ""}`,
          service: l.service, pol, polTml: l.polTml, pod, podTml: l.podTml, etd: ymd(d), eta: ymd(addDays(d, l.tt)), tt: l.tt, route: l.route, via: l.via,
          docCut: ymd(addDays(d, -2)) + " 17:00", cargoCut: ymd(addDays(d, -1)) + " 12:00", source: "carrier" });
      }
      d = addDays(d, 7); k++;
    }
  });
  return rows;
}

// ---------- 캐시 ----------
const TTL = { schedule: 30 * 60 * 1000, lanes: 24 * 60 * 60 * 1000 };   // POL/POD 스케줄 30분, 노선·서비스 레인 24시간
const cache = {
  get(key, ttl) { try { const v = JSON.parse(localStorage.getItem(key) || "null"); if (v && Date.now() - v.t < ttl) return v; } catch (e) {} return null; },
  set(key, data) { const v = { t: Date.now(), data }; try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} return v; }
};

// 15개 선사를 병렬 조회. 레인은 24시간, 스케줄은 POL/POD·월 단위 30분 동안 캐시를 씁니다.
async function loadSchedules(pol, pod, year, month, { force = false, onProgress = () => {} } = {}) {
  if (!lanePortsOK(pol, pod)) return { rows: [], lanes: [], meta: null };
  const lk = `lanes:${pol}:${pod}`, sk = `sched:${pol}:${pod}:${year}-${pad(month)}`;
  let L = !force && cache.get(lk, TTL.lanes), S = !force && cache.get(sk, TTL.schedule);
  const meta = { lanesFromCache: !!L, schedFromCache: !!S, failed: [] };
  if (!L) {
    let done = 0;
    const res = await Promise.all(CARRIERS.map(c => adapterLanes(c, pol, pod).catch(() => { meta.failed.push(c.code); return []; })
      .finally(() => onProgress(`노선 정보 조회 중 · ${++done}/${CARRIERS.length} 선사`))));
    L = cache.set(lk, res.flat());
  }
  if (!S) {
    let done = 0;
    const res = await Promise.all(CARRIERS.map(c => adapterCalls(c, L.data, pol, pod, year, month).catch(() => { meta.failed.push(c.code); return []; })
      .finally(() => onProgress(`스케줄 조회 중 · ${++done}/${CARRIERS.length} 선사`))));
    S = cache.set(sk, res.flat());
  }
  meta.lanesAt = L.t; meta.schedAt = S.t;
  return { rows: S.data, lanes: L.data, meta };
}

function isClosed(row, now = new Date()) { return new Date(row.cargoCut.replace(" ", "T")) < now; }

// ---------- 선사 스케줄 메일·표 가져오기 ----------
const IMPORT_SAMPLE = `[SEAWAY] Shanghai → Busan 1월 스케줄 안내드립니다.
SEAWAY ORCHID 2702N / ETD 01/07 / ETA 01/09 / T1 → 신항 T2 / Direct
SEAWAY MAPLE 2703N / ETD 01/14 / ETA 01/16 / T1 → 신항 T2 / Direct
SEAWAY JADE 2704N / ETD 01/21 / ETA 01/26 / T1 → 신항 T2 / T/S HKG
서류마감은 출항 2일 전 17시입니다.`;

function ruleImport(text, ctx) {
  const rows = [];
  const year = ctx.year;
  for (const ln of text.split("\n")) {
    const m = ln.match(/^\s*([A-Z][A-Z .\-]+?)\s+(\d{3,4}[A-Z]?[NSEW]?)\s*\/\s*ETD\s*(\d{1,2})\/(\d{1,2})\s*\/\s*ETA\s*(\d{1,2})\/(\d{1,2})(.*)$/i);
    if (!m) continue;
    const y = (+m[3] < ctx.month - 6) ? year + 1 : year; // 12월에 1월 스케줄을 받으면 다음 해
    const etd = new Date(y, +m[3] - 1, +m[4]), eta = new Date(y, +m[5] - 1, +m[6]);
    if (eta < etd) eta.setFullYear(y + 1);
    const rest = m[7] || "";
    const tml = rest.match(/\/\s*([^/→]+?)\s*→\s*([^/]+?)\s*\//);
    const ts = /t\/?s/i.test(rest);
    const via = ts ? ((rest.match(/T\/?S\s+([A-Z]{3})/i) || [])[1] || "") : "";
    rows.push({ carrier: ctx.carrier, vessel: m[1].trim().toUpperCase(), voyage: m[2].toUpperCase(), service: "IMPORT", pol: ctx.pol, pod: ctx.pod,
      polTml: tml ? tml[1].trim() : "", podTml: tml ? tml[2].trim() : "", etd: ymd(etd), eta: ymd(eta), tt: Math.round((eta - etd) / 864e5),
      route: ts ? "T/S" : "Direct", via, docCut: ymd(addDays(etd, -2)) + " 17:00", cargoCut: ymd(addDays(etd, -1)) + " 12:00", source: "import" });
  }
  return rows;
}

async function aiImport(text, ctx) {
  const system = `당신은 포워딩사 운영 담당자를 돕는 AI입니다. 선사나 파트너가 보낸 스케줄 메일·표를 읽어 항차별 행으로 정리합니다.
규칙: 적힌 값만 옮기고 추정하지 않습니다. 연도가 없으면 기준월 ${ctx.year}년 ${ctx.month}월에서 가장 가까운 날짜로 봅니다(예: 12월 기준으로 1월 일정은 다음 해). ETA가 ETD보다 앞서면 ETA를 다음 해로 봅니다. 날짜는 YYYY-MM-DD.
마감 시간이 적혀 있으면 docCut/cargoCut에 "YYYY-MM-DD HH:MM"으로, 없으면 null.
출력: {"rows":[{"vessel":string,"voyage":string,"etd":"YYYY-MM-DD","eta":"YYYY-MM-DD","polTml":string|null,"podTml":string|null,"route":"Direct|T/S","via":string|null,"docCut":string|null,"cargoCut":string|null}]}`;
  const out = await AI.json(system, text, 2500);
  return (out.rows || []).map(r => {
    const etd = new Date(r.etd), eta = new Date(r.eta);
    return { carrier: ctx.carrier, vessel: (r.vessel || "").toUpperCase(), voyage: r.voyage || "", service: "IMPORT", pol: ctx.pol, pod: ctx.pod,
      polTml: r.polTml || "", podTml: r.podTml || "", etd: r.etd, eta: r.eta, tt: Math.round((eta - etd) / 864e5), route: r.route === "T/S" ? "T/S" : "Direct", via: r.via || "",
      docCut: r.docCut || ymd(addDays(etd, -2)) + " 17:00", cargoCut: r.cargoCut || ymd(addDays(etd, -1)) + " 12:00", source: "import" };
  }).filter(r => r.vessel && r.etd && r.eta);
}

function toCSV(rows) {
  const head = ["선사", "선명", "항차", "서비스", "POL", "POL TML", "POD", "POD TML", "ETD", "ETA", "T/T(일)", "직항/환적", "환적항", "서류마감", "화물마감"];
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return "\ufeff" + [head, ...rows.map(r => [CMAP[r.carrier] ? CMAP[r.carrier].name : r.carrier, r.vessel, r.voyage, r.service, r.pol, r.polTml, r.pod, r.podTml, r.etd, r.eta, r.tt, r.route, r.via, r.docCut, r.cargoCut])]
    .map(a => a.map(q).join(",")).join("\r\n");
}
