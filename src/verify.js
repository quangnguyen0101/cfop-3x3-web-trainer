import { CubeState, stateFromAlg, invertAlg, tokenize } from './cube.js?v=10';

function isF2LSolved(st) {
  const norm = st.centerNormalized();
  if (!norm) return false;
  if (!norm.crossSolved()) return false;
  return norm.cubies.every((c) => c.home[1] === 1 || c.isCenter || norm.isPieceSolved(c));
}

export function verifyCase(c) {
  const formulas = c.formulas;
  const main = formulas.find((f) => f.kind === 'web-main');
  const issues = [];
  let checked = 0, skipped = 0;

  // 1) Basic round-trip check for every formula
  for (const f of formulas) {
    try {
      const st = new CubeState();
      st.applyAlg(invertAlg(f.alg));
      st.applyAlg(f.alg);
      if (!st.isSolved()) {
        issues.push({ caseId: c.id, formulaId: f.id, label: f.label, alg: f.alg, code: 'roundtrip', detail: '', reason: 'Round-trip nghịch đảo không đưa về cube giải' });
      }
    } catch (e) {
      issues.push({ caseId: c.id, formulaId: f.id, label: f.label, alg: f.alg, code: 'syntax', detail: e.message, reason: `Lỗi cú pháp: ${e.message}` });
    }
  }

  // 2) F2L same-scramble compatibility check (main scramble -> alternative formula)
  if (c.section === 'F2L' && main) {
    const refScramble = stateFromAlg(main.alg, true);
    for (const f of formulas) {
      if (f.id === main.id) continue;
      if (f.kind === 'cc' && f.auf) {
        skipped++;
        continue;
      }
      checked++;
      try {
        const st = refScramble.clone();
        st.applyAlg(f.alg);
        if (!isF2LSolved(st)) {
          issues.push({
            caseId: c.id, formulaId: f.id, label: f.label, alg: f.alg,
            reason: 'Không giải cùng thế F2L với công thức chính',
            code: 'f2lConflict',
            detail: '',
            kind: 'conflict',
          });
        }
      } catch (e) {
        issues.push({ caseId: c.id, formulaId: f.id, label: f.label, alg: f.alg, code: 'exec', detail: e.message, reason: `Lỗi thực thi: ${e.message}` });
      }
    }
  }

  return { issues, checked, skipped };
}

export function verifyAll(data) {
  const allIssues = [];
  let formulas = 0;
  let selfOk = 0;
  let ccMerged = 0;
  let f2lChecked = 0, f2lSkipped = 0, f2lIssues = 0;
  const cases = data.cases;

  // coverage stats
  const bySection = {};
  for (const c of cases) {
    bySection[c.section] = bySection[c.section] || { cases: 0, web: 0, cc: 0, ccMerged: 0, withCC: 0 };
    bySection[c.section].cases++;
    bySection[c.section].web += c.webCount;
    bySection[c.section].cc += c.ccCount;
    bySection[c.section].ccMerged += c.ccMerged || 0;
    ccMerged += c.ccMerged || 0;
    if (c.ccCount > 0) bySection[c.section].withCC++;
  }

  for (const c of cases) {
    const res = verifyCase(c);
    formulas += c.formulas.length;
    f2lChecked += res.checked;
    f2lSkipped += res.skipped;
    for (const iss of res.issues) {
      if (iss.kind === 'conflict') f2lIssues++;
      allIssues.push(iss);
    }
    // count round-trip pass = formulas in case without syntax/roundtrip issues
    const hard = res.issues.filter((i) => i.kind !== 'conflict');
    selfOk += c.formulas.length - hard.length;
  }

  // CC coverage check
  const missingCC = [];
  for (const c of cases) {
    if (c.ccCount < 1) missingCC.push(c.id);
  }

  return {
    totalCases: cases.length,
    totalFormulas: formulas,
    selfOk,
    selfFail: formulas - selfOk,
    ccMerged,
    bySection,
    missingCC,
    f2lChecked, f2lSkipped, f2lIssues,
    issues: allIssues,
  };
}
