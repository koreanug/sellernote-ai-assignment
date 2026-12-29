// 고객사 월말청구 상세내역
// 사내 ERP 대신 가상 B/L 데이터로 동작합니다. 실제 운영에서는 fetchErp()를 ERP API(또는 RPA 조회)로 바꾸면 됩니다.

const DEPTS = [
  { key: "SE", name: "해운수출", exp: true },
  { key: "SI", name: "해운수입", exp: false },
  { key: "AE", name: "항공수출", exp: true },
  { key: "AI", name: "항공수입", exp: false }
];
// 가상 고객사: 업종별로 부서 물동량 비중을 다르게 둠 [최소, 추가 범위]
const CUSTOMERS = [
  { code: "C0001", name: "A사(샘플)", biz: "화장품", mix: { SE: [3, 4], SI: [2, 4], AE: [1, 2], AI: [1, 2] } },
  { code: "C0002", name: "B사(샘플)", biz: "전자부품", mix: { SE: [1, 2], SI: [1, 2], AE: [3, 4], AI: [2, 3] } },
  { code: "C0003", name: "C사(샘플)", biz: "가구·생활용품", mix: { SE: [0, 2], SI: [4, 5], AE: [0, 1], AI: [0, 2] } },
  { code: "C0004", name: "D사(샘플)", biz: "식품", mix: { SE: [3, 5], SI: [1, 2], AE: [0, 2], AI: [0, 1] } },
  { code: "C0005", name: "E사(샘플)", biz: "패션·잡화", mix: { SE: [1, 2], SI: [2, 3], AE: [1, 3], AI: [1, 3] } }
];
let CUSTOMER = CUSTOMERS[0];

function seeded(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } let t = h >>> 0;
  return () => { t = (t + 0x6D2B79F5) >>> 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x ^= x + Math.imul(x ^ (x >>> 7), 61 | x); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const p2 = n => String(n).padStart(2, "0");
const ym = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
const ymdS = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const addM = (y, m, k) => { const d = new Date(y, m - 1 + k, 1); return [d.getFullYear(), d.getMonth() + 1]; };
const round100 = n => Math.round(n / 100) * 100;

// ---------- 가상 ERP 데이터 (월별 B/L) ----------
const LANES = { SE: [["INCHEON", "SHANGHAI"], ["BUSAN", "LONG BEACH"], ["INCHEON", "HO CHI MINH"], ["BUSAN", "TOKYO"]],
  SI: [["SHANGHAI", "INCHEON"], ["QINGDAO", "PYEONGTAEK"], ["NINGBO", "BUSAN"]],
  AE: [["ICN", "LAX"], ["ICN", "PVG"], ["ICN", "SGN"]], AI: [["PVG", "ICN"], ["SZX", "ICN"]] };
const PFX = { SE: "SXP", SI: "SIM", AE: "AXP", AI: "AIM" };

function monthRecords(y, m) {
  const r = seeded(`${CUSTOMER.code}-${y}-${m}`), out = [];
  const cnt = Object.fromEntries(Object.entries(CUSTOMER.mix).map(([k, [a, b]]) => [k, a + Math.floor(r() * (b + 1))]));
  const now = new Date();
  Object.entries(cnt).forEach(([dk, n]) => {
    for (let i = 0; i < n; i++) {
      const day = 1 + Math.floor(r() * 27), d = new Date(y, m - 1, day);
      const tt = dk[0] === "S" ? 3 + Math.floor(r() * 18) : 1 + Math.floor(r() * 3);
      const lane = LANES[dk][Math.floor(r() * LANES[dk].length)];
      const exp = dk[1] === "E";
      const big = dk[0] === "A" ? 1 : 1;
      let zero = round100((dk[0] === "S" ? 250000 : 600000) + r() * (dk[0] === "S" ? 2500000 : 9000000) * big);
      let tax = r() < 0.6 ? round100(30000 + r() * 400000) : 0;
      const wfg = !exp && dk[0] === "S" && r() < 0.4 ? round100(20000 + r() * 80000) : 0;
      const duty = !exp && r() < 0.35 ? round100(100000 + r() * 1500000) : 0;
      const etd = ymdS(d), eta = ymdS(new Date(y, m - 1, day + tt));
      const past = new Date(y, m - 1, day) < now;
      const noInvoice = r() < 0.12, noFreight = r() < 0.05;
      const ref = exp ? new Date(y, m - 1, day) : new Date(y, m - 1, day + tt);
      // 계산서 발행: 수출은 대부분 다음 달 초, 수입은 도착 월에 발행
      let taxMonth = null;
      if (!noInvoice && !noFreight && past) {
        const [ty, tm] = exp ? addM(ref.getFullYear(), ref.getMonth() + 1, r() < 0.7 ? 1 : 2) : [ref.getFullYear(), ref.getMonth() + 1];
        if (new Date(ty, tm - 1, 5) <= now || !exp) taxMonth = `${ty}-${p2(tm)}`;
        if (exp && r() < 0.55) taxMonth = null;  // 아직 미발행
      }
      out.push({ dept: dk, bl: `${PFX[dk]}${String(y).slice(2)}${p2(m)}${CUSTOMER.code.slice(-1)}${p2(i + 1)}${Math.floor(r() * 90 + 10)}`, etd, eta, pol: lane[0], pod: lane[1],
        invoice: noInvoice ? null : `INV-${CUSTOMER.code.slice(-2)}${String(y).slice(2)}${p2(m)}-${dk}${p2(i + 1)}`, freight: !noFreight,
        taxMonth, zero: noFreight ? 0 : zero, tax: noFreight ? 0 : tax, wfg, duty });
    }
  });
  return out;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fetchErp(y, m) {               // 실제로는 ERP 조회 자리
  await sleep(500 + Math.random() * 400);
  let all = [];
  for (let k = -3; k <= 1; k++) { const [yy, mm] = addM(y, m, k); all = all.concat(monthRecords(yy, mm)); }
  return all;
}

// ---------- 청구 규칙 ----------
// 수출: ETD 전월 1일 ~ 기준월 말일, 계산서 미발행 + 인보이스 있음
// 수입: 계산서 발행 월 = 기준월
// 이월 LIST: 같은 2달 안에서 인보이스 미생성 또는 운임 미입력
function classify(all, y, m) {
  const [py, pm] = addM(y, m, -1);
  const from = `${py}-${p2(pm)}-01`, to = ymdS(new Date(y, m, 0)), base = `${y}-${p2(m)}`;
  const inWin = r => (DEPTS.find(d => d.key === r.dept).exp ? r.etd : r.eta) >= from && (DEPTS.find(d => d.key === r.dept).exp ? r.etd : r.eta) <= to;
  const bill = {}, carry = [];
  DEPTS.forEach(d => bill[d.key] = []);
  all.forEach(r => {
    const dp = DEPTS.find(d => d.key === r.dept);
    if (inWin(r) && (!r.invoice || !r.freight)) {
      carry.push({ dept: dp.name, bl: r.bl, taxMonth: r.taxMonth ? r.taxMonth : "미 발행", amount: r.freight ? total(r) : null,
        remark: `${!r.freight ? "운임 미입력" : "인보이스 미생성"} · ${dp.exp ? "ETD" : "ETA"} ${(dp.exp ? r.etd : r.eta).replace(/-/g, "")}`, auto: true });
      return;
    }
    if (dp.exp ? (inWin(r) && !r.taxMonth && r.invoice) : r.taxMonth === base) bill[r.dept].push({ ...r, on: true });
  });
  Object.values(bill).forEach(a => a.sort((x, z) => x.etd.localeCompare(z.etd)));
  return { bill, carry, from, to, base };
}
const total = r => r.zero + r.tax + r.wfg + r.duty;

function summary(bill) {
  return DEPTS.map(d => {
    const rows = bill[d.key].filter(r => r.on);
    const s = { dept: d.name, status: d.exp ? "계산서 미발행" : "계산서 발행", zero: 0, tax: 0, wfg: 0, duty: 0, n: rows.length };
    rows.forEach(r => { s.zero += r.zero; s.tax += r.tax; s.wfg += r.wfg; s.duty += r.duty; });
    s.total = s.zero + s.tax + s.wfg + s.duty; return s;
  });
}

function templateMail(sum, carry, base) {
  const t = sum.reduce((a, s) => a + s.total, 0);
  return `제목: [월말청구] ${base} ${CUSTOMER.name} 청구 내역 안내

안녕하세요. ${base} 월말 청구 내역을 안내드립니다.

${sum.filter(s => s.n).map(s => `- ${s.dept}: B/L ${s.n}건, ${s.total.toLocaleString()}원`).join("\n")}
- 총 청구금액(입금 필요 금액): ${t.toLocaleString()}원
${carry.length ? `\n아래 ${carry.length}건은 인보이스 미생성 등으로 다음 달 청구로 이월됩니다.\n${carry.map(c => `- ${c.dept} ${c.bl} (${c.remark})`).join("\n")}\n` : ""}
상세 내역은 첨부 엑셀을 확인 부탁드립니다. 감사합니다.`;
}
async function aiMail(sum, carry, base) {
  const system = `당신은 포워딩사 정산 담당자입니다. 아래 월말 청구 집계로 고객사에 보낼 한국어 청구 안내 메일을 씁니다.
규칙: 숫자는 주어진 값만 쓰고 새로 계산하지 않습니다. 첫 줄은 "제목: ". 부서별 건수·금액, 총 청구금액, 이월 건과 사유, 입금 요청을 간결하게.`;
  return AI.call(system, JSON.stringify({ 고객사: CUSTOMER.name, 기준월: base, 부서별: sum, 총청구: sum.reduce((a, s) => a + s.total, 0), 이월: carry }, null, 1), 1200);
}
