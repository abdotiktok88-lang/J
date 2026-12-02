// ============================================================================
// ⚡ محرك التحدي اليومي المفتوح بمدة زمنية (Timed Open Daily Challenge)
// ============================================================================

const DC_ADMIN_UID = 'PKa6jATfxnScf9JcjzdlQFvpxGF2';
let dcCurrentData = null;
let dcArchiveData = {};
let dcLoopInterval = null;
let dcLastPhase = null;
let dcPlaying = false;
let dcPlayIdx = 0;
let dcPlayAnswers = {};
let dcPlayTimes = {};
let dcQOpenedAt = 0;
let dcQDeadline = 0;
let dcQLocked = false;
let dcRewardBusy = false;
let dcFinishTried = {};
let dcLocalResult = null;

// دمج نتيجة الطالب المحلية فوراً (حتى لا ينتظر وصول التحديث من السيرفر)
function dcApplyLocalResult() {
    if (!dcCurrentData || !dcLocalResult || !currentUser || !currentUser.phone) return;
    if (dcLocalResult.id !== (dcCurrentData.id || dcCurrentData.startTimeIso) || dcLocalResult.phone !== currentUser.phone) return;
    if (!dcCurrentData.participants) dcCurrentData.participants = {};
    const cur = dcCurrentData.participants[currentUser.phone];
    if (!cur || cur.finished !== true) {
        dcCurrentData.participants[currentUser.phone] = Object.assign({}, cur || {}, dcLocalResult.data);
    }
}

// إعادة تحميل التحدي مرة واحدة من السيرفر ثم إعادة الرسم
function dcRefreshOnce() {
    return db.ref('daily_challenge').once('value').then(snap => {
        if (dcPlaying) return;
        dcCurrentData = snap.exists() ? snap.val() : null;
        renderDailyChallengeScreen();
    });
}

// تنظيف بيانات المشاركين قبل عرضها (حماية XSS)
function dcEsc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function dcSafeAvatar(u) {
    const s = String(u || '');
    return /^(https:\/\/|data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+\/=]+$)/.test(s) ? dcEsc(s) : 'https://img.icons8.com/fluency/96/user-male.png';
}

function dcNow() {
    return (typeof getRealTimeMs === 'function') ? getRealTimeMs() : Date.now();
}
function dcIsAdmin() {
    return !!(typeof auth !== 'undefined' && auth.currentUser && (auth.currentUser.uid === DC_ADMIN_UID || (typeof currentUser !== 'undefined' && currentUser && Array.isArray(currentUser.admin_roles) && currentUser.admin_roles.includes('dc'))));
}
function dcNum(v) {
    const n = parseInt(v, 10);
    return (isFinite(n) && n > 0) ? n : 0;
}
function dcFmtClock(ms) {
    const diff = Math.max(0, ms);
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function dcStorageKey(prefix) {
    return `${prefix}_${(dcCurrentData && (dcCurrentData.id || dcCurrentData.startTimeIso)) || 'x'}_${currentUser.phone}`;
}

// جوائز المراكز الثلاثة الأولى: [{coins, xp}, ...]
function dcGetPrizes(dc) {
    const pr = (dc && dc.prizes) || {};
    return [1, 2, 3].map(i => {
        const p = pr['p' + i] || {};
        return { coins: dcNum(p.coins), xp: dcNum(p.xp) };
    });
}
function dcHasPrizes(dc) {
    return dcGetPrizes(dc).some(p => p.coins > 0 || p.xp > 0);
}
function dcPrizeText(p) {
    const parts = [];
    if (p.coins > 0) parts.push(`${p.coins} 💸`);
    if (p.xp > 0) parts.push(`${p.xp} XP`);
    return parts.length ? parts.join(' + ') : '—';
}

// فتح شاشة التحدي اليومي
function openDailyChallengeView() {
    if (typeof playClickSound === 'function') playClickSound();
    navigateTo('view-daily-challenge', 'التحدي اليومي المفتوح ⚡', 'العب مرة واحدة قبل انتهاء الوقت وتصدّر القائمة');
    initDailyChallengeSync();
}

// التبديل بين تبويبي (التحدي المباشر / التحديات السابقة)
function switchDCTab(tabName, btnEl) {
    if (typeof playClickSound === 'function') playClickSound();
    document.querySelectorAll('#view-daily-challenge .cl-tab-btn').forEach(b => b.classList.remove('active'));
    if (btnEl) btnEl.classList.add('active');

    document.getElementById('dc-tab-live').style.display = (tabName === 'live') ? 'block' : 'none';
    document.getElementById('dc-tab-archive').style.display = (tabName === 'archive') ? 'block' : 'none';

    if (tabName === 'archive') {
        loadDailyChallengeArchive();
    }
}

// المزامنة اللحظية مع Firebase
let dcSyncStarted = false;
function initDailyChallengeSync() {
    if (dcSyncStarted) { renderDailyChallengeScreen(); dcRefreshOnce(); return; }
    dcSyncStarted = true;
    db.ref('daily_challenge').on('value', snap => {
        dcCurrentData = snap.exists() ? snap.val() : null;
        renderDailyChallengeScreen();
    });
}

// تحديد حالة التحدي: idle / waiting / open / ended (بوقت السيرفر)
function getDCComputedState(dc) {
    if (!dc || !dc.title || !Array.isArray(dc.questions) || dc.questions.length === 0) {
        return { phase: 'idle' };
    }
    const now = dcNow();
    const startMs = Date.parse(dc.startTimeIso);
    if (isNaN(startMs)) return { phase: 'idle' };
    const qDurationSec = parseInt(dc.questionDurationSec) || 15;
    const endMs = Number(dc.endAtMs) > 0 ? Number(dc.endAtMs) : startMs + dc.questions.length * qDurationSec * 1000;

    if (dc.status === 'ended' || now >= endMs) return { phase: 'ended', startMs, endMs, qDurationSec, now };
    if (now < startMs) return { phase: 'waiting', startMs, endMs, qDurationSec, now };
    return { phase: 'open', startMs, endMs, qDurationSec, now };
}

// الطالب أنهى اللعب؟
function dcIsFinished(p, totalQs) {
    if (!p) return false;
    if (p.finished === true) return true;
    return p.finished === undefined && (parseInt(p.answeredCount) || 0) >= totalQs && totalQs > 0;
}

// الترتيب: الأعلى درجة ثم الأسرع زمناً (المنتهون فقط)
function dcRankedPlayers(dc) {
    const totalQs = (dc.questions || []).length;
    const obj = dc.participants || {};
    return Object.keys(obj).map(k => Object.assign({ phone: k }, obj[k]))
        .filter(p => dcIsFinished(p, totalQs))
        .sort((a, b) => {
            if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
            if ((a.totalTimeMs || 0) !== (b.totalTimeMs || 0)) return (a.totalTimeMs || 0) - (b.totalTimeMs || 0);
            return (a.finishedAt || 0) - (b.finishedAt || 0);
        });
}

// بانر الجوائز (يظهر للطلاب)
function dcPrizesBannerHtml(dc) {
    if (!dcHasPrizes(dc)) return '';
    const pr = dcGetPrizes(dc);
    const medals = ['🥇', '🥈', '🥉'];
    const cells = pr.map((p, i) => `
        <div style="background: var(--bg-primary); padding: 8px 4px; border-radius: 10px; border: 1px solid var(--border-card);">
            <div style="font-size: 1.1rem;">${medals[i]}</div>
            <div style="font-size: 0.74rem; font-weight: 800; color: var(--accent-gold);">${dcEsc(dcPrizeText(p))}</div>
        </div>`).join('');
    return `
    <div style="margin: 10px 0;">
        <div style="font-size: 0.76rem; font-weight: 800; color: var(--accent-emerald); margin-bottom: 6px;">🎁 جوائز أول 3 مراكز (تُوزع بعد انتهاء الوقت)</div>
        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; text-align: center;">${cells}</div>
    </div>`;
}

// قائمة العشرة الأوائل (لحظية)
function dcTop10Html(dc) {
    // إخفاء مؤقت للأوائل حتى 8:52 م بتوقيت القاهرة (18:52 UTC) ثم تظهر تلقائياً
    if (Date.now() < Date.UTC(2026, 10, 30, 18, 52, 0) && !(typeof currentUser !== 'undefined' && currentUser && currentUser.phone === '01061032507')) {
        return '<p style="text-align:center; color:var(--text-sub); font-size:0.9rem; padding:14px 0;">🙈 الترتيب مخفي حاليا</p>';
    }
    const totalQs = dc.questions.length;
    const top10 = dcRankedPlayers(dc).slice(0, 10);
    if (top10.length === 0) {
        return '<p style="text-align:center; color:var(--text-sub); font-size:0.82rem;">لا أحد أنهى التحدي بعد. كن أول المتصدرين! 🚀</p>';
    }
    let html = '';
    top10.forEach((p, idx) => {
        const rankNum = idx + 1;
        const medal = rankNum === 1 ? '🥇' : (rankNum === 2 ? '🥈' : (rankNum === 3 ? '🥉' : `#${rankNum}`));
        const isMe = currentUser && p.phone === currentUser.phone;
        const secText = ((p.totalTimeMs || 0) / 1000).toFixed(1) + 'ث';
        html += `
        <div class="lb-item ${isMe ? 'is-me' : ''}" style="padding: 10px 12px; margin-bottom: 6px;">
            <div class="lb-rank" style="font-size: 1rem; width: 32px;">${medal}</div>
            <img src="${dcSafeAvatar(p.avatar)}" style="width: 36px; height: 36px; border-radius: 50%; object-fit: cover; border: 1.5px solid var(--accent-gold);">
            <div class="lb-details">
                <div class="lb-name" style="font-size: 0.88rem;">${dcEsc(p.name)} ${isMe ? '(أنت)' : ''}</div>
                <div class="lb-badge" style="font-size: 0.7rem;">⏱️ الزمن: ${secText}</div>
            </div>
            <div class="lb-points" style="font-size: 1rem; color: var(--accent-emerald);">${parseInt(p.score) || 0}/${totalQs}</div>
        </div>`;
    });
    return html;
}

function dcTop10CardHtml(dc, liveLabel) {
    return `
    <div class="auth-card" style="padding: 16px; margin-bottom: 14px; border-color: var(--accent-gold);">
        <h3 style="color: var(--accent-gold); text-align: center; margin: 0 0 4px; font-size: 1.05rem;">🏆 العشرة الأوائل (Top 10)</h3>
        <p style="text-align: center; font-size: 0.74rem; color: var(--text-sub); margin: 0 0 12px;">${liveLabel}</p>
        <div class="leaderboard-list">${dcTop10Html(dc)}</div>
    </div>`;
}

function dcEnsureLoop() {
    if (dcLoopInterval) return;
    dcLoopInterval = setInterval(dcTick, 500);
}
function dcStopLoop() {
    if (dcLoopInterval) { clearInterval(dcLoopInterval); dcLoopInterval = null; }
}

// رسم الشاشة الرئيسية للتحدي
function renderDailyChallengeScreen() {
    const box = document.getElementById('dc-live-container');
    if (!box) return;
    dcApplyLocalResult();
    const state = getDCComputedState(dcCurrentData);
    dcLastPhase = state.phase;

    if (state.phase === 'idle') {
        dcStopLoop();
        dcPlaying = false;
        box.innerHTML = `
        <div class="auth-card" style="text-align: center; padding: 32px 16px;">
            <div style="font-size: 3.2rem; margin-bottom: 10px;">⚡</div>
            <h3 style="color: var(--accent-gold); margin: 0 0 8px;">لا يوجد تحدٍ نشط الآن</h3>
            <p style="color: var(--text-sub); font-size: 0.85rem; line-height: 1.6;">
                ترقب الإعلان عن تحدي اليوم القادم، أو ادخل تبويب <b>"📚 التحديات السابقة"</b> للتدريب على التحديات المنتهية.
            </p>
        </div>`;
        return;
    }

    dcEnsureLoop();

    // أثناء اللعب لا نعيد رسم السؤال عند أي تحديث للقائمة
    if (dcPlaying && state.phase === 'open') return;
    if (dcPlaying && state.phase !== 'open') { dcFinishPlay(); return; }

    const phone = currentUser && currentUser.phone;
    const totalQs = dcCurrentData.questions.length;
    const me = phone && dcCurrentData.participants ? dcCurrentData.participants[phone] : null;

    if (state.phase === 'waiting') {
        const startFormatted = new Date(state.startMs).toLocaleString('ar-EG', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        box.innerHTML = `
        <div class="cl-vs-card" style="border-color: var(--accent-emerald);">
            <span class="pill-badge badge-timer-active" style="margin-bottom: 8px;">⚡ تحدي مفتوح بمدة زمنية</span>
            <h3 style="color: var(--accent-gold); margin: 4px 0 6px; font-size: 1.15rem;">${dcEsc(dcCurrentData.title)}</h3>
            <p style="color: #cbd5e1; font-size: 0.84rem; font-weight: 700; margin-bottom: 12px;">📚 الجزء المقرر: ${dcEsc(dcCurrentData.topic || 'مراجعة عامة')}</p>
            <div style="background: rgba(0,0,0,0.35); border: 1px dashed var(--accent-gold); border-radius: 14px; padding: 12px; margin-bottom: 8px;">
                <div style="font-size: 0.75rem; color: var(--text-sub); margin-bottom: 4px;">يفتح التحدي بعد:</div>
                <div id="dc-start-countdown" style="font-size: 1.9rem; font-weight: 900; color: #ef4444; font-family: monospace;">--:--:--</div>
                <div style="font-size: 0.72rem; color: var(--accent-gold); margin-top: 4px;">📅 ${startFormatted} • ${totalQs} أسئلة</div>
            </div>
            ${dcPrizesBannerHtml(dcCurrentData)}
        </div>`;
        return;
    }

    if (state.phase === 'open') {
        if (me && !dcIsFinished(me, totalQs)) {
            // الطالب بدأ ولم يُنهِ (أغلق الصفحة أثناء اللعب): تُحتسب إجاباته ولا يعيد اللعب
            if (!dcFinishTried[dcStorageKey('dc_fin')]) { dcFinishPlay(); return; }
        }
        if (me) {
            box.innerHTML = dcResultsHtml(state, me);
            return;
        }
        const qSec = state.qDurationSec;
        box.innerHTML = `
        <div class="cl-vs-card" style="border-color: var(--accent-emerald);">
            <span class="pill-badge badge-timer-active" style="margin-bottom: 8px;">⚡ التحدي مفتوح الآن</span>
            <h3 style="color: var(--accent-gold); margin: 4px 0 6px; font-size: 1.15rem;">${dcEsc(dcCurrentData.title)}</h3>
            <p style="color: #cbd5e1; font-size: 0.84rem; font-weight: 700; margin-bottom: 12px;">📚 الجزء المقرر: ${dcEsc(dcCurrentData.topic || 'مراجعة عامة')}</p>
            <div style="background: rgba(0,0,0,0.35); border: 1px dashed var(--accent-gold); border-radius: 14px; padding: 12px; margin-bottom: 8px;">
                <div style="font-size: 0.75rem; color: var(--text-sub); margin-bottom: 4px;">⏳ الوقت المتبقي على انتهاء التحدي:</div>
                <div id="dc-end-countdown" style="font-size: 1.9rem; font-weight: 900; color: #ef4444; font-family: monospace;">--:--:--</div>
                <div style="font-size: 0.72rem; color: var(--accent-gold); margin-top: 4px;">${totalQs} أسئلة • ${qSec} ثانية لكل سؤال • محاولة واحدة فقط</div>
            </div>
            ${dcPrizesBannerHtml(dcCurrentData)}
            <button class="btn-submit" onclick="startDCPlay()" style="margin-top: 6px;">🚀 ابدأ التحدي الآن (مرة واحدة فقط)</button>
        </div>
        <div style="height: 12px;"></div>
        ${dcTop10CardHtml(dcCurrentData, 'ترتيب لحظي: الأعلى درجة ثم الأسرع')}`;
        return;
    }

    // ended
    box.innerHTML = dcResultsHtml(state, me);
    dcMaybeAutoReward();
}

// بدء اللعب (مرة واحدة)
function startDCPlay() {
    if (!currentUser || !currentUser.phone || !dcCurrentData || dcPlaying) return;
    const state = getDCComputedState(dcCurrentData);
    if (state.phase !== 'open') { showTopToast('التحدي غير متاح الآن', 'error'); return; }
    if (typeof playClickSound === 'function') playClickSound();

    const pRef = db.ref(`daily_challenge/participants/${currentUser.phone}`);
    dcPlaying = true; // يمنع إعادة الرسم من إنهاء المحاولة تلقائياً قبل رد السيرفر
    // قفل مؤقت: لا يجوز للمؤقّت (dcTick) أن يعتبر السؤال منتهياً قبل رد السيرفر وعرض السؤال الأول
    dcQLocked = true;
    dcQDeadline = Date.now() + 3600000;
    pRef.transaction(p => {
        if (p) return; // لعب من قبل: إلغاء
        return {
            phone: currentUser.phone,
            name: currentUser.name || 'طالب',
            avatar: currentUser.avatar || 'https://img.icons8.com/fluency/96/user-male.png',
            score: 0,
            totalTimeMs: 0,
            answeredCount: 0,
            finished: false,
            joinedAt: dcNow()
        };
    }).then(res => {
        if (!res || !res.committed) {
            dcPlaying = false;
            showTopToast('لقد لعبت هذا التحدي من قبل', 'error');
            return;
        }
        dcPlaying = true;
        dcPlayIdx = 0;
        dcPlayAnswers = {};
        dcPlayTimes = {};
        try {
            localStorage.setItem(dcStorageKey('dc_answers'), '{}');
            localStorage.setItem(dcStorageKey('dc_times'), '{}');
        } catch (e) {}
        dcRenderPlayQuestion();
        dcEnsureLoop();
    }).catch(() => { dcPlaying = false; showTopToast('تعذر بدء التحدي، حاول مرة أخرى', 'error'); dcRefreshOnce(); });
}

function dcRenderPlayQuestion() {
    const box = document.getElementById('dc-live-container');
    if (!box || !dcCurrentData) return;
    const qIdx = dcPlayIdx;
    const totalQs = dcCurrentData.questions.length;
    const qObj = dcCurrentData.questions[qIdx];
    const qSec = parseInt(dcCurrentData.questionDurationSec) || 15;
    dcQOpenedAt = Date.now();
    dcQDeadline = dcQOpenedAt + qSec * 1000;
    dcQLocked = false;

    let optsHtml = '';
    (qObj.options || []).forEach((optText, idx) => {
        optsHtml += `
        <button class="quiz-option-btn" style="text-align: right;" onclick="dcPlayAnswer(${qIdx}, ${idx})">
            ${optText}
        </button>`;
    });

    box.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; background: var(--bg-secondary); border: 1.5px solid var(--accent-gold); border-radius: 14px; padding: 10px 14px; margin-bottom: 12px;">
        <div>
            <div style="font-size: 0.72rem; color: var(--text-sub); font-weight: 700;">${dcEsc(dcCurrentData.title)}</div>
            <div style="font-size: 0.9rem; font-weight: 900; color: var(--accent-emerald);">السؤال ${qIdx + 1} من ${totalQs}</div>
            <div style="font-size: 0.68rem; color: var(--text-sub);">⏳ ينتهي التحدي بعد <span id="dc-end-countdown" style="font-family: monospace; color: #ef4444;">--:--:--</span></div>
        </div>
        <div id="dc-live-timer" style="font-size: 1.35rem; font-weight: 900; color: #ef4444; background: rgba(239,68,68,0.12); padding: 4px 12px; border-radius: 10px; border: 1px solid rgba(239,68,68,0.3);">
            ${qSec}s
        </div>
    </div>
    <div class="auth-card" style="padding: 16px;">
        <h4 style="font-size: 0.98rem; line-height: 1.65; margin: 0 0 14px; color: var(--text-main);">${qObj.q}</h4>
        <div id="dc-live-options" style="display: flex; flex-direction: column; gap: 9px;">${optsHtml}</div>
        <div id="dc-live-msg" style="text-align: center; font-size: 0.8rem; font-weight: 800; color: var(--accent-gold); margin-top: 12px;">⚡ أجب بسرعة! السرعة تحسم التعادل</div>
    </div>`;
}

// تسجيل إجابة (selectedIdx = null عند انتهاء وقت السؤال)
function dcPlayAnswer(qIdx, selectedIdx) {
    if (!dcPlaying || dcQLocked || qIdx !== dcPlayIdx) return;
    dcQLocked = true;
    if (selectedIdx !== null && typeof playClickSound === 'function') playClickSound();

    const qSec = parseInt(dcCurrentData.questionDurationSec) || 15;
    const timeTakenMs = (selectedIdx === null) ? qSec * 1000 : Math.min(qSec * 1000, Math.max(200, Date.now() - dcQOpenedAt));
    if (selectedIdx !== null) dcPlayAnswers[qIdx] = selectedIdx;
    dcPlayTimes[qIdx] = timeTakenMs;
    try {
        localStorage.setItem(dcStorageKey('dc_answers'), JSON.stringify(dcPlayAnswers));
        localStorage.setItem(dcStorageKey('dc_times'), JSON.stringify(dcPlayTimes));
    } catch (e) {}

    document.querySelectorAll('#dc-live-options .quiz-option-btn').forEach((b, i) => {
        b.disabled = true;
        if (i === selectedIdx) {
            b.style.borderColor = 'var(--accent-gold)';
            b.style.background = 'rgba(212, 175, 55, 0.25)';
        } else {
            b.style.opacity = '0.45';
        }
    });

    setTimeout(() => {
        if (!dcPlaying) return;
        if (dcPlayIdx + 1 >= dcCurrentData.questions.length) {
            dcFinishPlay();
        } else {
            dcPlayIdx++;
            dcRenderPlayQuestion();
        }
    }, 350);
}

// إنهاء اللعب وتسجيل النتيجة (مرة واحدة) ثم قفل المحاولة
function dcFinishPlay() {
    if (!currentUser || !currentUser.phone || !dcCurrentData) return;
    const dc = dcCurrentData;
    const total = dc.questions.length;
    const qSec = parseInt(dc.questionDurationSec) || 15;

    let answers = dcPlayAnswers, times = dcPlayTimes;
    if (!dcPlaying) {
        try {
            answers = JSON.parse(localStorage.getItem(dcStorageKey('dc_answers')) || '{}');
            times = JSON.parse(localStorage.getItem(dcStorageKey('dc_times')) || '{}');
        } catch (e) { answers = {}; times = {}; }
    }
    dcPlaying = false;
    dcQLocked = true;
    dcFinishTried[dcStorageKey('dc_fin')] = true;

    let score = 0, totalTimeMs = 0, answered = 0;
    dc.questions.forEach((q, i) => {
        if (answers[i] !== undefined) {
            answered++;
            if (answers[i] === q.ans) score++;
        }
        totalTimeMs += Math.min(qSec * 1000, parseInt(times[i]) || qSec * 1000);
    });

    const finishData = {
        score: score,
        totalTimeMs: totalTimeMs,
        answeredCount: answered,
        finished: true,
        finishedAt: dcNow()
    };
    dcLocalResult = {
        id: dc.id || dc.startTimeIso,
        phone: currentUser.phone,
        data: Object.assign({
            phone: currentUser.phone,
            name: currentUser.name || 'طالب',
            avatar: currentUser.avatar || 'https://img.icons8.com/fluency/96/user-male.png'
        }, finishData)
    };
    const pRef = db.ref(`daily_challenge/participants/${currentUser.phone}`);
    pRef.update(finishData).then(() => {
        if (typeof playSuccessSound === 'function') playSuccessSound();
        dcRefreshOnce();
    }).catch(() => {
        dcLocalResult = null;
        showTopToast('تعذر تسجيل النتيجة (قد يكون الوقت انتهى)', 'error');
        dcRefreshOnce();
    });
    renderDailyChallengeScreen();
}

// حلقة التحديث (عدادات + الانتقال بين المراحل + قفل اللعب عند انتهاء الوقت)
function dcTick() {
    if (!dcCurrentData) { dcStopLoop(); return; }
    const state = getDCComputedState(dcCurrentData);

    if (dcPlaying) {
        if (state.phase !== 'open') { dcFinishPlay(); return; }
        const endEl = document.getElementById('dc-end-countdown');
        if (endEl) endEl.innerText = dcFmtClock(state.endMs - state.now);
        const left = Math.max(0, Math.ceil((dcQDeadline - Date.now()) / 1000));
        const timerEl = document.getElementById('dc-live-timer');
        if (timerEl) timerEl.innerText = `${left}s`;
        if (left <= 0 && !dcQLocked) dcPlayAnswer(dcPlayIdx, null);
        return;
    }

    if (state.phase !== dcLastPhase) { renderDailyChallengeScreen(); return; }
    if (state.phase === 'waiting') {
        const el = document.getElementById('dc-start-countdown');
        if (el) el.innerText = dcFmtClock(state.startMs - state.now);
    } else if (state.phase === 'open') {
        const el = document.getElementById('dc-end-countdown');
        if (el) el.innerText = dcFmtClock(state.endMs - state.now);
    } else if (state.phase === 'ended') {
        dcStopLoop();
    }
}

// شاشة النتائج (الطالب أنهى اللعب أو انتهى الوقت): الأوائل + بطاقتي + مراجعة الأخطاء + الجوائز
function dcResultsHtml(state, me) {
    const dc = dcCurrentData;
    const totalQs = dc.questions.length;
    const ranked = dcRankedPlayers(dc);
    const isEnded = state.phase === 'ended';
    let headHtml = '';
    let myCard = '';
    let mistakesHtml = '';

    if (!isEnded) {
        headHtml = `
        <div class="auth-card" style="text-align: center; padding: 12px; margin-bottom: 14px; border-color: var(--accent-gold);">
            <div style="font-size: 0.78rem; color: var(--text-sub);">✅ سجّلنا محاولتك. التحدي ما زال مفتوحاً للآخرين، والجوائز تُوزع بعد انتهاء الوقت:</div>
            <div id="dc-end-countdown" style="font-size: 1.6rem; font-weight: 900; color: #ef4444; font-family: monospace;">--:--:--</div>
            ${dcPrizesBannerHtml(dc)}
        </div>`;
    } else {
        headHtml = `
        <div class="auth-card" style="text-align: center; padding: 12px; margin-bottom: 14px; border-color: var(--accent-gold);">
            <div style="font-size: 0.85rem; font-weight: 800; color: var(--accent-gold);">🏁 انتهى وقت التحدي</div>
            ${dcPrizesBannerHtml(dc)}
        </div>`;
    }

    if (currentUser && currentUser.phone && me && dcIsFinished(me, totalQs)) {
        const myIndex = ranked.findIndex(p => p.phone === currentUser.phone);
        const myRank = myIndex + 1;
        let savedMap = {};
        try { savedMap = JSON.parse(localStorage.getItem(dcStorageKey('dc_answers')) || '{}'); } catch (e) {}

        let prizeLine = '';
        if (isEnded && myRank >= 1 && myRank <= 3 && dcHasPrizes(dc)) {
            const prize = dcGetPrizes(dc)[myRank - 1];
            if (me.rewarded === true) {
                prizeLine = `<div style="margin-top: 10px; font-weight: 900; color: var(--accent-emerald);">🎁 تم إضافة جائزتك (المركز ${myRank}): ${dcEsc(dcPrizeText(prize))}</div>`;
            } else if (dc.rewarded === true) {
                prizeLine = `<div style="margin-top: 10px; font-weight: 800; color: var(--text-sub);">تم توزيع الجوائز.</div>`;
            } else {
                prizeLine = `<div style="margin-top: 10px; font-weight: 800; color: var(--accent-gold);">🎁 مبروك! جائزتك (المركز ${myRank}): ${dcEsc(dcPrizeText(prize))} — جاري التوزيع قريباً</div>`;
            }
        }

        myCard = `
        <div class="auth-card" style="border: 1.5px solid var(--accent-emerald); background: linear-gradient(135deg, rgba(16,185,129,0.12), var(--bg-secondary)); margin-bottom: 14px; text-align: center; padding: 14px;">
            <div style="font-size: 0.78rem; color: var(--accent-emerald); font-weight: 900; margin-bottom: 4px;">🔒 بطاقة نتيجتك الخاصة (تظهر لك وحدك)</div>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 10px;">
                <div style="background: var(--bg-primary); padding: 10px 6px; border-radius: 12px; border: 1px solid var(--border-card);">
                    <div style="font-size: 1.25rem; font-weight: 900; color: var(--accent-gold);">#${myRank}</div>
                    <div style="font-size: 0.68rem; color: var(--text-sub);">ترتيبك الحالي من ${ranked.length}</div>
                </div>
                <div style="background: var(--bg-primary); padding: 10px 6px; border-radius: 12px; border: 1px solid var(--border-card);">
                    <div style="font-size: 1.25rem; font-weight: 900; color: var(--accent-emerald);">${parseInt(me.score) || 0}/${totalQs}</div>
                    <div style="font-size: 0.68rem; color: var(--text-sub);">إجاباتك الصحيحة</div>
                </div>
                <div style="background: var(--bg-primary); padding: 10px 6px; border-radius: 12px; border: 1px solid var(--border-card);">
                    <div style="font-size: 1.25rem; font-weight: 900; color: var(--text-main);">${((me.totalTimeMs || 0) / 1000).toFixed(1)}ث</div>
                    <div style="font-size: 0.68rem; color: var(--text-sub);">إجمالي سرعتك</div>
                </div>
            </div>
            ${prizeLine}
        </div>`;

        // مراجعة الأخطاء بعد الحل مباشرة (كما كانت)
        let wrongItems = '';
        dc.questions.forEach((q, idx) => {
            const uAnsIdx = savedMap[idx];
            if (uAnsIdx !== q.ans) {
                const userAnsText = (uAnsIdx !== undefined && q.options[uAnsIdx]) ? q.options[uAnsIdx] : 'لم يتم الإجابة (انتهى الوقت) ⏰';
                const correctAnsText = q.options[q.ans] || '';
                wrongItems += `
                <div class="mistake-card">
                    <div class="mistake-q">${idx + 1}. ${q.q}</div>
                    <div class="mistake-user-ans">إجابتك: ${userAnsText}</div>
                    <div class="mistake-correct-ans">الإجابة الصحيحة: ${correctAnsText} ✅</div>
                </div>`;
            }
        });
        mistakesHtml = `
        <div class="auth-card" style="padding: 16px; margin-bottom: 14px;">
            <h4 style="color: #ef4444; margin: 0 0 10px; font-size: 0.95rem;">📝 مراجعة أخطائك في التحدي</h4>
            ${wrongItems || '<div style="text-align:center; color:var(--accent-emerald); font-weight:900; font-size:0.88rem;">🎉 علامة كاملة! لم تخطئ في أي سؤال!</div>'}
        </div>`;
    } else if (isEnded && currentUser && currentUser.phone) {
        myCard = `
        <div class="auth-card" style="text-align: center; padding: 14px; margin-bottom: 14px; border-color: var(--accent-gold);">
            <p style="margin: 0 0 10px; font-size: 0.84rem; color: var(--text-sub);">انتهى وقت التحدي! يمكنك حل الأسئلة للتدريب الآن دون التسجيل في الأوائل.</p>
            <button onclick="startDCPracticeMode('current')" class="btn-submit" style="margin: 0; padding: 10px;">تدرب على أسئلة التحدي الآن 🧠</button>
        </div>`;
    }

    let adminHtml = '';
    if (isEnded && dcIsAdmin() && dcHasPrizes(dc)) {
        adminHtml = dc.rewarded === true
            ? `<div class="auth-card" style="padding: 10px; margin-bottom: 14px; text-align: center; font-size: 0.78rem; color: var(--accent-emerald); font-weight: 800;">✅ (أدمن) تم توزيع الجوائز على أول 3 مراكز.</div>`
            : `<div class="auth-card" style="padding: 10px; margin-bottom: 14px; text-align: center;"><button class="admin-action-btn" style="width:100%; padding:9px;" onclick="adminDistributeDCRewards()">🎁 (أدمن) وزّع الجوائز الآن</button></div>`;
    }

    return `${headHtml}${myCard}${dcTop10CardHtml(dc, `${dcEsc(dc.title)} • ${dcEsc(dc.topic || '')}${isEnded ? '' : ' • ترتيب لحظي'}`)}${mistakesHtml}${adminHtml}`;
}

// ================= توزيع الجوائز (من جهاز الأدمن فقط) =================
// الطلاب لا يملكون صلاحية الكتابة على حسابات غيرهم، لذلك يوزّع الأدمن الجوائز.
function dcMaybeAutoReward() {
    if (!dcIsAdmin() || !dcCurrentData || dcCurrentData.rewarded === true) return;
    if (!dcHasPrizes(dcCurrentData)) return;
    if (getDCComputedState(dcCurrentData).phase !== 'ended') return;
    dcRewardCore(false);
}

function adminDistributeDCRewards() {
    if (typeof playClickSound === 'function') playClickSound();
    dcRewardCore(true);
}

// يوزع الجوائز مرة واحدة فقط. يرجع Promise<true|false>
function dcRewardCore(manual) {
    if (!dcIsAdmin()) { if (manual) showTopToast('التوزيع من حساب الأدمن فقط', 'error'); return Promise.resolve(false); }
    if (dcRewardBusy) return Promise.resolve(false);
    dcRewardBusy = true;
    const dcRef = db.ref('daily_challenge');
    return dcRef.once('value').then(snap => {
        const dc = snap.val();
        if (!dc || !Array.isArray(dc.questions)) return false;
        if (getDCComputedState(dc).phase !== 'ended') {
            if (manual) showTopToast('لا يمكن توزيع الجوائز قبل انتهاء وقت التحدي', 'error');
            return false;
        }
        if (dc.rewarded === true) {
            if (manual) showTopToast('تم توزيع الجوائز من قبل', 'info');
            return false;
        }
        const prizes = dcGetPrizes(dc);
        const winners = dcRankedPlayers(dc).slice(0, 3);
        return Promise.all(winners.map(w => db.ref('users/' + w.phone).once('value'))).then(userSnaps => {
            const updates = {};
            const now = dcNow();
            winners.forEach((w, i) => {
                const prize = prizes[i];
                const u = userSnaps[i].val();
                if (!u || w.rewarded === true || (prize.coins <= 0 && prize.xp <= 0)) return;
                const base = 'users/' + w.phone;
                if (prize.coins > 0) updates[base + '/coins'] = (parseInt(u.coins) || 0) + prize.coins;
                if (prize.xp > 0) {
                    const newXp = (parseInt(u.xp != null ? u.xp : u.points) || 0) + prize.xp;
                    updates[base + '/xp'] = newXp;
                    updates[base + '/points'] = newXp;
                }
                const pBase = 'daily_challenge/participants/' + w.phone;
                updates[pBase + '/rewarded'] = true;
                updates[pBase + '/rewardRank'] = i + 1;
                updates[pBase + '/rewardCoins'] = prize.coins;
                updates[pBase + '/rewardXp'] = prize.xp;
            });
            updates['daily_challenge/rewarded'] = true;
            updates['daily_challenge/rewardedAt'] = now;
            return db.ref().update(updates).then(() => {
                if (manual || winners.length) showTopToast(`🎁 تم توزيع جوائز التحدي على ${winners.length} فائز`, 'success');
                return true;
            });
        });
    }).catch(err => {
        console.error('DC reward error', err);
        if (manual) showTopToast('تعذر توزيع الجوائز، حاول مرة أخرى', 'error');
        return false;
    }).then(r => { dcRewardBusy = false; return r; });
}

// ================= أرشيف التحديات السابقة (التدريب الحر) =================
function loadDailyChallengeArchive() {
    const container = document.getElementById('dc-archive-list');
    if (!container) return;

    container.innerHTML = '<p style="text-align: center; color: var(--text-sub); font-size: 0.85rem;">جاري تحميل أرشيف التحديات... ⏳</p>';

    db.ref('daily_challenges_archive').limitToLast(25).once('value').then(snap => {
        dcArchiveData = {};
        let list = [];

        if (snap.exists()) {
            snap.forEach(c => {
                const item = { id: c.key, ...c.val() };
                dcArchiveData[c.key] = item;
                list.push(item);
            });
        }

        // إضافة التحدي الحالي للأرشيف تلقائياً إذا كان وقته قد انتهى
        const currentState = getDCComputedState(dcCurrentData);
        if (currentState.phase === 'ended' && dcCurrentData) {
            const curId = dcCurrentData.id || 'current';
            if (!dcArchiveData[curId]) {
                dcArchiveData[curId] = { id: curId, ...dcCurrentData };
                list.push(dcArchiveData[curId]);
            }
        }

        list.reverse();

        if (list.length === 0) {
            container.innerHTML = `
            <div class="auth-card" style="text-align: center; padding: 28px 15px;">
                <span style="font-size: 2.5rem; display: block; margin-bottom: 8px;">📚</span>
                <p style="color: var(--text-sub); font-size: 0.85rem; margin: 0;">لا توجد تحديات سابقة محفوظة حتى الآن.</p>
            </div>`;
            return;
        }

        let html = '';
        list.forEach(item => {
            const qCount = Array.isArray(item.questions) ? item.questions.length : 0;
            const dateText = item.startTimeIso ? new Date(item.startTimeIso).toLocaleDateString('ar-EG', { month: 'short', day: 'numeric' }) : '';
            html += `
            <div class="acad-glass-card" style="margin-bottom: 10px; padding: 14px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                    <span class="pill-badge badge-subject">📚 ${item.topic || 'مراجعة'}</span>
                    <span style="font-size: 0.72rem; color: var(--text-sub);">${dateText} • ${qCount} سؤال</span>
                </div>
                <h4 style="font-size: 0.96rem; margin: 0 0 10px; color: var(--text-main);">${item.title}</h4>
                <button onclick="startDCPracticeMode('${item.id}')" style="width: 100%; background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%); color: #fff; border: none; padding: 10px; border-radius: 10px; font-weight: 800; font-size: 0.82rem; cursor: pointer;">
                    🧠 حل الأسئلة للتدريب (بدون تسجيل في الأوائل)
                </button>
            </div>`;
        });

        container.innerHTML = html;
    });
}

// وضع التدريب الحر على أي تحدٍ منتهٍ (بدون التأثير على قائمة الأوائل)
let dcPracticeChallenge = null;
let dcPracticeAnswers = {};

function startDCPracticeMode(challengeId) {
    if (typeof playClickSound === 'function') playClickSound();
    const item = (challengeId === 'current') ? dcCurrentData : dcArchiveData[challengeId];
    if (!item || !Array.isArray(item.questions) || item.questions.length === 0) {
        showTopToast('أسئلة هذا التحدي غير متوفرة حالياً', 'error');
        return;
    }

    dcPracticeChallenge = item;
    dcPracticeAnswers = {};

    const container = document.getElementById('dc-archive-list');
    document.getElementById('dc-tab-live').style.display = 'none';
    document.getElementById('dc-tab-archive').style.display = 'block';

    let html = `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
        <h4 style="color: var(--accent-gold); margin: 0; font-size: 0.95rem;">🧠 تدريب حر: ${item.title}</h4>
        <button class="admin-action-btn" style="padding: 4px 10px; font-size: 0.75rem;" onclick="loadDailyChallengeArchive()">رجوع للقائمة ↩</button>
    </div>
    <div style="background: rgba(59, 130, 246, 0.12); border: 1px solid #3b82f6; color: #93c5fd; padding: 8px 12px; border-radius: 10px; font-size: 0.76rem; font-weight: 700; margin-bottom: 12px;">
        ℹ️ وضع التدريب والمراجعة: إجاباتك هنا للتعلم فقط ولا تُسجل في قائمة الأوائل.
    </div>`;

    item.questions.forEach((q, qIdx) => {
        let optsHtml = '';
        (q.options || []).forEach((opt, oIdx) => {
            optsHtml += `
            <button class="quiz-option-btn" id="dc-prac-opt-${qIdx}-${oIdx}" style="text-align: right;" onclick="answerDCPracticeQuestion(${qIdx}, ${oIdx})">
                ${opt}
            </button>`;
        });

        html += `
        <div class="qbank-item-card" style="margin-bottom: 12px;">
            <div class="qbank-q-text">${qIdx + 1}. ${q.q}</div>
            <div style="display: flex; flex-direction: column; gap: 7px;">${optsHtml}</div>
        </div>`;
    });

    html += `<div id="dc-practice-summary"></div>`;
    container.innerHTML = html;
}

function answerDCPracticeQuestion(qIdx, selectedIdx) {
    if (!dcPracticeChallenge || dcPracticeAnswers[qIdx] !== undefined) return;
    dcPracticeAnswers[qIdx] = selectedIdx;

    const q = dcPracticeChallenge.questions[qIdx];
    const isCorrect = (selectedIdx === q.ans);

    if (isCorrect && typeof playSuccessSound === 'function') playSuccessSound();
    if (!isCorrect && typeof playErrorSound === 'function') playErrorSound();

    (q.options || []).forEach((_, oIdx) => {
        const btn = document.getElementById(`dc-prac-opt-${qIdx}-${oIdx}`);
        if (!btn) return;
        btn.disabled = true;
        if (oIdx === q.ans) {
            btn.style.background = 'rgba(16, 185, 129, 0.25)';
            btn.style.borderColor = '#10b981';
        } else if (oIdx === selectedIdx && !isCorrect) {
            btn.style.background = 'rgba(239, 68, 68, 0.25)';
            btn.style.borderColor = '#ef4444';
        }
    });

    const totalQs = dcPracticeChallenge.questions.length;
    if (Object.keys(dcPracticeAnswers).length === totalQs) {
        let correctCount = 0;
        dcPracticeChallenge.questions.forEach((item, i) => {
            if (dcPracticeAnswers[i] === item.ans) correctCount++;
        });
        const sumEl = document.getElementById('dc-practice-summary');
        if (sumEl) {
            sumEl.innerHTML = `
            <div class="auth-card" style="text-align: center; border-color: var(--accent-emerald); margin-top: 10px;">
                <h3 style="color: var(--accent-gold); margin: 0 0 6px;">نتيجتك في التدريب: ${correctCount} / ${totalQs} 🎯</h3>
                <button class="btn-submit" onclick="loadDailyChallengeArchive()">العودة لقائمة التحديات السابقة 📚</button>
            </div>`;
        }
    }
}

// ================= لوحة تحكم الأدمن للتحدي اليومي =================
function openAdminDailyChallengeManager() {
    openModal('modal-admin-dc');
}

function adminSetDCHours(h) {
    const el = document.getElementById('adm-dc-hours');
    if (el) el.value = h;
}

function adminPublishDailyChallenge() {
    if (typeof playClickSound === 'function') playClickSound();

    const title = document.getElementById('adm-dc-title').value.trim();
    const topic = document.getElementById('adm-dc-topic').value.trim();
    const startInput = document.getElementById('adm-dc-start').value;
    const qSec = parseInt(document.getElementById('adm-dc-duration').value) || 15;
    const hours = parseFloat(document.getElementById('adm-dc-hours').value);
    const rawQuestions = document.getElementById('adm-dc-questions-raw').value.trim();

    if (!title || !rawQuestions) {
        showTopToast('يرجى إدخال عنوان التحدي والأسئلة!', 'error');
        return;
    }
    if (!isFinite(hours) || hours < 0.1 || hours > 720) {
        showTopToast('اكتب مدة التحدي بالساعات (من 0.1 إلى 720)', 'error');
        return;
    }

    const prizes = {};
    for (let i = 1; i <= 3; i++) {
        prizes['p' + i] = {
            coins: dcNum(document.getElementById(`adm-dc-p${i}-coins`).value),
            xp: dcNum(document.getElementById(`adm-dc-p${i}-xp`).value)
        };
    }

    // تحليل الأسئلة من النص (كل سطر: السؤال # الإجابة الصح # خطأ1 # خطأ2 # خطأ3 أو السؤال # صح # خطأ)
    const lines = rawQuestions.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const parsedQuestions = [];

    lines.forEach(line => {
        const parts = line.split('#').map(p => p.trim());
        if (parts.length >= 3) {
            const qText = parts[0];
            const correctText = parts[1];
            const rawOpts = parts.slice(1).filter(o => o.length > 0);
            const shuffled = (typeof shuffleArray === 'function') ? shuffleArray([...rawOpts]) : rawOpts;
            const correctIdx = shuffled.indexOf(correctText);
            parsedQuestions.push({
                type: shuffled.length === 2 ? 'tf' : 'mcq',
                q: qText,
                options: shuffled,
                ans: correctIdx >= 0 ? correctIdx : 0
            });
        }
    });

    if (parsedQuestions.length === 0) {
        showTopToast('صيغة الأسئلة غير صحيحة! اكتب كل سؤال في سطر: السؤال # الصح # خطأ1 # خطأ2 # خطأ3', 'error');
        return;
    }

    const nowMs = dcNow();
    let startMs = startInput ? Date.parse(startInput) : nowMs;
    if (isNaN(startMs)) startMs = nowMs;
    const endAtMs = startMs + Math.round(hours * 3600000);
    const newId = 'dc_' + Date.now();
    const payload = {
        id: newId,
        title: title,
        topic: topic || 'مراجعة عامة',
        startTimeIso: new Date(startMs).toISOString(),
        questionDurationSec: qSec,
        durationHours: hours,
        endAtMs: endAtMs,
        prizes: prizes,
        rewarded: false,
        status: 'scheduled',
        questions: parsedQuestions,
        createdAt: nowMs
    };

    db.ref('daily_challenge').once('value').then(oldSnap => {
        const old = oldSnap.exists() ? oldSnap.val() : null;
        const hasOld = !!(old && old.title && Array.isArray(old.questions));
        if (hasOld && getDCComputedState(old).phase !== 'ended' && !confirm('يوجد تحدٍ ما زال مفتوحاً. نشر تحدٍ جديد سيلغيه ويؤرشفه. متأكد؟')) {
            return null;
        }
        // توزيع جوائز التحدي السابق أولاً إن كان منتهياً ولم تُوزع (ثم الأرشفة بنتيجة محدثة)
        const prep = (hasOld && old.rewarded !== true && dcHasPrizes(old) && getDCComputedState(old).phase === 'ended')
            ? dcRewardCore(false).then(() => db.ref('daily_challenge').once('value'))
            : Promise.resolve(oldSnap);
        return prep.then(snap => {
            const prev = snap.exists() ? snap.val() : null;
            const archivePromise = (prev && prev.title && Array.isArray(prev.questions))
                ? db.ref(`daily_challenges_archive/${prev.id || ('dc_old_' + Date.now())}`).set(prev)
                : Promise.resolve();
            return archivePromise.then(() => db.ref('daily_challenge').set(payload)).then(() => true);
        });
    }).then(done => {
        if (!done) return;
        if (typeof playSuccessSound === 'function') playSuccessSound();
        showTopToast(`تم نشر التحدي (${parsedQuestions.length} سؤال • ${hours} ساعة) وأرشفة السابق ⚡`, 'success');
        closeModal('modal-admin-dc');
    }).catch(() => showTopToast('تعذر نشر التحدي', 'error'));
}

// إنهاء التحدي: يوزع الجوائز (إن وُجدت ولم تُوزع) ثم ينقله للأرشيف
function adminArchiveCurrentDailyChallenge() {
    db.ref('daily_challenge').once('value').then(snap => {
        if (!snap.exists()) return null;
        const data = snap.val();
        const phase = getDCComputedState(data).phase;
        const needRewards = dcHasPrizes(data) && data.rewarded !== true;
        let msg = 'هل تريد إنهاء التحدي الحالي ونقله لقائمة التحديات السابقة؟';
        if (phase !== 'ended') msg = 'التحدي ما زال مفتوحاً! سيُنهى الآن' + (needRewards ? ' وتُوزع الجوائز على أول 3 حسب الترتيب الحالي' : '') + ' ثم يُنقل للأرشيف. متأكد؟';
        else if (needRewards) msg = 'ستُوزع الجوائز على أول 3 ثم يُنقل التحدي للأرشيف. متابعة؟';
        if (!confirm(msg)) return null;

        const endNow = (phase !== 'ended')
            ? db.ref('daily_challenge/status').set('ended')
            : Promise.resolve();
        return endNow
            .then(() => needRewards ? dcRewardCore(true) : true)
            .then(() => db.ref('daily_challenge').once('value'))
            .then(s2 => {
                const fresh = s2.val();
                if (!fresh) return null;
                if (dcHasPrizes(fresh) && fresh.rewarded !== true) {
                    showTopToast('لم تُوزع الجوائز، لم يتم الأرشفة. حاول مرة أخرى', 'error');
                    return null;
                }
                fresh.status = 'ended';
                const archId = fresh.id || ('dc_' + Date.now());
                return db.ref(`daily_challenges_archive/${archId}`).set(fresh)
                    .then(() => db.ref('daily_challenge').remove())
                    .then(() => true);
            });
    }).then(done => {
        if (done) showTopToast('تم إنهاء التحدي ونقله للأرشيف بنجاح ✅', 'info');
    }).catch(() => showTopToast('تعذر إتمام العملية', 'error'));
}
