// 공통: Claude API 호출, API 키 관리, 숫자 포맷
// API 키는 이 브라우저의 sessionStorage에만 저장되며 어떤 서버로도 전송되지 않습니다(Anthropic API 직접 호출).
const AI = {
  key() { try { return sessionStorage.getItem("anthropic_key") || ""; } catch (e) { return ""; } },
  model() { try { return sessionStorage.getItem("anthropic_model") || "claude-haiku-5-5"; } catch (e) { return "claude-haiku-5-5"; } },
  save(key, model) { try { sessionStorage.setItem("anthropic_key", key.trim()); sessionStorage.setItem("anthropic_model", model); } catch (e) {} },
  enabled() { return this.key().startsWith("sk-"); },

  async call(system, content, maxTokens = 2000) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.key(),
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true"
      },
      body: JSON.stringify({ model: this.model(), max_tokens: maxTokens, system, messages: [{ role: "user", content }] })
    });
    if (!res.ok) {
      let msg = res.status + "";
      try { const j = await res.json(); msg += " " + (j.error && j.error.message || ""); } catch (e) {}
      throw new Error("Claude API 오류: " + msg);
    }
    const j = await res.json();
    return j.content.filter(c => c.type === "text").map(c => c.text).join("");
  },

  async json(system, content, maxTokens) {
    const text = await this.call(system + "\n\n반드시 JSON 객체 하나만 출력하세요. 설명 문장이나 코드 블록 표시는 쓰지 마세요.", content, maxTokens);
    const s = text.indexOf("{"), e = text.lastIndexOf("}");
    if (s < 0 || e < 0) throw new Error("AI 응답에서 JSON을 찾지 못했습니다.");
    return JSON.parse(text.slice(s, e + 1));
  }
};

function initKeyBar() {
  const bar = document.getElementById("keybar");
  if (!bar) return;
  bar.innerHTML = `
    <div class="row">
      <div style="flex:3"><label>Anthropic API 키 (선택 · AI 모드)</label>
        <input id="apiKey" type="password" placeholder="sk-ant-... 입력 시 AI 모드, 비워 두면 데모 모드" value="${AI.key()}"></div>
      <div style="flex:1.2"><label>모델</label>
        <select id="apiModel">
          <option value="claude-haiku-5-5">Claude Haiku 5.5 (빠름)</option>
          <option value="claude-sonnet-5-5">Claude Sonnet 5.5 (정확)</option>
        </select></div>
      <div style="flex:0 0 auto;align-self:flex-end"><button class="ghost" id="saveKey">적용</button></div>
    </div>
    <div class="tag" id="modeTag" style="margin-top:6px"></div>`;
  document.getElementById("apiModel").value = AI.model();
  const tag = () => {
    document.getElementById("modeTag").innerHTML = AI.enabled()
      ? '<span class="pill ok">AI 모드</span> 비정형 메일·PDF를 Claude가 읽고, 계산·검증은 코드가 합니다. 키는 이 탭에만 저장됩니다.'
      : '<span class="pill">데모 모드</span> API 키 없이도 샘플로 전체 흐름을 볼 수 있습니다(규칙 기반 추출). 키를 넣으면 자유 형식 입력과 PDF를 Claude가 읽습니다.';
  };
  document.getElementById("saveKey").onclick = () => { AI.save(document.getElementById("apiKey").value, document.getElementById("apiModel").value); tag(); };
  tag();
}

const fmt = {
  won: n => (n == null || isNaN(n)) ? "-" : Math.round(n).toLocaleString("ko-KR") + "원",
  num: (n, d = 0) => (n == null || isNaN(n)) ? "-" : Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }),
};

function num(v) {
  if (v == null) return null;
  if (typeof v === "number") return v;
  const m = String(v).replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function copyText(id, btn) {
  const t = document.getElementById(id).innerText;
  navigator.clipboard.writeText(t).then(() => { const o = btn.textContent; btn.textContent = "복사됨"; setTimeout(() => btn.textContent = o, 1200); });
}

function fileToBase64(file) {
  return new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.onerror = ng; r.readAsDataURL(file); });
}

document.addEventListener("DOMContentLoaded", initKeyBar);
