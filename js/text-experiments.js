// 교과서 실험·대체 실험 단계 불러오기 (중학교 과학, 고등학교 공통 과목)
// - 실험 자료: js/experiments-m1.js ~ m3.js, experiments-is1.js·is2.js(통합과학), experiments-ex1.js·ex2.js(과학탐구실험)
//   (source/build-text-experiments.py로 자동 생성). 용량이 커서 그 학년·과목을 고를 때만 불러옴
// - 교과서·지도서에 실제로 실린 실험만 있음. 실험이 없는 학습 내용에는 불러오기 단추가 나타나지 않음
const TEXT_EXPS = {};       // { m1: [실험, …], … } — 자료 파일이 addTextExps()로 채움
const textExpState = {};    // { m1: 'loading' | 'ok' | 'fail' }
const TEXT_EXP_FIELDS = ['id', 'kind', 'label', 'type', 'title', 'std', 'pub', 'lessons', 'altOf', 'src', 'goal', 'materials', 'steps', 'safety', 'sensorUse', 'sensors', 'sensorNote', 'interval', 'duration'];
function addTextExps(key, rows) {
  TEXT_EXPS[key] = rows.map(r => Object.fromEntries(TEXT_EXP_FIELDS.map((f, i) => [f, r[i]])));
}
const TEXT_EXP_SUBJECTS = { '통합과학1': 'is1', '통합과학2': 'is2', '과학탐구실험1': 'ex1', '과학탐구실험2': 'ex2' }; // 실험 자료가 있는 고등학교 과목
const textExpKey = m => (m.level === '중학교' && gradeNum(m.grade) ? `m${gradeNum(m.grade)}` : m.level === '고등학교' ? TEXT_EXP_SUBJECTS[m.group] || '' : '');
const APP_VERSION = ((document.currentScript || {}).src || '').split('?')[1] || '';
function loadTextExps(key, done) {
  if (!key || textExpState[key] === 'loading' || textExpState[key] === 'ok') return;
  textExpState[key] = 'loading';
  const s = document.createElement('script');
  s.src = `js/experiments-${key}.js${APP_VERSION ? '?' + APP_VERSION : ''}`;
  const end = ok => { textExpState[key] = ok ? 'ok' : 'fail'; if (!ok) s.remove(); if (done) done(ok); };
  s.onload = () => end(!!TEXT_EXPS[key]);
  s.onerror = () => end(false);
  document.head.appendChild(s);
}
// 그 교과서 단원에 실린 실험. tb = 교과서 단원(textbookUnits의 항목), lessonNo를 주면 그 학습 내용에 실린 것만
// 한 영역을 두 단원으로 나눈 교과서가 있어 단원 순서(실험 id의 숫자)까지 맞춰 봄
const textExpUnit = e => Number(e.id.match(/-(\d+)[ab]\d+$/)[1]);
function textExpsOf(tb, lessonNo = 0, kind = '') {
  if (!tb) return [];
  return Object.values(TEXT_EXPS).flat().filter(e => e.pub === tb.pub && e.std === tb.std && textExpUnit(e) === tb.order && (!kind || e.kind === kind) && (!lessonNo || e.lessons.includes(Number(lessonNo))));
}
const findTextExp = id => Object.values(TEXT_EXPS).flat().find(e => e.id === id) || null;
const textExpSource = e => `${e.pub} ${e.src}${e.label ? ` ‘${e.label}’` : ''}`;
