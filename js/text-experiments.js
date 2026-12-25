// 교과서 실험·대체 실험 단계 불러오기 (중학교)
// - 실험 자료: js/experiments-m1.js ~ m3.js (source/build-middle-experiments.py로 자동 생성). 용량이 커서 그 학년을 고를 때만 불러옴
// - 교과서·지도서에 실제로 실린 실험만 있음. 실험이 없는 학습 내용에는 불러오기 단추가 나타나지 않음
const TEXT_EXPS = {};       // { m1: [실험, …], … } — 자료 파일이 addTextExps()로 채움
const textExpState = {};    // { m1: 'loading' | 'ok' | 'fail' }
const TEXT_EXP_FIELDS = ['id', 'kind', 'label', 'type', 'title', 'std', 'pub', 'lessons', 'altOf', 'src', 'goal', 'materials', 'steps', 'safety', 'sensorUse', 'sensors', 'sensorNote', 'interval', 'duration'];
function addTextExps(key, rows) {
  TEXT_EXPS[key] = rows.map(r => Object.fromEntries(TEXT_EXP_FIELDS.map((f, i) => [f, r[i]])));
}
const textExpKey = m => (m.level === '중학교' && gradeNum(m.grade) ? `m${gradeNum(m.grade)}` : '');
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
// 그 교과서·단원(영역)에 실린 실험. lessonNo를 주면 그 학습 내용에 실린 것만
function textExpsOf(pub, std, lessonNo = 0, kind = '') {
  return Object.values(TEXT_EXPS).flat().filter(e => e.pub === pub && e.std === std && (!kind || e.kind === kind) && (!lessonNo || e.lessons.includes(Number(lessonNo))));
}
const findTextExp = id => Object.values(TEXT_EXPS).flat().find(e => e.id === id) || null;
const textExpSource = e => `${e.pub} ${e.src}${e.label ? ` ‘${e.label}’` : ''}`;
