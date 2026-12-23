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
// ===== تحديات متعددة في نفس الوقت =====
// dcCurrentPath: مسار التحدي المفتوح حالياً في Firebase ('daily_challenge' للتحدي القديم، أو 'daily_challenges/<id>')
let dcCurrentPath = 'daily_challenge';
let dcCurrentId = 'legacy';
let dcMeta = {};            // بيانات خفيفة لكروت التحديات (بدون المشاركين)
let dcMetaStarted = false;
let dcAutoRewardTried = {};
let dcOpenListener = null;
let dcRenderTimer = null;
let dcHubInterval = null;
function dcPathFor(id) { return (!id || id === 'legacy') ? 'daily_challenge' : 'daily_challenges/' + id; }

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
    // 2.9.0: نقرأ قايمة المشاركين بس بدل عقدة التحدي كلها
    const rPath = dcCurrentPath;
    if (!rPath) return Promise.resolve();
    return db.ref(rPath + '/participants').once('value').then(snap => {
        if (dcPlaying || rPath !== dcCurrentPath) return;
        if (dcCurrentData) dcCurrentData.participants = snap.val() || {};
        renderDailyChallengeScreen();
    }).catch(() => {});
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

// زر التحدي في الصفحة الرئيسية: يفتح التحدي المباشر نفسه
// تحدٍ واحد معروف → صفحته مباشرة. أكثر من واحد → شاشة فيها كروت صغيرة تحت بعض، كل كارت يفتح تحديه. مفيش → شاشة "لا يوجد تحدٍ نشط"
function openDailyChallengeView() {
    if (typeof playClickSound === 'function') playClickSound();
    // لو بيانات التحديات لسه مجتش بعد تسجيل الدخول: افتح مركز التحديات مؤقتاً
    if (!dcMetaStarted) {
        if (typeof openChallengesHub === 'function') { openChallengesHub(); return; }
        navigateTo('view-challenges-hub', 'التحديات والترفيه', 'اختبر معلوماتك ونافس زملائك');
        return;
    }
    const ids = dcSortedMetaIds();
    if (ids.length === 1) { dcOpenChallenge(ids[0]); return; }
    if (ids.length > 1) { dcOpenChallengesListScreen(); return; }
    dcOpenChallenge('legacy'); // مفيش تحدٍ: شاشة "لا يوجد تحدٍ نشط الآن" وتبويب التحديات السابقة
}

// فتح شاشة التحدي المباشر في وضع القائمة: كروت صغيرة تحت بعض، كل كارت يفتح صفحة تحديه
function dcOpenChallengesListScreen() {
    dcDetachListeners();
    dcCurrentPath = null;
    dcCurrentId = null;
    dcCurrentData = null;
    dcLastPhase = null;
    dcStopLoop();
    navigateTo('view-daily-challenge', 'التحدي المباشر ⚡', 'اختر التحدي وشارك قبل انتهاء الوقت');
    const live = document.getElementById('dc-tab-live');
    const arch = document.getElementById('dc-tab-archive');
    if (live) live.style.display = 'block';
    if (arch) arch.style.display = 'none';
    const btns = document.querySelectorAll('#view-daily-challenge .cl-tab-btn');
    btns.forEach((b, i) => b.classList.toggle('active', i === 0));
    dcRenderLiveList();
}

function dcRenderLiveList() {
    const box = document.getElementById('dc-live-container');
    if (!box) return;
    box.innerHTML = '<div class="grid-cards">' + dcSortedMetaIds().map(id => dcChallengeCardHtml(id)).join('') + '</div>';
}

// فتح تحدٍ واحد محدد
function dcOpenChallenge(id) {
    if (dcPlaying) { showTopToast('أنت داخل تحدٍ الآن، أنهِه أولاً', 'error'); return; }
    if (typeof playClickSound === 'function') playClickSound();
    id = id || 'legacy';
    const path = dcPathFor(id);
    dcDetachListeners();
    dcCurrentPath = path;
    dcCurrentId = id;
    dcCurrentData = null;
    dcLastPhase = null;
    dcStopLoop();
    navigateTo('view-daily-challenge', 'التحدي المباشر ⚡', 'العب مرة واحدة قبل انتهاء الوقت وتصدّر القائمة');
    const live = document.getElementById('dc-tab-live');
    const arch = document.getElementById('dc-tab-archive');
    if (live) live.style.display = 'block';
    if (arch) arch.style.display = 'none';
    const btns = document.querySelectorAll('#view-daily-challenge .cl-tab-btn');
    btns.forEach((b, i) => b.classList.toggle('active', i === 0));
    const box = document.getElementById('dc-live-container');
    if (box) box.innerHTML = '<p style="text-align:center; color: var(--text-sub); font-size: 0.85rem; padding: 30px 0;">جاري تحميل التحدي... ⏳</p>';
    // 2.9.0: قراءة واحدة للعقدة كاملة (العنوان + الأسئلة)، وبعدها مستمعات صغيرة:
    // قايمة المشاركين + status + endAtMs. مفيش سحب للعقدة كلها مع كل تسليم.
    const openPath = path;
    db.ref(path).once('value').then(snap => {
        if (dcCurrentPath !== openPath) return;
        dcCurrentData = snap.exists() ? snap.val() : null;
        if (dcCurrentData && !dcCurrentData.participants) dcCurrentData.participants = {};
        renderDailyChallengeScreen();
        if (dcCurrentData) dcAttachLiveListeners(openPath);
    }).catch(() => {
        if (dcCurrentPath !== openPath) return;
        dcCurrentData = null;
        renderDailyChallengeScreen();
    });
}

// مستمعات خفيفة: المشاركين بس + الحالة + وقت النهاية
function dcAttachLiveListeners(path) {
    dcDetachListeners();
    const refs = [];

    const pRef = db.ref(path + '/participants');
    const pFn = snap => {
        if (dcCurrentPath !== path || !dcCurrentData) return;
        dcCurrentData.participants = snap.val() || {};
        dcApplyLocalResult();
        dcScheduleRender();
    };
    pRef.on('value', pFn, () => {});
    refs.push({ ref: pRef, fn: pFn });

    const sRef = db.ref(path + '/status');
    const sFn = snap => {
        if (dcCurrentPath !== path || !dcCurrentData) return;
        dcCurrentData.status = snap.val();
        dcScheduleRender();
    };
    sRef.on('value', sFn, () => {});
    refs.push({ ref: sRef, fn: sFn });

    const eRef = db.ref(path + '/endAtMs');
    const eFn = snap => {
        if (dcCurrentPath !== path || !dcCurrentData) return;
        dcCurrentData.endAtMs = snap.val();
        dcScheduleRender();
    };
    eRef.on('value', eFn, () => {});
    refs.push({ ref: eRef, fn: eFn });

    dcOpenListener = { refs: refs };
}

// فصل كل مستمعات شاشة التحدي
function dcDetachListeners() {
    if (!dcOpenListener) return;
    try {
        if (dcOpenListener.refs) {
            dcOpenListener.refs.forEach(r => { try { r.ref.off('value', r.fn); } catch (e) {} });
        } else if (dcOpenListener.ref && dcOpenListener.fn) {
            dcOpenListener.ref.off('value', dcOpenListener.fn);
        }
    } catch (e) {}
    dcOpenListener = null;
}

// رسم مؤجل: مرة كل 1.5 ثانية بالكتير بدل الرسم مع كل تحديث
function dcScheduleRender() {
    if (dcRenderTimer) return;
    dcRenderTimer = setTimeout(() => {
        dcRenderTimer = null;
        try { renderDailyChallengeScreen(); } catch (e) {}
    }, 1500);
}

// إغلاق الشاشة: نفصل المستمعات ونوقف المؤقت (بتتنادى من showViewSection في part1.js)
function dcCloseScreen() {
    if (dcRenderTimer) { clearTimeout(dcRenderTimer); dcRenderTimer = null; }
    if (dcPlaying) {
        // الطالب سايب الشاشة في نص اللعب: بنسجّل إجاباته اللي جاوبها (المحاولة محسوبة عليه من أول ما بدأ)
        dcPlaying = false;
        try { dcFinishPlay(); } catch (e) {}
    }
    dcDetachListeners();
    dcStopLoop();
    dcCurrentPath = null;
    dcCurrentId = null;
    dcLastPhase = null;
}

// صورة الطالب بتتجاب من users/<phone>/avatar وقت العرض (مش متخزنة جوه المشاركين)
const dcAvatarCache = {};
function dcAvatarFor(phone) {
    const p = String(phone || '');
    if (!p) return '';
    if (Object.prototype.hasOwnProperty.call(dcAvatarCache, p)) return dcAvatarCache[p];
    dcAvatarCache[p] = '';
    try {
        db.ref('users/' + p + '/avatar').once('value').then(s => {
            const v = s.val();
            if (typeof v === 'string' && v) {
                dcAvatarCache[p] = v;
                dcScheduleRender();
            }
        }).catch(() => {});
    } catch (e) {}
    return '';
}

// ===== بيانات كروت التحديات (خفيفة) =====
function dcMetaState(m) {
    return getDCComputedState(Object.assign({}, m, { questions: new Array(parseInt(m.qCount) || 0).fill(0) }));
}
function dcStartMetaSync() {
    if (dcMetaStarted) return;
    dcMetaStarted = true;
    const legacy = {};
    const rebuildLegacy = () => {
        if (legacy.title && legacy.qCount > 0) {
            dcMeta.legacy = { id: 'legacy', title: legacy.title, topic: legacy.topic, startTimeIso: legacy.startTimeIso, endAtMs: legacy.endAtMs, status: legacy.status, questionDurationSec: legacy.questionDurationSec, qCount: legacy.qCount, prizes: legacy.prizes, rewarded: legacy.rewarded === true };
        } else { delete dcMeta.legacy; }
        dcRenderHub();
    };
    ['title', 'topic', 'startTimeIso', 'endAtMs', 'status', 'questionDurationSec', 'prizes', 'rewarded'].forEach(k => {
        db.ref('daily_challenge/' + k).on('value', s => { legacy[k] = s.val(); rebuildLegacy(); }, () => {});
    });
    db.ref('daily_challenge/questions').on('value', s => { legacy.qCount = s.numChildren(); rebuildLegacy(); }, () => {});
    db.ref('daily_challenges_index').on('value', s => {
        Object.keys(dcMeta).forEach(k => { if (k !== 'legacy') delete dcMeta[k]; });
        const o = s.val() || {};
        Object.keys(o).forEach(k => { if (o[k] && o[k].title) dcMeta[k] = Object.assign({}, o[k], { id: k }); });
        dcRenderHub();
    }, () => {});
    if (!dcHubInterval) dcHubInterval = setInterval(dcHubTick, 1000);
}
if (typeof auth !== 'undefined' && auth.onAuthStateChanged) {
    auth.onAuthStateChanged(u => { if (u) dcStartMetaSync(); });
}

function dcSortedMetaIds() {
    const rank = { open: 0, waiting: 1, ended: 2 };
    return Object.keys(dcMeta).sort((x, y) => {
        const rx = rank[dcMetaState(dcMeta[x]).phase] ?? 3, ry = rank[dcMetaState(dcMeta[y]).phase] ?? 3;
        if (rx !== ry) return rx - ry;
        return (Date.parse(dcMeta[y].startTimeIso) || 0) - (Date.parse(dcMeta[x].startTimeIso) || 0);
    });
}

// كارت تحدٍ واحد (يُستخدم في مركز التحديات وفي شاشة قائمة التحديات)
function dcChallengeCardHtml(id) {
    const m = dcMeta[id];
    const st = dcMetaState(m);
    let badge, clock = '';
    if (st.phase === 'open') { badge = '🟢 مفتوح الآن'; clock = `ينتهي بعد <span class="dc-hub-clock" data-id="${dcEsc(id)}" data-ph="open" data-t="${st.endMs}">${dcFmtClock(st.endMs - dcNow())}</span>`; }
    else if (st.phase === 'waiting') { badge = '⏳ لم يبدأ بعد'; clock = `يبدأ بعد <span class="dc-hub-clock" data-id="${dcEsc(id)}" data-ph="waiting" data-t="${st.startMs}">${dcFmtClock(st.startMs - dcNow())}</span>`; }
    else { badge = '🏁 انتهى'; clock = 'شاهد النتائج'; }
    const pz = dcHasPrizes(m) ? ` • 🎁 ${dcEsc(dcPrizeText(dcGetPrizes(m)[0]))} للأول` : '';
    return `<div class="app-card" onclick="dcOpenChallenge(decodeURIComponent('${encArg(id)}'))" style="border-color: rgba(6, 182, 212, 0.6); background: linear-gradient(135deg, rgba(6, 182, 212, 0.08), transparent);">
    <div class="card-info">
        <div class="card-icon" style="background: rgba(6, 182, 212, 0.15); border-color: var(--accent-emerald); font-size: 1.6rem;">⚡</div>
        <div class="card-text">
            <h3 style="color: var(--accent-emerald);">${dcEsc(m.title)}</h3>
            <p>${badge} • ${clock}${pz}</p>
            <p style="font-size: 0.72rem; opacity: 0.85;">${dcEsc(m.topic || '')} • ${parseInt(m.qCount) || 0} سؤال</p>
        </div>
    </div>
    <div class="card-arrow" style="color: var(--accent-emerald);">←</div>
</div>`;
}

function dcRenderHub() {
    const box = document.getElementById('dc-hub-cards');
    if (box) {
        const ids = dcSortedMetaIds();
        if (!ids.length) {
            box.innerHTML = `<div class="app-card" onclick="openDailyChallengeView()" style="border-color: rgba(6, 182, 212, 0.3); cursor: pointer;"><div class="card-info"><div class="card-icon" style="font-size: 1.6rem;">⚡</div><div class="card-text"><h3 style="color: var(--accent-emerald);">التحدي المباشر</h3><p>لا يوجد تحدٍ مفتوح الآن، ترقّب التحدي القادم</p></div></div></div>`;
        } else {
            box.innerHTML = ids.map(id => dcChallengeCardHtml(id)).join('');
        }
    }
    const admBox = document.getElementById('adm-dc-list');
    if (admBox && admBox.offsetParent !== null) dcRenderAdminList();
}

let dcHubTickCount = 0;
function dcHubTick() {
    if (document.hidden) return;
    dcHubTickCount++;
    document.querySelectorAll('.dc-hub-clock').forEach(el => {
        const t = Number(el.getAttribute('data-t'));
        const left = t - dcNow();
        if (left <= 0) { dcRenderHub(); return; }
        el.innerText = dcFmtClock(left);
    });
    if (dcHubTickCount % 10 === 0) dcAutoRewardScan();
}

// الأدمن فقط: توزيع جوائز أي تحدٍ انتهى ولم توزع جوائزه (واحد في كل مرة)
function dcAutoRewardScan() {
    if (!dcIsAdmin() || dcRewardBusy) return;
    for (const id of Object.keys(dcMeta)) {
        const m = dcMeta[id];
        if (m.rewarded === true || dcAutoRewardTried[id] || !dcHasPrizes(m)) continue;
        if (dcMetaState(m).phase !== 'ended') continue;
        dcAutoRewardTried[id] = true;
        dcRewardCore(false, id);
        return;
    }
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
            <img src="${dcSafeAvatar(p.avatar || dcAvatarFor(p.phone))}" style="width: 36px; height: 36px; border-radius: 50%; object-fit: cover; border: 1.5px solid var(--accent-gold);">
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

    const pRef = db.ref(`${dcCurrentPath}/participants/${currentUser.phone}`);
    dcPlaying = true; // يمنع إعادة الرسم من إنهاء المحاولة تلقائياً قبل رد السيرفر
    // قفل مؤقت: لا يجوز للمؤقّت (dcTick) أن يعتبر السؤال منتهياً قبل رد السيرفر وعرض السؤال الأول
    dcQLocked = true;
    dcQDeadline = Date.now() + 3600000;
    pRef.transaction(p => {
        if (p) return; // لعب من قبل: إلغاء
        return {
            phone: currentUser.phone,
            name: currentUser.name || 'طالب',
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
            safeLocalSet(dcStorageKey('dc_answers'), '{}');
            safeLocalSet(dcStorageKey('dc_times'), '{}');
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
        safeLocalSet(dcStorageKey('dc_answers'), JSON.stringify(dcPlayAnswers));
        safeLocalSet(dcStorageKey('dc_times'), JSON.stringify(dcPlayTimes));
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
            answers = safeParseJson(localStorage.getItem(dcStorageKey('dc_answers')), {});
            times = safeParseJson(localStorage.getItem(dcStorageKey('dc_times')), {});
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
            name: currentUser.name || 'طالب'
        }, finishData)
    };
    const pRef = db.ref(`${dcCurrentPath}/participants/${currentUser.phone}`);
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
        try { savedMap = safeParseJson(localStorage.getItem(dcStorageKey('dc_answers')) || '{}'); } catch (e) {}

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
    dcRewardCore(false, dcCurrentId);
}

function adminDistributeDCRewards(id) {
    if (typeof playClickSound === 'function') playClickSound();
    dcRewardCore(true, id || dcCurrentId);
}

// يوزع الجوائز مرة واحدة فقط. يرجع Promise<true|false>
function dcRewardCore(manual, id) {
    const rId = id || dcCurrentId;
    const rPath = dcPathFor(rId);
    if (!dcIsAdmin()) { if (manual) showTopToast('التوزيع من حساب الأدمن فقط', 'error'); return Promise.resolve(false); }
    if (dcRewardBusy) return Promise.resolve(false);
    dcRewardBusy = true;
    const dcRef = db.ref(rPath);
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
                const pBase = rPath + '/participants/' + w.phone;
                updates[pBase + '/rewarded'] = true;
                updates[pBase + '/rewardRank'] = i + 1;
                updates[pBase + '/rewardCoins'] = prize.coins;
                updates[pBase + '/rewardXp'] = prize.xp;
            });
            updates[rPath + '/rewarded'] = true;
            updates[rPath + '/rewardedAt'] = now;
            if (rId !== 'legacy') updates['daily_challenges_index/' + rId + '/rewarded'] = true;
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
                <h4 style="font-size: 0.96rem; margin: 0 0 10px; color: var(--text-main);">${dcEsc(item.title)}</h4>
                <button onclick="startDCPracticeMode(decodeURIComponent('${encArg(item.id)}'))" style="width: 100%; background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%); color: #fff; border: none; padding: 10px; border-radius: 10px; font-weight: 800; font-size: 0.82rem; cursor: pointer;">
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
        <h4 style="color: var(--accent-gold); margin: 0; font-size: 0.95rem;">🧠 تدريب حر: ${dcEsc(item.title)}</h4>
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
    dcRenderAdminList();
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
    const newId = db.ref('daily_challenges').push().key;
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

    // التحدي الجديد يُنشر بجانب التحديات المفتوحة (لا يلغي ولا يؤرشف أي تحدٍ آخر)
    const meta = {
        id: newId,
        title: title,
        topic: payload.topic,
        startTimeIso: payload.startTimeIso,
        questionDurationSec: qSec,
        endAtMs: endAtMs,
        prizes: prizes,
        rewarded: false,
        status: 'scheduled',
        qCount: parsedQuestions.length
    };
    const upd = {};
    upd['daily_challenges/' + newId] = payload;
    upd['daily_challenges_index/' + newId] = meta;
    db.ref().update(upd).then(() => {
        if (typeof playSuccessSound === 'function') playSuccessSound();
        showTopToast(`تم نشر التحدي (${parsedQuestions.length} سؤال • ${hours} ساعة) ⚡`, 'success');
        ['adm-dc-title', 'adm-dc-topic', 'adm-dc-questions-raw'].forEach(i => { const e = document.getElementById(i); if (e) e.value = ''; });
        closeModal('modal-admin-dc');
    }).catch(() => showTopToast('تعذر نشر التحدي', 'error'));
}

// قائمة الأدمن: كل تحدٍ منشور مع أزرار التوزيع والإنهاء
function dcRenderAdminList() {
    const box = document.getElementById('adm-dc-list');
    if (!box) return;
    const ids = dcSortedMetaIds();
    if (!ids.length) { box.innerHTML = '<p style="text-align:center; font-size:0.78rem; color: var(--text-sub);">لا توجد تحديات منشورة حالياً</p>'; return; }
    const names = { open: '🟢 مفتوح', waiting: '⏳ لم يبدأ', ended: '🏁 انتهى' };
    box.innerHTML = ids.map(id => {
        const m = dcMeta[id];
        const ph = dcMetaState(m).phase;
        const canReward = dcHasPrizes(m) && m.rewarded !== true && ph === 'ended';
        const sid = id;
        return `<div class="auth-card" style="padding: 10px; margin-bottom: 8px;">
            <div style="font-size: 0.82rem; font-weight: 800; margin-bottom: 6px;">${dcEsc(m.title)} <span style="font-size:0.7rem; color: var(--text-sub);">(${names[ph] || ''})</span></div>
            ${canReward ? `<button class="admin-action-btn" style="width:100%; padding:8px; margin-bottom:6px;" onclick="adminDistributeDCRewards(decodeURIComponent('${encArg(sid)}'))">🎁 وزّع الجوائز</button>` : ''}
            <button class="admin-action-btn danger" style="width:100%; padding:8px;" onclick="adminArchiveDC(decodeURIComponent('${encArg(sid)}'))">🏁 إنهاء ونقل للأرشيف</button>
        </div>`;
    }).join('');
}

// إنهاء التحدي: يوزع الجوائز (إن وُجدت ولم تُوزع) ثم ينقله للأرشيف
function adminArchiveDC(id) {
    if (!dcIsAdmin()) return;
    const path = dcPathFor(id);
    db.ref(path).once('value').then(snap => {
        if (!snap.exists()) return null;
        const data = snap.val();
        const phase = getDCComputedState(data).phase;
        const needRewards = dcHasPrizes(data) && data.rewarded !== true;
        let msg = `هل تريد إنهاء التحدي "${data.title || ''}" ونقله لقائمة التحديات السابقة؟`;
        if (phase !== 'ended') msg = 'التحدي ما زال مفتوحاً! سيُنهى الآن' + (needRewards ? ' وتُوزع الجوائز على أول 3 حسب الترتيب الحالي' : '') + ' ثم يُنقل للأرشيف. متأكد؟';
        else if (needRewards) msg = 'ستُوزع الجوائز على أول 3 ثم يُنقل التحدي للأرشيف. متابعة؟';
        if (!confirm(msg)) return null;

        let endNow = Promise.resolve();
        if (phase !== 'ended') {
            const u0 = {};
            u0[path + '/status'] = 'ended';
            if (id !== 'legacy') u0['daily_challenges_index/' + id + '/status'] = 'ended';
            endNow = db.ref().update(u0);
        }
        return endNow
            .then(() => needRewards ? dcRewardCore(true, id) : true)
            .then(() => db.ref(path).once('value'))
            .then(s2 => {
                const fresh = s2.val();
                if (!fresh) return null;
                if (dcHasPrizes(fresh) && fresh.rewarded !== true) {
                    showTopToast('لم تُوزع الجوائز، لم يتم الأرشفة. حاول مرة أخرى', 'error');
                    return null;
                }
                fresh.status = 'ended';
                const archId = fresh.id || ('dc_' + Date.now());
                const upd = {};
                upd['daily_challenges_archive/' + archId] = fresh;
                upd[path] = null;
                if (id !== 'legacy') upd['daily_challenges_index/' + id] = null;
                return db.ref().update(upd).then(() => true);
            });
    }).then(done => {
        if (done) showTopToast('تم إنهاء التحدي ونقله للأرشيف بنجاح ✅', 'info');
    }).catch(() => showTopToast('تعذر إتمام العملية', 'error'));
}

// ============================================================================
// 2.9.0 - فحص نسخة التطبيق والتحديث التلقائي الآمن + وقت السيرفر
// ============================================================================
// الفحص القديم (initGlobalFirebaseListeners في part1.js) كان بيعمل reload على أي اختلاف
// في النسخة، وكان سبب لوب 30 نوفمبر. هنا بنستبدله بنسخة آمنة، والقديم بيتعطل تحت.
// مهم للصيانة: رقم نسخة الكود بقى APP_VERSION_CODE هنا. لو رفعت نسخة جديدة:
// غيّره هنا الأول، انشر، اتأكد إن الموقع بياخد الرقم الجديد، وبعدها غيّر app_version في الداتابيز.
const APP_VERSION_CODE = "3.1.0";
let appVersionPendingReload = null;
let appVersionReloadBound = false;

// الشاشات اللي ممنوع نعمل reload وإحنا واقفين عليها (ماتش / تحدٍ / كويز / امتحان)
const APP_VERSION_BUSY_VIEWS = ['view-exam-player', 'view-quiz-game', 'view-penalty-arena', 'view-boss-bomb', 'view-boss-monster', 'view-battle-arena', 'view-ehbed-game', 'view-cl-arena', 'view-risk-game', 'view-time-challenge', 'view-daily-challenge', 'view-champions-league'];

// مقارنة نسخ: "2.9.0" أحدث من "2.8.0"
function appVersionCompare(a, b) {
    const pa = String(a).trim().split('.');
    const pb = String(b).trim().split('.');
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const x = parseInt(pa[i], 10) || 0;
        const y = parseInt(pb[i], 10) || 0;
        if (x !== y) return x > y ? 1 : -1;
    }
    return 0;
}

// هل الطالب في نص حاجة ما ينفعش نقطعها؟
function appVersionIsBusy() {
    try {
        for (let i = 0; i < APP_VERSION_BUSY_VIEWS.length; i++) {
            const el = document.getElementById(APP_VERSION_BUSY_VIEWS[i]);
            if (el && el.classList.contains('active')) return true;
        }
        if (dcPlaying) return true;
        if (typeof isClassicQuizActive !== 'undefined' && isClassicQuizActive) return true;
        if (typeof isPenaltyGameActive !== 'undefined' && isPenaltyGameActive) return true;
        if (typeof isLevelBossActive !== 'undefined' && isLevelBossActive) return true;
        if (typeof clMatchListener !== 'undefined' && clMatchListener) return true;
        if (typeof currentBattleId !== 'undefined' && currentBattleId) return true;
        if (typeof currentEhbedRoomId !== 'undefined' && currentEhbedRoomId) return true;
    } catch (e) {}
    return false;
}

// التحديث: بانر اختياري بدل reload صامت يبدو كقفل مفاجئ.
// يظهر فقط عندما تكون الصفحة في المقدمة والمستخدم ليس في منتصف لعب/امتحان.
function appVersionScheduleReload(cloudVersion) {
    try {
        if (localStorage.getItem('app_reload_done_for') === cloudVersion) return;
        if (localStorage.getItem('app_update_dismissed_for') === cloudVersion) return;
    } catch (e) { return; }
    appVersionPendingReload = cloudVersion;
    if (!appVersionReloadBound) {
        appVersionReloadBound = true;
        document.addEventListener('visibilitychange', appVersionTryReload);
        window.addEventListener('focus', appVersionTryReload);
    }
    appVersionTryReload();
}

function appVersionTryReload() {
    if (!appVersionPendingReload) return;
    if (document.hidden) return;
    if (navigator.onLine === false) return;
    if (appVersionIsBusy()) return;
    if (document.getElementById('app-update-banner')) return;
    const v = appVersionPendingReload;
    const banner = document.createElement('div');
    banner.id = 'app-update-banner';
    banner.setAttribute('role', 'alert');
    banner.style.cssText = 'position:fixed;bottom:84px;right:12px;left:12px;z-index:999999;background:#0f172a;color:#fff;border:1.5px solid #f59e0b;border-radius:16px;padding:14px;box-shadow:0 12px 32px rgba(0,0,0,0.45);display:flex;align-items:center;gap:10px;font-family:inherit;';
    const text = document.createElement('div');
    text.style.cssText = 'flex:1;font-size:0.85rem;font-weight:800;line-height:1.6;';
    text.textContent = 'فيه نسخة جديدة من التطبيق (' + v + ') جاهزة 🚀';
    const updateBtn = document.createElement('button');
    updateBtn.textContent = 'تحديث الآن';
    updateBtn.style.cssText = 'background:linear-gradient(135deg,#f59e0b,#b38600);color:#000;border:none;border-radius:10px;padding:9px 14px;font-weight:900;cursor:pointer;white-space:nowrap;';
    updateBtn.onclick = function () { appVersionApplyUpdate(v); };
    const laterBtn = document.createElement('button');
    laterBtn.textContent = 'لاحقًا';
    laterBtn.style.cssText = 'background:transparent;color:#cbd5e1;border:1px solid rgba(255,255,255,0.35);border-radius:10px;padding:9px 12px;font-weight:800;cursor:pointer;white-space:nowrap;';
    laterBtn.onclick = function () {
        try { localStorage.setItem('app_update_dismissed_for', v); } catch (e) {}
        appVersionPendingReload = null;
        banner.remove();
    };
    banner.appendChild(text);
    banner.appendChild(updateBtn);
    banner.appendChild(laterBtn);
    document.body.appendChild(banner);
}

async function appVersionApplyUpdate(v) {
    appVersionPendingReload = null;
    try { localStorage.setItem('app_reload_done_for', v); } catch (e) {}
    try {
        if ('caches' in window) {
            const names = await caches.keys();
            await Promise.all(names.map(function (name) { return caches.delete(name); }));
        }
    } catch (e) {}
    try {
        if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map(function (reg) { return reg.unregister(); }));
        }
    } catch (e) {}
    window.location.replace(window.location.pathname + '?v=' + encodeURIComponent(v) + '&t=' + Date.now());
}

function initAppVersionGuard() {
    // وقت السيرفر: عشان التحدي اليومي والبطولة ما يمشوش على ساعة الموبايل
    db.ref('.info/serverTimeOffset').on('value', function(snap) {
        try { serverTimeOffset = snap.val() || 0; } catch (e) {}
    }, function() {});

    db.ref('app_version').on('value', function(snapshot) {
        if (!snapshot.exists()) return;
        const cloudVersion = snapshot.val();
        if (typeof cloudVersion !== 'string') return;
        // بنعمل تحديث بس لو نسخة الداتابيز أحدث من اللي شغالة.
        // لو الداتابيز أقدم (بين النشر ورفع الرقم) مفيش أي حاجة بتحصل، فمفيش loop.
        if (appVersionCompare(cloudVersion, APP_VERSION_CODE) <= 0) return;
        appVersionScheduleReload(cloudVersion);
    }, function() { /* الاتصال قطع أو مفيش صلاحية: نسيب التطبيق شغال */ });
}

try { initAppVersionGuard(); } catch (e) { console.warn('initAppVersionGuard failed', e); }

// ربط تنظيف شاشة التحدي بكل تنقّل (بدل تعديل showViewSection نفسه)
(function () {
    const orig = window.showViewSection;
    if (typeof orig !== 'function') return;
    window.showViewSection = function (viewId) {
        try {
            if (viewId !== 'view-daily-challenge' && typeof dcCloseScreen === 'function') dcCloseScreen();
        } catch (e) {}
        const result = orig.apply(this, arguments);
        try { setTimeout(appVersionTryReload, 400); } catch (e) {}
        return result;
    };
})();
