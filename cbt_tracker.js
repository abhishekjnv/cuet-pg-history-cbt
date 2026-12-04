/* ============================================================================
 * CUET PG History (HUQP09) — Automatic First-Attempt & Weak-Area Tracker
 * Saves attempt history, section-wise accuracy, question-type accuracy, and
 * weak topics into browser localStorage across all mock tests & PYQs.
 * ========================================================================== */
(function () {
  const STORAGE_KEY = 'cuet_pg_history_records_v1';

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { tests: {} };
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && parsed.tests ? parsed : { tests: {} };
    } catch (e) {
      return { tests: {} };
    }
  }

  function saveStore(store) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      return true;
    } catch (e) {
      return false;
    }
  }

  function normalizeSection(secStr, idx) {
    const s = String(secStr || '').toLowerCase();
    if (s.includes('ancient') || s.includes('प्राचीन')) return 'प्राचीन भारत (Ancient)';
    if (s.includes('medieval') || s.includes('मध्यकालीन')) return 'मध्यकालीन भारत (Medieval)';
    if (s.includes('modern') || s.includes('आधुनिक भारत')) return 'आधुनिक भारत (Modern)';
    if (s.includes('historiography') || s.includes('world') || s.includes('इतिहास-दर्शन') || s.includes('विश्व')) {
      return 'विश्व इतिहास व इतिहास-लेखन';
    }
    if (idx < 23) return 'प्राचीन भारत (Ancient)';
    if (idx < 46) return 'मध्यकालीन भारत (Medieval)';
    if (idx < 68) return 'आधुनिक भारत (Modern)';
    return 'विश्व इतिहास व इतिहास-लेखन';
  }

  function normalizeType(typeStr) {
    const t = String(typeStr || '').toLowerCase();
    if (t.includes('match') || t.includes('सुमेलन')) return 'Match Table (सुमेलन)';
    if (t.includes('multi') || t.includes('बहु')) return 'Multi-Statement (बहु-कथन)';
    if (t.includes('chrono') || t.includes('कालक्रम')) return 'Chronology (कालक्रम)';
    if (t.includes('assertion') || t.includes('अभिकथन')) return 'Assertion-Reason (अभिकथन-तर्क)';
    if (t.includes('official') && t.includes('pyq')) return 'Official PYQ';
    return 'One-Liner (तथ्यात्मक)';
  }

  function detectTestContext() {
    const path = (window.location.pathname || '').split('/').pop() || 'index.html';
    if (typeof ALL_TESTS_DATA !== 'undefined' && typeof currentTestIdx !== 'undefined' && ALL_TESTS_DATA[currentTestIdx]) {
      const t = ALL_TESTS_DATA[currentTestIdx];
      return {
        testId: t.id || `portal_mock_${currentTestIdx + 1}`,
        title: t.title || `Mock Test ${currentTestIdx + 1}`,
        questions: t.questions,
        responses: typeof userSelected !== 'undefined' ? userSelected : []
      };
    }
    const qList = typeof examQuestions !== 'undefined'
      ? examQuestions
      : (typeof QUESTIONS !== 'undefined' ? QUESTIONS : null);
    const resp = typeof userResponses !== 'undefined'
      ? userResponses
      : (typeof userAnswers !== 'undefined' ? userAnswers : null);
    if (!qList || !resp) return null;

    const testId = path.replace(/\.html.*$/i, '') || 'mock_test';
    const h1 = document.querySelector('header h1, .nta-title-block h1');
    const title = h1 ? h1.textContent.trim() : document.title;
    return { testId, title, questions: qList, responses: resp };
  }

  function evaluateAttempt(ctx) {
    const { questions, responses } = ctx;
    let correct = 0, wrong = 0, skipped = 0;
    const secStats = {};
    const typeStats = {};
    const wrongItems = [];

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const userAns = responses[i] ?? null;
      const realAns = q.correct || q.ans;
      const sec = normalizeSection(q.section || q.sec, i);
      const qtype = normalizeType(q.type);

      if (!secStats[sec]) secStats[sec] = { total: 0, correct: 0, wrong: 0, skipped: 0 };
      if (!typeStats[qtype]) typeStats[qtype] = { total: 0, correct: 0, wrong: 0, skipped: 0 };

      secStats[sec].total++;
      typeStats[qtype].total++;

      if (userAns === null || userAns === undefined) {
        skipped++;
        secStats[sec].skipped++;
        typeStats[qtype].skipped++;
      } else if (userAns === realAns) {
        correct++;
        secStats[sec].correct++;
        typeStats[qtype].correct++;
      } else {
        wrong++;
        secStats[sec].wrong++;
        typeStats[qtype].wrong++;
        const rawQ = String(q.question || q.q || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        wrongItems.push({
          qNum: q.id || q.num || (i + 1),
          section: sec,
          type: qtype,
          userAns: userAns,
          correctAns: realAns,
          topic: q.topic || rawQ.slice(0, 90)
        });
      }
    }

    const attempted = correct + wrong;
    const score = (correct * 4) - (wrong * 1);
    const maxScore = questions.length * 4;
    const accuracy = attempted > 0 ? Number(((correct / attempted) * 100).toFixed(1)) : 0;

    return {
      timestamp: new Date().toISOString(),
      score,
      maxScore,
      correct,
      wrong,
      skipped,
      attempted,
      accuracy,
      secStats,
      typeStats,
      wrongItems
    };
  }

  function findWeakestBucket(statsMap) {
    let weakest = null;
    let minAcc = 101;
    Object.keys(statsMap).forEach((k) => {
      const st = statsMap[k];
      const att = st.correct + st.wrong;
      if (att === 0) return;
      const acc = (st.correct / att) * 100;
      if (acc < minAcc) {
        minAcc = acc;
        weakest = { name: k, accuracy: Number(acc.toFixed(1)), wrong: st.wrong, correct: st.correct, attempted: att };
      }
    });
    return weakest;
  }

  function recordCurrentAttempt() {
    const ctx = detectTestContext();
    if (!ctx || !ctx.questions || !ctx.questions.length) return null;

    const result = evaluateAttempt(ctx);
    const store = loadStore();
    const existing = store.tests[ctx.testId];

    if (!existing) {
      store.tests[ctx.testId] = {
        testId: ctx.testId,
        title: ctx.title,
        firstAttempt: result,
        latestAttempt: result,
        attemptCount: 1,
        attempts: [result]
      };
    } else {
      existing.title = ctx.title;
      existing.latestAttempt = result;
      existing.attemptCount = (existing.attemptCount || existing.attempts.length) + 1;
      existing.attempts.push(result);
      if (existing.attempts.length > 20) {
        // Keep firstAttempt separately & retain recent 20
        existing.attempts = [existing.firstAttempt, ...existing.attempts.slice(-19)];
      }
    }

    saveStore(store);
    injectScoreBanner(store.tests[ctx.testId], result);
    return store.tests[ctx.testId];
  }

  function injectScoreBanner(record, currentResult) {
    const modal = document.getElementById('scoreModal') || document.getElementById('scorecardModal');
    if (!modal) return;
    const content = modal.querySelector('.modal-content') || modal.querySelector('.modal-body') || modal;
    let banner = document.getElementById('cbtTrackerBanner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'cbtTrackerBanner';
      banner.style.cssText = 'margin-top:12px; padding:12px 14px; background:#eff6ff; border:1.5px solid #3b82f6; border-radius:8px; font-size:0.86rem; line-height:1.55; color:#1e3a8a;';
      content.appendChild(banner);
    }

    const weakestSec = findWeakestBucket(currentResult.secStats);
    const weakestType = findWeakestBucket(currentResult.typeStats);
    const isFirst = record.attemptCount === 1;

    let html = isFirst
      ? `<strong>📌 First Attempt सहेजा गया!</strong> स्कोर: <strong>${currentResult.score} / ${currentResult.maxScore}</strong> (सटीकता: ${currentResult.accuracy}%)`
      : `<strong>📌 Attempt #${record.attemptCount} सहेजा गया!</strong> आपका <strong>First Attempt स्कोर: ${record.firstAttempt.score} / ${record.firstAttempt.maxScore}</strong>`;

    if (weakestSec) {
      html += `<br/>⚠️ <strong>सबसे कमजोर सेक्शन:</strong> ${weakestSec.name} (${weakestSec.accuracy}% सटीकता, ${weakestSec.wrong} गलत)`;
    }
    if (weakestType) {
      html += `<br/>🎯 <strong>कमजोर प्रश्न-प्रकार:</strong> ${weakestType.name} (${weakestType.accuracy}% सटीकता)`;
    }
    const wList = currentResult.wrongItems || [];
    if (wList.length) {
      html += `<br/>❌ <strong>गलत हुए प्रश्न (${wList.length}):</strong> ${wList.map((w) => `Q.${w.qNum}`).join(', ')}`;
    } else {
      html += `<br/>🌟 <strong>बधाई! एक भी प्रश्न गलत नहीं हुआ!</strong>`;
    }
    html += `<div style="margin-top:8px;"><a href="index.html?openDashboard=1" style="display:inline-block; background:#1d4ed8; color:#fff; text-decoration:none; padding:5px 12px; border-radius:6px; font-weight:700; font-size:0.82rem;">📊 सभी टेस्ट का पूरा रिकॉर्ड व कमजोरियाँ देखें</a></div>`;
    banner.innerHTML = html;
  }

  // Wrap submit functions safely on test pages
  function hookSubmitFunctions() {
    const fnNames = ['submitExam', 'finalizeSubmission', 'finishTest', 'finalSubmitExam'];
    fnNames.forEach((name) => {
      const orig = window[name];
      if (typeof orig === 'function' && !orig.__cbtTracked) {
        const wrapped = function () {
          const ret = orig.apply(this, arguments);
          try {
            recordCurrentAttempt();
          } catch (err) {
            console.warn('cbt_tracker error:', err);
          }
          return ret;
        };
        wrapped.__cbtTracked = true;
        window[name] = wrapped;
      }
    });
  }

  // ================= Portal Dashboard UI (for index.html) =================
  function formatDateShort(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('hi-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch (e) {
      return iso.slice(0, 10);
    }
  }

  function renderAggregateStats(store) {
    const entries = Object.values(store.tests || {});
    entries.sort((a, b) => new Date(b.latestAttempt.timestamp) - new Date(a.latestAttempt.timestamp));

    const aggSec = {};
    const aggType = {};
    let sumFirstScore = 0, bestFirstScore = -999, sumAcc = 0;

    entries.forEach((entry) => {
      const fa = entry.firstAttempt;
      sumFirstScore += fa.score;
      if (fa.score > bestFirstScore) bestFirstScore = fa.score;
      sumAcc += fa.accuracy;

      Object.keys(fa.secStats || {}).forEach((sec) => {
        if (!aggSec[sec]) aggSec[sec] = { total: 0, correct: 0, wrong: 0, skipped: 0 };
        aggSec[sec].total += fa.secStats[sec].total;
        aggSec[sec].correct += fa.secStats[sec].correct;
        aggSec[sec].wrong += fa.secStats[sec].wrong;
        aggSec[sec].skipped += fa.secStats[sec].skipped;
      });
      Object.keys(fa.typeStats || {}).forEach((tp) => {
        if (!aggType[tp]) aggType[tp] = { total: 0, correct: 0, wrong: 0, skipped: 0 };
        aggType[tp].total += fa.typeStats[tp].total;
        aggType[tp].correct += fa.typeStats[tp].correct;
        aggType[tp].wrong += fa.typeStats[tp].wrong;
        aggType[tp].skipped += fa.typeStats[tp].skipped;
      });
    });

    const count = entries.length;
    const avgFirst = count > 0 ? (sumFirstScore / count).toFixed(1) : '0';
    const avgAcc = count > 0 ? (sumAcc / count).toFixed(1) : '0';
    if (count === 0) bestFirstScore = 0;

    const renderBarGroup = (statsObj) => {
      const keys = Object.keys(statsObj);
      if (!keys.length) return '<p style="color:#64748b; font-size:0.88rem;">अभी कोई डेटा उपलब्ध नहीं है।</p>';
      return keys.map((k) => {
        const s = statsObj[k];
        const att = s.correct + s.wrong;
        const acc = att > 0 ? ((s.correct / att) * 100).toFixed(1) : 0;
        const color = acc >= 75 ? '#16a34a' : (acc >= 55 ? '#d97706' : '#dc2626');
        return `
          <div style="margin-bottom:10px;">
            <div style="display:flex; justify-content:space-between; font-size:0.84rem; font-weight:700; margin-bottom:3px;">
              <span>${k}</span>
              <span style="color:${color};">${acc}% (${s.correct} सही / ${s.wrong} गलत)</span>
            </div>
            <div style="background:#e2e8f0; height:9px; border-radius:999px; overflow:hidden;">
              <div style="width:${Math.min(100, Math.max(2, acc))}%; background:${color}; height:100%;"></div>
            </div>
          </div>
        `;
      }).join('');
    };

    const weakestSec = findWeakestBucket(aggSec);
    const weakestType = findWeakestBucket(aggType);

    let diagnosisHtml = '';
    if (count === 0) {
      diagnosisHtml = `
        <div style="background:#fef3c7; border:1px solid #f59e0b; padding:14px; border-radius:8px; color:#92400e; font-size:0.9rem;">
          ℹ️ <strong>अभी कोई टेस्ट रिकॉर्ड नहीं मिला है।</strong><br/>
          अब से जब भी आप कोई मॉक टेस्ट (Mock 01–19) या PYQ (2025/2026) सबमिट करेंगे, तो आपका <strong>First Attempt स्कोर</strong>, <strong>सेक्शन-वार सटीकता</strong> और <strong>कमजोर क्षेत्र</strong> यहाँ स्वतः सेव हो जाएंगे!
        </div>
      `;
    } else {
      diagnosisHtml = `
        <div style="background:#fef2f2; border-left:4px solid #dc2626; padding:12px 14px; border-radius:6px; margin-bottom:14px; font-size:0.88rem; line-height:1.6;">
          <strong>🎯 प्राथमिक कमजोरियाँ (First Attempt आधारित विश्लेषण):</strong><br/>
          ${weakestSec ? `• <strong>सबसे कमजोर विषय क्षेत्र:</strong> <span style="color:#b91c1c; font-weight:800;">${weakestSec.name}</span> (${weakestSec.accuracy}% सटीकता — कुल ${weakestSec.wrong} नेगेटिव प्रश्न)<br/>` : ''}
          ${weakestType ? `• <strong>सबसे कठिन प्रश्न प्रकार:</strong> <span style="color:#b91c1c; font-weight:800;">${weakestType.name}</span> (${weakestType.accuracy}% सटीकता — कुल ${weakestType.wrong} गलत)` : ''}
        </div>
      `;
    }

    const recent10 = entries.slice(0, 10);
    const rowsHtml = recent10.map((e, i) => {
      const fa = e.firstAttempt;
      const wSec = findWeakestBucket(fa.secStats);
      const wrongList = (fa.wrongItems || []);
      const wrongNums = wrongList.length
        ? wrongList.map((w) => `Q.${w.qNum}`).join(', ')
        : 'कोई गलत नहीं';
      const wrongDetailsHtml = wrongList.length
        ? wrongList.map((w) => {
            const ansInfo = (w.userAns && w.correctAns) ? ` <span style="color:#475569;">(आपका: ${w.userAns} | सही: <strong style="color:#15803d;">${w.correctAns}</strong>)</span>` : '';
            return `<div style="padding:4px 0; border-bottom:1px dashed #fecaca;"><strong>Q.${w.qNum}</strong> [${w.section}]${ansInfo} — ${w.topic || ''}</div>`;
          }).join('')
        : '<div style="color:#15803d; font-weight:700;">🎉 इस प्रयास में एक भी प्रश्न गलत नहीं हुआ!</div>';
      const reattemptBtn = (e.attemptCount > 1)
        ? `<br/><button type="button" class="cbt-trim-reattempt" data-testid="${e.testId}" style="margin-top:3px; background:#fef3c7; color:#92400e; border:1px solid #f59e0b; border-radius:4px; padding:1px 5px; font-size:0.7rem; font-weight:700; cursor:pointer;">↺ री-अटेम्प्ट हटाएँ</button>`
        : '';

      return `
        <tr style="border-bottom:1px solid #e2e8f0;">
          <td style="padding:8px 6px; font-weight:700;">${i + 1}. ${e.title}</td>
          <td style="padding:8px 6px; text-align:center; font-weight:800; color:#1d4ed8;">${fa.score} / ${fa.maxScore}</td>
          <td style="padding:8px 6px; text-align:center;">+${fa.correct} / <span style="color:#dc2626;">-${fa.wrong}</span> / ${fa.skipped}</td>
          <td style="padding:8px 6px; text-align:center; font-weight:700;">${fa.accuracy}%</td>
          <td style="padding:8px 6px; font-size:0.8rem; color:#b91c1c;">${wSec ? `${wSec.name} (${wSec.accuracy}%)` : '-'}</td>
          <td style="padding:8px 6px; text-align:center; font-size:0.78rem; color:#64748b;">${formatDateShort(fa.timestamp)}<br/>(${e.attemptCount}x)${reattemptBtn}</td>
        </tr>
        <tr style="background:#fff5f5; border-bottom:1px solid #e2e8f0;">
          <td colspan="6" style="padding:6px 10px; font-size:0.8rem;">
            <details open>
              <summary style="cursor:pointer; font-weight:700; color:#b91c1c;">
                ❌ First Attempt में गलत हुए प्रश्न (${wrongList.length}): ${wrongNums}
              </summary>
              <div style="margin-top:6px; padding:6px 8px; background:#ffffff; border:1px solid #fecaca; border-radius:6px; line-height:1.5;">
                ${wrongDetailsHtml}
              </div>
            </details>
          </td>
        </tr>
      `;
    }).join('');

    return `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:10px; margin-bottom:16px;">
        <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; padding:10px; text-align:center;">
          <div style="font-size:0.75rem; color:#1e40af; font-weight:700;">कुल दिए गए टेस्ट</div>
          <div style="font-size:1.35rem; font-weight:900; color:#1d4ed8;">${count}</div>
        </div>
        <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px; padding:10px; text-align:center;">
          <div style="font-size:0.75rem; color:#166534; font-weight:700;">औसत First Attempt</div>
          <div style="font-size:1.35rem; font-weight:900; color:#15803d;">${avgFirst} / 300</div>
        </div>
        <div style="background:#fefce8; border:1px solid #fef08a; border-radius:8px; padding:10px; text-align:center;">
          <div style="font-size:0.75rem; color:#854d0e; font-weight:700;">सर्वश्रेष्ठ First Attempt</div>
          <div style="font-size:1.35rem; font-weight:900; color:#a16207;">${bestFirstScore} / 300</div>
        </div>
        <div style="background:#f5f3ff; border:1px solid #ddd6fe; border-radius:8px; padding:10px; text-align:center;">
          <div style="font-size:0.75rem; color:#5b21b6; font-weight:700;">औसत सटीकता</div>
          <div style="font-size:1.35rem; font-weight:900; color:#6d28d9;">${avgAcc}%</div>
        </div>
      </div>

      ${diagnosisHtml}

      ${count > 0 ? `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:14px; margin-bottom:16px;">
        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; padding:12px;">
          <h4 style="font-size:0.9rem; color:#0f172a; margin-bottom:10px;">📚 विषय-वार सटीकता (Section Accuracy)</h4>
          ${renderBarGroup(aggSec)}
        </div>
        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; padding:12px;">
          <h4 style="font-size:0.9rem; color:#0f172a; margin-bottom:10px;">🧩 प्रश्न-प्रकार सटीकता (Question Type)</h4>
          ${renderBarGroup(aggType)}
        </div>
      </div>

      <div style="overflow-x:auto; border:1px solid #e2e8f0; border-radius:8px;">
        <table style="width:100%; border-collapse:collapse; font-size:0.84rem;">
          <thead>
            <tr style="background:#f1f5f9; color:#334155;">
              <th style="padding:8px 6px; text-align:left;">टेस्ट का नाम</th>
              <th style="padding:8px 6px;">First Attempt</th>
              <th style="padding:8px 6px;">सही/गलत/छोड़े</th>
              <th style="padding:8px 6px;">सटीकता</th>
              <th style="padding:8px 6px; text-align:left;">कमजोर सेक्शन</th>
              <th style="padding:8px 6px;">तिथि (कुल प्रयास)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      ` : ''}
    `;
  }

  function openTrackerDashboard() {
    let modal = document.getElementById('cbtDashboardModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'cbtDashboardModal';
      modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.68); z-index:10050; display:flex; align-items:center; justify-content:center; padding:14px;';
      modal.innerHTML = `
        <div style="background:#fff; border-radius:12px; max-width:900px; width:100%; max-height:90vh; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 20px 30px rgba(0,0,0,0.35);">
          <div style="background:#0b2545; color:#fff; padding:14px 18px; display:flex; justify-content:space-between; align-items:center;">
            <div>
              <h3 style="font-size:1.05rem; margin:0;">📊 My Performance & Weak Areas Dashboard (First Attempt Tracker)</h3>
              <p style="font-size:0.75rem; color:#cbd5e1; margin-top:2px;">ब्राउज़र में स्वतः सुरक्षित (पिछले 10+ मॉक टेस्ट का पूरा विश्लेषण)</p>
            </div>
            <button id="closeDashBtn" style="background:none; border:none; color:#fff; font-size:1.5rem; cursor:pointer;">&times;</button>
          </div>
          <div id="cbtDashBody" style="padding:16px; overflow-y:auto;"></div>
          <div style="background:#f8fafc; border-top:1px solid #e2e8f0; padding:10px 16px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px;">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button id="copyTrackerReport" style="background:#059669; color:#fff; border:none; padding:7px 12px; border-radius:6px; font-weight:700; font-size:0.82rem; cursor:pointer;">📋 Copy Wrong Questions Report</button>
              <button id="exportTrackerJson" style="background:#0284c7; color:#fff; border:none; padding:7px 12px; border-radius:6px; font-weight:700; font-size:0.82rem; cursor:pointer;">📥 Export Backup (JSON)</button>
              <button id="clearTrackerBtn" style="background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5; padding:7px 12px; border-radius:6px; font-weight:700; font-size:0.82rem; cursor:pointer;">🗑️ रिकॉर्ड रीसेट करें</button>
            </div>
            <button id="closeDashFooterBtn" style="background:#334155; color:#fff; border:none; padding:7px 16px; border-radius:6px; font-weight:700; font-size:0.82rem; cursor:pointer;">बंद करें</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      document.getElementById('closeDashBtn').onclick = () => { modal.style.display = 'none'; };
      document.getElementById('closeDashFooterBtn').onclick = () => { modal.style.display = 'none'; };
      document.getElementById('copyTrackerReport').onclick = () => {
        const st = loadStore();
        const list = Object.values(st.tests || {}).sort((a, b) => new Date(b.latestAttempt.timestamp) - new Date(a.latestAttempt.timestamp));
        if (!list.length) { alert('कोई टेस्ट रिकॉर्ड उपलब्ध नहीं है।'); return; }
        const lines = list.map((e) => {
          const fa = e.firstAttempt;
          const wl = (fa.wrongItems || []).map((w) => `Q.${w.qNum} (${w.section}: ${w.topic})`).join('; ');
          return `• ${e.title} | First Attempt: ${fa.score}/${fa.maxScore} (${fa.accuracy}%) | Wrong (${(fa.wrongItems || []).length}): ${wl || 'None'}`;
        });
        const report = lines.join('\n');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(report).then(() => alert('रिपोर्ट कॉपी हो गई! अब आप इसे चैट में पेस्ट कर सकते हैं।')).catch(() => prompt('नीचे से कॉपी करें:', report));
        } else {
          prompt('नीचे से कॉपी करें:', report);
        }
      };
      document.getElementById('exportTrackerJson').onclick = () => {
        const data = JSON.stringify(loadStore(), null, 2);
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `cuet_pg_history_records_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
      };
      document.getElementById('clearTrackerBtn').onclick = () => {
        if (confirm('क्या आप वाकई सभी सहेजे गए टेस्ट रिकॉर्ड हटाना चाहते हैं?')) {
          localStorage.removeItem(STORAGE_KEY);
          document.getElementById('cbtDashBody').innerHTML = renderAggregateStats(loadStore());
        }
      };
    }
    const dashBody = document.getElementById('cbtDashBody');
    dashBody.innerHTML = renderAggregateStats(loadStore());
    dashBody.querySelectorAll('.cbt-trim-reattempt').forEach((btn) => {
      btn.onclick = () => {
        const tid = btn.getAttribute('data-testid');
        const st = loadStore();
        if (st.tests && st.tests[tid]) {
          st.tests[tid].attempts = [st.tests[tid].firstAttempt];
          st.tests[tid].latestAttempt = st.tests[tid].firstAttempt;
          st.tests[tid].attemptCount = 1;
          saveStore(st);
          openTrackerDashboard();
        }
      };
    });
    modal.style.display = 'flex';
  }

  function injectPortalDashboardButton() {
    // Only on index.html
    const loginCardBox = document.querySelector('#loginOverlay .login-body');
    const store = loadStore();
    const count = Object.keys(store.tests || {}).length;

    if (loginCardBox && !document.getElementById('portalDashBtnTop')) {
      const btnWrap = document.createElement('div');
      btnWrap.style.cssText = 'margin: 0 0 12px 0; text-align:center;';
      btnWrap.innerHTML = `
        <button id="portalDashBtnTop" type="button" style="width:100%; background:linear-gradient(135deg,#0f172a 0%,#334155 100%); color:#fde047; border:2px solid #f59e0b; padding:11px 14px; border-radius:10px; font-weight:800; font-size:0.95em; cursor:pointer; box-shadow:0 3px 8px rgba(15,23,42,0.2);">
          📊 My Performance & Weak Areas Dashboard (${count} Tests Recorded)
        </button>
      `;
      const anchor = loginCardBox.querySelector('div[style*="NTA Gold Standard Master Tests"]')?.parentElement;
      if (anchor) {
        anchor.insertBefore(btnWrap, anchor.firstChild);
      } else {
        loginCardBox.insertBefore(btnWrap, loginCardBox.firstChild);
      }
      document.getElementById('portalDashBtnTop').onclick = openTrackerDashboard;
    }

    const portalHeader = document.querySelector('.nta-header .header-right');
    if (portalHeader && !document.getElementById('portalDashHeaderBtn')) {
      const btn = document.createElement('button');
      btn.id = 'portalDashHeaderBtn';
      btn.type = 'button';
      btn.textContent = `📊 रिकॉर्ड (${count})`;
      btn.style.cssText = 'background:#f59e0b; color:#0b2545; border:none; padding:5px 10px; border-radius:5px; font-weight:800; font-size:0.8em; cursor:pointer;';
      btn.onclick = openTrackerDashboard;
      portalHeader.insertBefore(btn, portalHeader.firstChild);
    }

    if (window.location.search.includes('openDashboard=1')) {
      openTrackerDashboard();
    }
  }

  window.openCBTTrackerDashboard = openTrackerDashboard;

  function boot() {
    hookSubmitFunctions();
    if (document.getElementById('loginOverlay') || typeof ALL_TESTS_DATA !== 'undefined') {
      injectPortalDashboardButton();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
  window.addEventListener('load', hookSubmitFunctions);
})();
