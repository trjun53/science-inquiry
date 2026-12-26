/* 센서 앱에서 내보낸 CSV 읽기
   제조사 앱마다 다른 양식을 알아보고 같은 모양(시행, 가로축, 측정 항목)으로 바꿉니다.
   - 파스코 SPARKvue:      "Date and Time Run 1","Time (s) Run 1","Temperature (°C) Run 1",…  (.txt는 탭으로 구분)
                           한국어 설정은 "x 세트","y 세트","Date and Time 실행 1","Time (s) 실행 1",… (손으로 입력하는 표가 앞에 빈 열로 붙음)
   - 버니어 Graphical Analysis: "데이터 세트 1:시간(s)","데이터 세트 1:온도(°C)",…  (소수점을 쉼표로 고르면 ; 로 구분)
   - 사이언스큐브 Science#: 빈 줄 3개 뒤 Index,Time|Counter|Number|Text,온도,…  (단위 없음)
   - 이지메이커 EZ·ON:     수집시간,센서 1,…  (시각은 10:23:45.120, 단위 없음) / 지능형 과학실 collectDate,… / SD카드 Time,Data0,…
   - 이 앱의 양식:         시간(s),온도(°C),…  또는 조건 이름: 시간(s),조건 이름: 온도(°C),… */

const CSV_VENDORS = {
  pasco: '파스코 SPARKvue', vernier: '버니어 Graphical Analysis', sciencecube: '사이언스큐브 Science#',
  easymaker: '이지메이커 EZ·ON', own: '이 앱의 CSV 양식', other: '일반 CSV',
};
// Science# 파일에는 단위가 없어서, 그 앱이 항목별로 쓰는 기본 단위를 채움 (X축처럼 센서마다 단위가 다른 이름은 비워 둠)
const SCIENCECUBE_UNITS = {
  '°C': ['온도', '기온', '온도A', '온도B', '온도C', '온도D', 'Temperature', 'TemperatureA', 'TemperatureB', 'TemperatureC', 'TemperatureD'],
  V: ['전압', 'Voltage'], N: ['힘', 'Force'], pH: ['pH'], hPa: ['기압', '대기압', 'Pressure'], m: ['거리', 'Distance'], 'm/s': ['속도', '풍속', 'Speed', 'Wind Speed'],
  'mS/cm': ['전도도', 'Conductivity'], ppm: ['이산화탄소', 'CO₂'], lx: ['조도', 'Light', 'Illuminance'], '%': ['산소', '습도', '상대 습도', 'O₂', 'Humidity'],
  mV: ['전극', '심전도', 'Electrode', 'EKG'], 'mg/L': ['용존산소', 'DO'], ppt: ['염분', 'Salinity'], dB: ['데시벨', 'Decibel'], bpm: ['심박수', 'BPM'],
  'µg/m³': ['초미세먼지(PM2.5)', '미세먼지(PM10)', 'PM2.5', 'PM10'], NTU: ['탁도', 'Turbidity'], W: ['전력', 'Power'], J: ['에너지', 'Energy'],
  'µSv/h': ['방사선', 'Radiation'], 'µC': ['전하', 'Charge'], '°': ['풍향', 'Wind Direction'], 'L/s': ['유량', 'Flow'], s: ['시간', 'Time'],
};

/* 파일 바이트 → 글자. 엑셀에서 다시 저장한 한글 파일(CP949)과 유니코드(UTF-16)도 읽음 */
function decodeCsvBytes(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0x50 && b[1] === 0x4b) throw new Error('엑셀(.xlsx)이나 압축(.zip) 파일이에요. 압축 파일은 풀어서 안의 CSV 파일을, 엑셀 파일은 [다른 이름으로 저장]에서 CSV로 바꾼 파일을 올려 주세요.');
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error('엑셀(.xls) 파일이에요. 엑셀의 [다른 이름으로 저장]에서 CSV로 바꾼 뒤 올려 주세요.');
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch (e) { return new TextDecoder('euc-kr').decode(b); }
}

/* 글자 → 칸 나누기 (따옴표 안의 쉼표·줄바꿈, 겹따옴표 처리). 구분 기호는 앞쪽 여러 줄을 보고 고름 */
function csvCells(text, delim) {
  const rows = [];
  let row = [], cur = '', inQ = false;
  const endCell = () => { row.push(cur.trim()); cur = ''; };
  const endRow = () => { endCell(); if (row.some(c => c !== '')) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch !== '"') cur += ch;
      else if (text[i + 1] === '"') { cur += '"'; i++; }
      else inQ = false;
    } else if (ch === '"' && cur.trim() === '') { inQ = true; cur = ''; }
    else if (ch === delim) endCell();
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; endRow(); }
    else cur += ch;
  }
  endRow();
  return rows;
}
function csvTable(text) {
  text = text.replace(/^\uFEFF/, '').replace(/^sep=.\r?\n/i, '');
  const sample = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 40).join('\n');
  // 같은 칸 수로 이어지는 줄이 많은 구분 기호를 고름
  const score = d => {
    const count = {};
    csvCells(sample, d).forEach(r => { if (r.length > 1) count[r.length] = (count[r.length] || 0) + 1; });
    return Math.max(0, ...Object.values(count));
  };
  // 소수점을 쉼표로 쓴 파일(1,5;2,3)은 쉼표로도 나뉘므로, 점수가 같으면 ; 와 탭을 먼저 고름
  const delim = [';', '\t', ','].map(d => [d, score(d)]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = csvCells(text, delim);
  const cells = delim === ',' ? [] : rows.slice(0, 200).flat();
  const comma = cells.some(c => /^[-+]?\d+,\d+$/.test(c)) && !cells.some(c => /^[-+]?\d+\.\d+$/.test(c));
  return { rows, comma };
}

/* 숫자와 시각 */
function csvNumber(s, comma) {
  if (s === undefined || s === '') return null;
  let t = s.replace(/^[−–]/, '-');
  if (comma) t = t.replace(',', '.');
  else if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? Number(t) : null;
}
const CSV_CLOCK = /^(?:(\d{1,4})[-/.]\s?(\d{1,2})[-/.]\s?(\d{1,4})\.?[ T]+)?(오전|오후|AM|PM)?\s*(\d{1,4}):(\d{1,2})(?::(\d{1,2}))?(?:[.,](\d{1,6}))?\s*(AM|PM)?Z?$/i;
const isClock = s => CSV_CLOCK.test(s || '');
// 시각 열 전체 → 처음부터 지난 시간(초)
function clockSeconds(cells) {
  const parts = cells.map(c => {
    const m = CSV_CLOCK.exec(c || '');
    if (!m) return null;
    let day = 0;
    if (m[1]) {
      const [a, b, c2] = [m[1], m[2], m[3]].map(Number);
      const [y, mo, d] = m[1].length === 4 ? [a, b, c2] : [c2, a, b]; // 2026-12-26 또는 12/26/2026
      day = Date.UTC(y, mo - 1, d) / 1000;
    }
    const half = (m[4] || m[9] || '').toUpperCase();
    return { day, a: Number(m[5]), b: Number(m[6]), c: m[7] === undefined ? null : Number(m[7]), f: m[8] || '', half: /오후|PM/.test(half) ? 'pm' : half ? 'am' : '' };
  });
  const ok = parts.filter(Boolean);
  if (!ok.length) return { x: cells.map(() => null), note: '' };
  // 두 칸짜리(12:34)는 분:초인지 시:분인지: 소수점이 있거나 24 이상이면 분:초, 같은 값이 아주 길게 되풀이되면 시:분
  const two = ok.every(p => p.c === null);
  const distinct = new Set(ok.map(p => `${p.a}:${p.b}`)).size;
  const minSec = two && (ok.some(p => p.f || p.a > 23) || ok.length / distinct < 30);
  // 소수 자리: 보통은 .5 = 0.5초. 자릿수를 채우지 않은 밀리초(.5 = 0.005초)로 적는 기기는 소수로 읽으면 시간이 뒤섞이므로 그때만 밀리초로 읽음
  const sec = (p, ms) => {
    const f = p.f ? (ms ? Number(p.f) / 1000 : Number('0.' + p.f)) : 0;
    const h = p.half === 'pm' && p.a < 12 ? p.a + 12 : p.half === 'am' && p.a === 12 ? 0 : p.a;
    return p.day + (two ? (minSec ? p.a * 60 + p.b : h * 3600 + p.b * 60) : h * 3600 + p.b * 60 + p.c) + f;
  };
  const back = arr => arr.reduce((n, v, i) => n + (i && v < arr[i - 1] ? 1 : 0), 0);
  const dec = ok.map(p => sec(p, false));
  const ms = ok.every(p => p.f.length <= 3) && ok.some(p => p.f.length < 3 && p.f) && back(ok.map(p => sec(p, true))) < back(dec);
  let add = 0, prev = null;
  const x = parts.map(p => {
    if (!p) return null;
    let v = sec(p, ms) + add;
    if (prev !== null && !p.day && prev - v > 43200) { v += 86400; add += 86400; } // 자정을 넘김
    prev = v;
    return v;
  });
  return { x, note: two ? `시간 열을 ${minSec ? '분:초로' : '시:분으로'} 읽었어요.` : '' };
}
// 초(또는 분)까지만 적힌 시각은 여러 줄이 같은 값이 되므로, 그 사이를 고르게 나눔
function spreadSame(x) {
  const g = [];
  x.forEach((v, i) => { if (g.length && g[g.length - 1].v === v) g[g.length - 1].n++; else g.push({ v, n: 1, i }); });
  if (x.length < 3 || g.length < 2 || x.length / g.length < 1.5) return false;
  const mid = g.slice(1, -1).map((s, k) => (g[k + 2].v - s.v) / s.n).filter(d => d > 0).sort((a, b) => a - b);
  const step = mid.length ? mid[Math.floor(mid.length / 2)] : (g[1].v - g[0].v) / Math.max(g[0].n, g[1].n);
  g.forEach((s, k) => {
    const next = g[k + 1];
    for (let j = 0; j < s.n; j++) {
      x[s.i + j] = k === 0 ? Math.max(s.v, next.v - step * s.n) + Math.min(step, (next.v - s.v) / s.n) * j
        : next ? s.v + ((next.v - s.v) / s.n) * j : s.v + step * j;
    }
  });
  return true;
}

/* 열 제목 → 이름과 단위 */
const csvUnit = u => {
  const t = u.trim().replace(/^-+$/, '').replace(/μ/g, 'µ').replace(/℃|^deg ?C$/i, '°C').replace(/m\/s(\^2|2)$/, 'm/s²').replace(/^lux$/i, 'lx').replace(/^uS\/cm$/, 'µS/cm');
  return { 초: 's', 분: 'min', 시간: 'h', 밀리초: 'ms', 도: '°C' }[t] ?? t;
};
// 괄호 안이 단위인지: '온습도 센서 (온도)', '소리 센서 (0~100)'의 괄호는 단위가 아님
const isUnitText = u => u.trim().length <= 14 && !/[가-힣]{2,}/.test(u.replace(/^(시간|밀리초)$/, 's')) && !/^\s*[-\d.]+\s*[~-]\s*[\d.]+\s*$/.test(u);
function splitUnit(h) {
  const m = /^(.*?)\s*[([]([^()[\]]*)[)\]]\s*$/.exec(h);
  if (m && isUnitText(m[2])) return { name: m[1].trim(), unit: csvUnit(m[2]) };
  const s = /^(.*\S)\s+(°C|℃|mV|V|mA|A|N|kPa|hPa|ppm|%|lx|lux|dB|mT|µT|m\/s²|m\/s|cm|mm|m|s|ms|min|bpm)$/.exec(h);
  return s ? { name: s[1], unit: csvUnit(s[2]) } : { name: h.trim(), unit: '' };
}
const IS_DATE_HEAD = /^(date\s*(and|&|\/)?\s*time|date|collectdate|timestamp|날짜.*|측정\s*일시|일시)/i;
const IS_TIME_HEAD = /^(elapsed\s*)?time\b|시간|시각|^t$|^경과/i;
const IS_INDEX_HEAD = /^(index|idx|no\.?|#|번호|순번|순서|데이터\s*번호)$/i;
const RUN_TAIL = /\s+((?:run|set|trial|실행|세트|시행)\s*#?\s*\d+)$/i;

// 열 제목마다 시행 이름(앞의 '이름:' 또는 뒤의 'Run 1')을 떼어 냄
function splitRunNames(header) {
  const pre = header.map(h => (/^(.{1,60}):\s*(\S.*)$/.exec(h) || []).slice(1));
  if (header.filter(Boolean).length && header.every((h, i) => !h || pre[i].length)) return header.map((h, i) => (h ? { run: pre[i][0].trim(), head: pre[i][1] } : { run: '', head: '' }));
  // SPARKvue: 'Date and Time <시행>', 'Time (s) <시행>'에서 시행 이름을 알아냄 (이름을 바꾼 시행도)
  const names = new Set();
  header.forEach(h => {
    const m = /^Date and Time\s+(\S.*)$/i.exec(h) || /^(?:time|시간)\s*\([^)]*\)\s+(\S.*)$/i.exec(h) || RUN_TAIL.exec(h);
    if (m) names.add(m[1].trim());
  });
  // 손으로 입력한 표의 열: 'x 세트', 'y Set'
  if (names.size || header.filter(Boolean).every(h => /\s(set|세트)$/i.test(h))) header.forEach(h => { const m = /\s(set|세트)$/i.exec(h); if (m) names.add(m[1]); });
  const list = [...names].sort((a, b) => b.length - a.length);
  return header.map(h => {
    const run = list.find(n => h.endsWith(' ' + n));
    return run ? { run, head: h.slice(0, -run.length).trim() } : { run: '', head: h };
  });
}

function csvVendor(header, heads) {
  const h0 = header[0] || '', h1 = header[1] || '';
  if (header.some(h => /^Date and Time(\s|$)/i.test(h)) || heads.some((c, i) => c.run && !/:/.test(header[i]))) return 'pasco';
  if (heads.some(c => /^(데이터 세트|data set|latest)\s*\d*$/i.test(c.run))) return 'vernier';
  if (/^index$/i.test(h0) && /^(time|counter|number|text)$/i.test(h1)) return 'sciencecube';
  if (/^(수집시간|collectDate)$/i.test(h0) || (/^time$/i.test(h0) && /^data0$/i.test(h1))) return 'easymaker';
  if (/^시간\s*\(s\)$/.test(heads[0] ? heads[0].head : '')) return 'own';
  return 'other';
}

/* CSV 글자 → { vendor, runs: [{ label, mode, xLabel, notes, channels, rows }], notes } */
function parseSensorCsv(text, filename) {
  const { rows, comma } = csvTable(text);
  const num = s => csvNumber(s, comma);
  const isVal = s => num(s) !== null || isClock(s);
  const base = (filename || '파일').replace(/\.[^.]+$/, '');
  const fail = msg => { throw new Error(msg + ' 아래 [CSV 양식 내려받기]로 받은 양식과 비교해 보세요.'); };

  // 측정값이 시작되는 줄: 첫 칸이 숫자나 시각이고 절반 이상이 값인 줄. 없으면 첫 칸이 글자(조건 이름)인 표로 보고 다시 찾음
  const filled = r => r.filter(c => c !== '');
  let start = rows.findIndex(r => { const f = filled(r), n = f.filter(isVal).length; return n >= 2 && n * 2 >= f.length && isVal(f[0]); });
  if (start < 0) start = rows.findIndex((r, i) => { const f = r.slice(1).filter(c => c !== ''); return i > 0 && f.length && f.filter(isVal).length * 2 >= f.length; });
  if (start < 0) fail('숫자 데이터를 찾지 못했습니다.');
  const width = Math.max(...rows.slice(start, start + 50).map(r => r.length));
  let header = start > 0 ? [...rows[start - 1]] : [];
  // 제목 다음 줄에 단위만 따로 적힌 파일
  if (start > 1 && rows[start - 2].length === header.length && filled(header).length && filled(header).every(c => csvUnit(c).length <= 5 && /^(s|ms|min|h|°C|m?V|m?A|N|[kh]?Pa|ppm|%|lx|dB|[mµ]T|[cm]?m|m\/s²?|pH|bpm)$/.test(csvUnit(c.replace(/^[([]|[)\]]$/g, ''))))) {
    header = rows[start - 2].map((h, i) => (header[i] ? `${h}(${header[i].replace(/^[([]|[)\]]$/g, '')})` : h));
  }
  const noHeader = !filled(header).length;
  header = Array.from({ length: width }, (_, i) => (noHeader ? (i === 0 ? '시간(s)' : `값${i}`) : header[i] || ''));
  const heads = splitRunNames(header);
  const vendor = noHeader ? 'other' : rows.slice(0, start).some(r => /^※ 예시 숫자를/.test(r[0])) ? 'own' : csvVendor(header, heads);
  const notes = new Set();

  // 열마다 역할을 정함: 시각·시간 / 번호 / 측정값 / 글자
  const body = rows.slice(start);
  const cols = header.map((h, i) => {
    const { run, head } = heads[i];
    const cells = body.map(r => r[i] || '').filter(c => c !== '');
    const clocks = cells.filter(isClock).length, nums = cells.filter(c => num(c) !== null).length;
    const type = !cells.length ? 'empty' : clocks > cells.length / 2 ? 'clock' : nums ? 'num' : 'text';
    const u = splitUnit(head);
    return { i, run, head, ...u, type, date: IS_DATE_HEAD.test(head), time: type === 'clock' || (type === 'num' && IS_TIME_HEAD.test(head)), index: IS_INDEX_HEAD.test(u.name) };
  }).filter(c => c.type !== 'empty');

  // 시행별로 묶음. 이름이 없으면 시간 열이 다시 나올 때마다 새 시행
  const groups = [];
  const byRun = new Map();
  cols.forEach(c => {
    if (!byRun.has(c.run)) byRun.set(c.run, []);
    byRun.get(c.run).push(c);
  });
  byRun.forEach((list, run) => {
    // 지난 시간(초) 열이 따로 있으면 날짜·시각 열은 쓰지 않음 (SPARKvue의 Date and Time)
    if (list.some(c => c.time && c.type === 'num')) list = list.filter(c => !(c.type === 'clock' || (c.date && c.type === 'text')));
    // 번호 열은 다른 가로축이 있을 때만 뺌
    if (list.length > 2 && list[0].index && (vendor === 'sciencecube' || list.some(c => c.time))) list = list.slice(1);
    // 첫 열이 글자이고 시간 열이 따로 있으면 시간을 가로축으로
    if (list.length > 2 && list[0].type === 'text' && list.some(c => c.time)) list = [...list.filter(c => c.time).slice(0, 1), ...list.filter((c, k) => k && c !== list.find(d => d.time)), list[0]];
    let g = null;
    list.forEach((c, k) => {
      const opens = c.time && g && g.ys.length && c.name === g.x.name && list[k + 1];
      if (!g || opens) groups.push(g = { run, x: c, ys: [] });
      else if (c.time && g.x.index && !g.ys.length) g.x = c;
      else g.ys.push(c);
    });
  });

  // 중간에 글자만 있는 줄(다시 시작 표시 등)에서 자름
  const segs = [[]];
  body.forEach(r => { if (filled(r).some(isVal)) segs[segs.length - 1].push(r); else if (segs[segs.length - 1].length) segs.push([]); });

  const runs = [];
  groups.forEach(g => {
    const ys = g.ys.filter(c => c.type === 'num');
    const memo = g.ys.find(c => c.type === 'text');
    if (!ys.length) return;
    const dropped = g.ys.filter(c => c.type === 'text' && c !== memo).map(c => c.name);
    const isTime = g.x.time || noHeader || !g.x.head;
    if (memo && isTime) dropped.push(memo.name);
    if (dropped.length) notes.add(`숫자가 아닌 열(${dropped.join(', ')})은 빼고 가져왔어요.`);
    const seen = {};
    const channels = ys.map((c, id) => {
      let unit = c.unit, name = c.name || `값${id + 1}`;
      if (!unit) {
        const inner = (/\(([^()]*)\)\s*$/.exec(name) || [])[1] || name; // '온습도 센서 (온도)' → 온도
        if (vendor === 'sciencecube') unit = Object.keys(SCIENCECUBE_UNITS).find(u => SCIENCECUBE_UNITS[u].includes(name)) || '';
        else if (vendor === 'easymaker') unit = /온도$/.test(inner) ? '°C' : /습도$/.test(inner) ? '%' : /이산화\s?탄소$/.test(inner) ? 'ppm' : '';
        if (unit) notes.add('이 파일에는 단위가 적혀 있지 않아 앱의 기본 단위로 채웠어요. 측정할 때 다른 단위를 썼다면 위 칸에서 고치세요.');
        else if (vendor === 'sciencecube' || vendor === 'easymaker') notes.add('파일에 단위가 없어요. 위의 빈칸에 단위를 적고, 이름도 알아보기 쉽게 바꾸세요.');
      }
      const key = `${name}|${unit}`;
      seen[key] = (seen[key] || 0) + 1;
      return { id, name: seen[key] > 1 ? `${name} ${seen[key]}` : name, unit };
    });
    const parts = [];
    segs.forEach(seg => {
      const rs = seg.filter(r => (r[g.x.i] || '') !== '' && ys.some(c => num(r[c.i]) !== null));
      if (!rs.length) return;
      const texts = rs.map(r => r[g.x.i]);
      let x;
      if (g.x.type === 'clock') {
        const t = clockSeconds(texts);
        if (t.note) notes.add(t.note);
        x = t.x;
      } else if (g.x.type === 'num') {
        const k = isTime ? { ms: 0.001, min: 60, h: 3600 }[g.x.unit] || 1 : 1;
        x = texts.map(c => { const v = num(c); return v === null ? null : k === 1 ? v : Number((v * k).toFixed(6)); });
      } else x = texts.map(c => { const m = /^([-+]?\d+(?:\.\d+)?)\s*\S{0,6}$/.exec(c); return m ? Number(m[1]) : null; });
      let list = rs.map((r, i) => ({ x: x[i], ys: ys.map(c => num(r[c.i])), note: g.x.type === 'text' ? texts[i] : memo ? r[memo.i] || '' : '' }));
      // 글자로 된 가로축(물, 소금물 …)은 순서 번호로 놓고 글자는 메모로
      if (g.x.type === 'text' && list.some(p => p.x === null)) list.forEach((p, i) => { p.x = i + 1; });
      list = list.filter(p => p.x !== null);
      if (!list.length) return;
      if (!isTime) { parts.push(list); return; }
      // 시간이 처음 가까이로 되돌아가면 새로 잰 것으로 봄
      let cur = [];
      list.forEach(p => {
        const last = cur.length ? cur[cur.length - 1].x : null;
        if (last !== null && last - p.x > Math.max(1, (last - cur[0].x) / 2)) { parts.push(cur); cur = []; }
        cur.push(p);
      });
      parts.push(cur);
    });
    parts.forEach((list, pi) => {
      if (g.x.type === 'clock') {
        const x = list.map(p => p.x);
        if (spreadSame(x)) notes.add('시각이 초나 분 단위로만 적혀 있어, 같은 시각의 값들은 그 사이에 고르게 놓았어요.');
        list.forEach((p, i) => { p.x = Number((x[i] - x[0]).toFixed(3)); });
      }
      const used = channels.filter((c, k) => list.some(p => p.ys[k] !== null));
      const label = (g.run || base) + (parts.length > 1 ? ` ${pi + 1}` : '');
      const xHead = g.x.index ? '번호' : `${g.x.name}${g.x.unit ? ` (${g.x.unit})` : ''}`;
      runs.push({ label, ...(isTime ? {} : { mode: 'manual', xLabel: vendor === 'sciencecube' ? { counter: '기록 번호', number: '입력값', text: '기록 번호' }[g.x.head.toLowerCase()] || xHead : g.x.type === 'text' ? `${xHead} 번호` : xHead, notes: list.map(p => p.note) }),
        channels: used.map((c, id) => ({ ...c, id })), rows: list.map(p => [p.x, ...used.map(c => p.ys[c.id])]) });
    });
  });
  if (!runs.length) fail('가져올 측정값 열이 없습니다.');
  // 이름 없는 시행이 여럿이면 번호를 붙임
  const same = runs.filter(r => r.label === base);
  if (same.length > 1) same.forEach((r, i) => { r.label = `${base} ${i + 1}`; });
  return { vendor, vendorName: CSV_VENDORS[vendor], runs, notes: [...notes] };
}

if (typeof module !== 'undefined') module.exports = { parseSensorCsv, decodeCsvBytes };
