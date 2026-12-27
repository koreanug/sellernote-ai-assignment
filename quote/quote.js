// AI 견적 어시스턴트
// 흐름: 문의 메일 → (AI 또는 규칙) 화물 정보 추출 → 담당자 확인·수정 → 코드로 CBM·청구중량·운송방식별 비용 계산 → (AI 또는 템플릿) 회신 메일 작성

const DEFAULT_RATES = {
  "_설명": "샘플 요율(원, 수입 기준). 실제 사용 시 회사 요율표로 교체하세요.",
  "lanes": {
    "CN": { "name": "중국", "air_per_kg": 2800, "lcl_per_rt": 45000, "fcl20": 450000, "fcl40": 810000, "tt_air": "1~2일", "tt_sea": "3~5일" },
    "VN": { "name": "베트남", "air_per_kg": 3500, "lcl_per_rt": 60000, "fcl20": 600000, "fcl40": 1080000, "tt_air": "1~2일", "tt_sea": "7~10일" },
    "JP": { "name": "일본", "air_per_kg": 3000, "lcl_per_rt": 50000, "fcl20": 500000, "fcl40": 900000, "tt_air": "1일", "tt_sea": "3~4일" },
    "US": { "name": "미국", "air_per_kg": 6500, "lcl_per_rt": 120000, "fcl20": 2800000, "fcl40": 3500000, "tt_air": "2~4일", "tt_sea": "18~25일" },
    "DE": { "name": "독일", "air_per_kg": 6000, "lcl_per_rt": 110000, "fcl20": 2600000, "fcl40": 3300000, "tt_air": "2~4일", "tt_sea": "35~45일" }
  },
  "air_min_charge": 70000,
  "local": {
    "air": { "handling": 50000, "do": 30000, "customs": 30000 },
    "lcl": { "cfs_per_rt": 25000, "thc_per_rt": 8000, "do": 40000, "customs": 30000 },
    "fcl20": { "thc": 150000, "do": 50000, "customs": 30000 },
    "fcl40": { "thc": 200000, "do": 50000, "customs": 30000 }
  },
  "air_divisor": 6000,
  "fcl20_capacity_cbm": 28,
  "fcl40_capacity_cbm": 58
};

const CITY_MAP = [
  [/상해|상하이|shanghai/i, "CN", "상해"], [/심천|선전|shenzhen/i, "CN", "심천"], [/청도|칭다오|qingdao/i, "CN", "청도"],
  [/광저우|guangzhou/i, "CN", "광저우"], [/닝보|ningbo/i, "CN", "닝보"], [/천진|톈진|tianjin/i, "CN", "천진"],
  [/호치민|hcm|ho chi minh/i, "VN", "호치민"], [/하노이|hanoi/i, "VN", "하노이"], [/하이퐁|haiphong/i, "VN", "하이퐁"],
  [/도쿄|tokyo/i, "JP", "도쿄"], [/오사카|osaka/i, "JP", "오사카"],
  [/\bLA\b|로스앤젤레스|los angeles|롱비치|long beach/i, "US", "LA"], [/뉴욕|new york/i, "US", "뉴욕"],
  [/함부르크|hamburg/i, "DE", "함부르크"], [/프랑크푸르트|frankfurt/i, "DE", "프랑크푸르트"]
];

// 규칙 기반 추출(데모 모드): 흔한 문의 메일 패턴만 처리
function ruleExtract(text) {
  const out = { origin_country: null, origin_city: null, dest_city: null, items: [], cargo_desc: null, incoterms: null, urgent: false, missing: [] };
  for (const [re, cc, name] of CITY_MAP) { if (re.test(text)) { out.origin_country = cc; out.origin_city = name; break; } }
  const dm = text.match(/(부산|인천|평택|busan|incheon)/i);
  out.dest_city = dm ? ({ busan: "부산", incheon: "인천" }[dm[1].toLowerCase()] || dm[1]) : null;
  const inc = text.match(/\b(EXW|FCA|FOB|CFR|CIF|CPT|CIP|DAP|DDP)\b/i); if (inc) out.incoterms = inc[1].toUpperCase();
  out.urgent = /급|빨리|긴급|urgent|asap/i.test(text);
  const desc = text.match(/(?:품목|품명|item|cargo)\s*[:：]?\s*([^\n,]+)/i); if (desc) out.cargo_desc = desc[1].trim();

  // 줄 단위로 "수량 + 치수 + 중량" 묶음 찾기
  const lines = text.split(/\n|;/);
  for (const ln of lines) {
    const d = ln.match(/(\d+(?:\.\d+)?)\s*[x×*X]\s*(\d+(?:\.\d+)?)\s*[x×*X]\s*(\d+(?:\.\d+)?)\s*(mm|cm|m)?/);
    if (!d) continue;
    let [l, w, h] = [d[1], d[2], d[3]].map(Number);
    const unit = (d[4] || "cm").toLowerCase();
    const f = unit === "mm" ? 0.1 : unit === "m" ? 100 : 1;
    l *= f; w *= f; h *= f;
    const p = ln.match(/(\d+)\s*(ctns?|cartons?|카톤|박스|box(?:es)?|plts?|pallets?|팔레트|개|ea)/i);
    const wEach = ln.match(/(?:각|개당|per\s*(?:ctn|box|carton|pallet)|@)\s*(\d+(?:\.\d+)?)\s*kg/i);
    const wAny = ln.match(/(\d+(?:\.\d+)?)\s*kg/i);
    const pk = p ? +p[1] : 1;
    let wpk = null;
    if (wEach) wpk = +wEach[1];
    else if (wAny) wpk = /총|total|g\.?w/i.test(ln) ? +wAny[1] / pk : +wAny[1];
    out.items.push({ packages: pk, length_cm: l, width_cm: w, height_cm: h, weight_kg_per_pkg: wpk });
  }
  if (!out.origin_country) out.missing.push("출발지");
  if (!out.items.length) out.missing.push("포장 치수");
  if (out.items.some(i => i.weight_kg_per_pkg == null)) out.missing.push("중량");
  return out;
}

async function aiExtract(text) {
  const system = `당신은 국제물류 포워딩사의 견적 담당자를 돕는 AI입니다. 화주의 견적 문의(메일, 메신저, 엑셀 붙여넣기 등)를 읽고 화물 정보를 구조화합니다.
규칙:
- 메일에 없는 값은 지어내지 말고 null로 두고 missing에 사람이 다시 물어볼 항목을 한국어로 적습니다.
- 치수는 cm, 중량은 kg으로 환산합니다. 총중량만 있으면 포장 수로 나눠 weight_kg_per_pkg를 채웁니다.
- origin_country는 CN, VN, JP, US, DE 중 하나(해당 없으면 null)입니다.
출력 스키마:
{"origin_country": "CN|VN|JP|US|DE|null", "origin_city": string|null, "dest_city": string|null,
 "items": [{"packages": number, "length_cm": number, "width_cm": number, "height_cm": number, "weight_kg_per_pkg": number|null}],
 "cargo_desc": string|null, "incoterms": string|null, "urgent": boolean, "missing": [string]}`;
  const d = await AI.json(system, text, 1500);
  d.items = Array.isArray(d.items) ? d.items : [];
  d.missing = Array.isArray(d.missing) ? d.missing : [];
  return d;
}

// 계산은 전부 코드로: AI가 숫자를 만들지 않도록
function calcQuote(sh, R) {
  const lane = R.lanes[sh.origin_country];
  if (!lane) throw new Error("요율표에 없는 출발 국가입니다. 출발지를 확인하세요.");
  let pkgs = 0, cbm = 0, gw = 0, volKg = 0;
  for (const it of sh.items) {
    const p = +it.packages || 0;
    const c = (it.length_cm * it.width_cm * it.height_cm) / 1e6 * p;
    pkgs += p; cbm += c; gw += (+it.weight_kg_per_pkg || 0) * p;
    volKg += (it.length_cm * it.width_cm * it.height_cm) / R.air_divisor * p;
  }
  const chargeKg = Math.ceil(Math.max(gw, volKg) * 2) / 2; // 0.5kg 단위 올림
  const rt = Math.max(1, Math.max(cbm, gw / 1000));
  const L = R.local;
  const opts = [];

  const airFreight = Math.max(R.air_min_charge, chargeKg * lane.air_per_kg);
  opts.push({ mode: "항공", basis: `청구중량 ${fmt.num(chargeKg, 1)}kg × ${fmt.num(lane.air_per_kg)}원`, freight: airFreight,
    local: L.air.handling + L.air.do + L.air.customs, tt: lane.tt_air });

  if (cbm <= 15) {
    opts.push({ mode: "해상 LCL", basis: `${fmt.num(rt, 2)} R/T × ${fmt.num(lane.lcl_per_rt)}원`, freight: rt * lane.lcl_per_rt,
      local: rt * (L.lcl.cfs_per_rt + L.lcl.thc_per_rt) + L.lcl.do + L.lcl.customs, tt: lane.tt_sea });
  }
  if (cbm >= 8) {
    const n20 = Math.ceil(cbm / R.fcl20_capacity_cbm);
    opts.push({ mode: `해상 FCL 20' × ${n20}`, basis: `${n20}대 × ${fmt.num(lane.fcl20)}원`, freight: n20 * lane.fcl20,
      local: n20 * L.fcl20.thc + L.fcl20.do + L.fcl20.customs, tt: lane.tt_sea });
  }
  if (cbm >= 25) {
    const n40 = Math.ceil(cbm / R.fcl40_capacity_cbm);
    opts.push({ mode: `해상 FCL 40' × ${n40}`, basis: `${n40}대 × ${fmt.num(lane.fcl40)}원`, freight: n40 * lane.fcl40,
      local: n40 * L.fcl40.thc + L.fcl40.do + L.fcl40.customs, tt: lane.tt_sea });
  }
  opts.forEach(o => o.total = o.freight + o.local);
  const cheapest = opts.reduce((a, b) => (b.total < a.total ? b : a));
  let rec = cheapest;
  let why = "총비용이 가장 낮습니다.";
  if (sh.urgent) { rec = opts[0]; why = "긴급 요청이라 리드타임이 가장 짧은 항공을 추천합니다."; }
  else if (opts[0].total <= cheapest.total * 1.15 && cheapest !== opts[0]) { rec = opts[0]; why = "항공이 최저가 대비 15% 이내라 리드타임 이점이 더 큽니다."; }
  return { lane, pkgs, cbm, gw, volKg, chargeKg, rt, opts, rec, why };
}

function templateMail(sh, q) {
  const lines = q.opts.map(o => `- ${o.mode}: 약 ${fmt.won(o.total)} (운임 ${fmt.won(o.freight)} + 국내 부대비용 ${fmt.won(o.local)}, 운송기간 ${o.tt})`).join("\n");
  const miss = (sh.missing || []).length ? `\n\n정확한 견적을 위해 아래 내용을 확인 부탁드립니다.\n- ${sh.missing.join("\n- ")}` : "";
  return `안녕하세요, 문의 주셔서 감사합니다.

${q.lane.name} ${sh.origin_city || ""} → ${sh.dest_city || "부산"} 구간 견적 안내드립니다.
화물: ${fmt.num(q.pkgs)}개 / 총중량 ${fmt.num(q.gw, 1)}kg / ${fmt.num(q.cbm, 2)}CBM (항공 청구중량 ${fmt.num(q.chargeKg, 1)}kg)

${lines}

추천: ${q.rec.mode} — ${q.why}${miss}

※ 내륙운송, 관부가세, 검역·인증 비용은 별도이며, 운임은 선적 시점 요율에 따라 변동될 수 있습니다.
진행 원하시면 말씀 주세요. 감사합니다.`;
}

async function aiMail(sh, q) {
  const system = `당신은 포워딩사 영업 담당자입니다. 아래 계산 결과로 화주에게 보낼 한국어 견적 회신 메일을 씁니다.
규칙: 숫자는 주어진 값만 그대로 쓰고 새로 계산하거나 바꾸지 않습니다. 정중하고 간결하게, 추천 운송방식과 이유, 누락 정보 확인 요청, 별도 비용 안내를 포함합니다. 제목 줄을 첫 줄에 "제목: "으로 씁니다.`;
  const data = { 화물: sh, 계산: { 포장수: q.pkgs, 총중량kg: q.gw, CBM: +q.cbm.toFixed(2), 청구중량kg: q.chargeKg,
    옵션: q.opts.map(o => ({ 운송방식: o.mode, 운임: Math.round(o.freight), 부대비용: Math.round(o.local), 합계: Math.round(o.total), 운송기간: o.tt })),
    추천: q.rec.mode, 추천이유: q.why } };
  return AI.call(system, JSON.stringify(data, null, 2), 1200);
}
