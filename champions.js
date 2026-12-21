// ============================================================================
// 🏆 محرك دوري أبطال الدفعة (Champions League - Live Knockout Engine)
// ============================================================================

let clTournamentData = null;
let clActiveMatchId = null;
let clActiveRoundKey = null;
let clWaitInterval = null;
let clQuestionInterval = null;
let clCurrentQIndex = 0;
let clHasAnsweredCurrent = false;
let clMatchListener = null;
let clCountdownInterval = null;
let clAdvancePending = false;
// مدة العد التنازلي قبل أول سؤال (مللي ثانية)
const CL_COUNTDOWN_MS = 5000;

// أسماء الأدوار حسب السعة
const CL_ROUNDS_META = {
    64: ['r64', 'r32', 'r16', 'qf', 'sf', 'final'],
    32: ['r32', 'r16', 'qf', 'sf', 'final'],
    16: ['r16', 'qf', 'sf', 'final']
};

const CL_ROUND_TITLES = {
    r64: 'دور الـ 64',
    r32: 'دور الـ 32',
    r16: 'دور الـ 16',
    qf: 'ربع النهائي',
    sf: 'نصف النهائي',
    final: 'النهائي الكبير 🏆'
};

// فتح شاشة البطولة وتشغيل المزامنة اللحظية
function openChampionsLeagueView() {
    if (typeof playClickSound === 'function') playClickSound();
    navigateTo('view-champions-league', 'دوري أبطال الدفعة 🏆', 'بطولة خروج المغلوب المباشرة');
    initChampionsRealtimeSync();
}

// التبديل بين تبويبات البطولة
function switchCLTab(tabName, btnEl) {
    if (typeof playClickSound === 'function') playClickSound();
    document.querySelectorAll('.cl-tab-btn').forEach(b => b.classList.remove('active'));
    if (btnEl) btnEl.classList.add('active');

    document.querySelectorAll('.cl-tab-content').forEach(c => c.style.display = 'none');
    const target = document.getElementById(`cl-tab-${tabName}`);
    if (target) target.style.display = 'block';
    if (tabName === 'bracket') renderCLBracketTree();
    if (tabName === 'hall') renderCLHallOfFame();
}

// الاستماع اللحظي لكل بيانات البطولة من Firebase (بدون Refresh)
let clSyncCallback = null;
function initChampionsRealtimeSync() {
    if (clSyncCallback) db.ref('champions_league').off('value', clSyncCallback);
    clSyncCallback = snap => {
        clTournamentData = snap.exists() ? snap.val() : null;
        renderCLStageBox();
        const clView = document.getElementById('view-champions-league');
        if (clView && clView.classList.contains('active')) renderCLBracketTree();

        const regCountEl = document.getElementById('admin-cl-reg-count');
        if (regCountEl) {
            const count = (clTournamentData && clTournamentData.participants)
                ? Object.keys(clTournamentData.participants).length
                : 0;
            regCountEl.innerText = `${count} طالب`;
        }
        clAutoClaimMyPrize();
        // الأدمن الأساسي: تسجيل بطل الموسم في قاعة الأبطال تلقائياً بعد التتويج (مرة واحدة)
        if (currentUser && currentUser.phone === '01061032507') {
            clRecordChampionsHallOfFame().then(ok => { if (ok) renderAdminCLHallStatus(); }).catch(() => {});
        }
    };
    db.ref('champions_league').on('value', clSyncCallback);
}

function detachChampionsSync() {
    if (clSyncCallback) {
        try { db.ref('champions_league').off('value', clSyncCallback); } catch (e) {}
        clSyncCallback = null;
    }
}

// فصل مستمع البطولة عند مغادرة شاشتها (ما عدا ساحة المباراة/مباراة نشطة)
(function () {
    const orig = window.showViewSection;
    if (typeof orig !== 'function') return;
    window.showViewSection = function (viewId) {
        try {
            if (viewId !== 'view-champions-league' && viewId !== 'view-cl-arena' && !clMatchListener) detachChampionsSync();
        } catch (e) {}
        return orig.apply(this, arguments);
    };
})();

// تحويل تاريخ/وقت الميعاد إلى نص عربي واضح ومقروء
function formatCLScheduleText(isoOrText) {
    if (!isoOrText) return 'لم يحدد الموعد بعد';
    const ts = clParseSchedule(isoOrText);
    if (isNaN(ts)) return isoOrText;
    return new Date(ts).toLocaleString('ar-EG', {
        timeZone: 'Africa/Cairo',
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

// ================= 1. عرض شاشة المرحلة الحالية (تسجيل أو مباراتي) =================
function renderCLStageBox() {
    const box = document.getElementById('cl-dynamic-stage-box');
    if (!box) return;

    if (!clTournamentData || !clTournamentData.status || clTournamentData.status === 'idle') {
        box.innerHTML = `
        <div class="auth-card" style="text-align: center; padding: 30px 15px;">
            <div style="font-size: 3.2rem; margin-bottom: 10px;">🏆</div>
            <h3 style="color: var(--accent-gold); margin: 0 0 8px;">لا توجد بطولة نشطة حالياً</h3>
            <p style="color: var(--text-sub); font-size: 0.85rem;">ترقب الإعلان عن انطلاق الموسم الجديد قريباً!</p>
        </div>`;
        return;
    }

    const participants = clTournamentData.participants || {};
    const isRegistered = currentUser && participants[currentUser.phone];

    if (clTournamentData.status === 'registration') {
        const fee = parseInt(clTournamentData.entryFee || 0);
        box.innerHTML = `
        <div class="cl-vs-card">
            <div style="font-size: 3rem; margin-bottom: 6px;">🏆🔥</div>
            <h3 style="color: var(--accent-gold); margin: 0 0 8px; font-size: 1.15rem;">${clEsc(clTournamentData.title || 'دوري أبطال الدفعة')}</h3>
            <p style="color: #cbd5e1; font-size: 0.84rem; line-height: 1.6; margin-bottom: 16px;">
                باب التسجيل مفتوح الآن! المقاعد محدودة بنظام الأسبقية والقرعة العلنية بنظام خروج المغلوب المباشر.
            </p>
            ${isRegistered ? `
                <div style="background: rgba(16, 185, 129, 0.16); border: 1.5px solid #10b981; color: #10b981; padding: 12px; border-radius: 12px; font-weight: 900; font-size: 0.9rem;">
                    ✅ تم تسجيل اسمك في القرعة بنجاح!<br>
                    <span style="font-size: 0.76rem; color: #e2e8f0; font-weight: 700;">استعد.. سيتم إعلان جدول المباريات فور إغلاق التسجيل</span>
                </div>
            ` : `
                <button onclick="registerInChampionsLeague()" style="width: 100%; background: linear-gradient(135deg, var(--accent-gold) 0%, #b38600 100%); color: #000; border: none; padding: 13px; border-radius: 12px; font-size: 0.95rem; font-weight: 900; cursor: pointer;">
                    سجّل الآن في البطولة ${fee > 0 ? `(${fee} عملة 🪙)` : '(مجاناً 🎁)'}
                </button>
            `}
        </div>`;
        return;
    }

    if (clTournamentData.status === 'active' || clTournamentData.status === 'finished') {
        if (clTournamentData.status === 'finished' && clTournamentData.champion) {
            const champ = clTournamentData.champion;
            box.innerHTML = `
            <div class="cl-vs-card" style="border-color: #10b981;">
                <div style="font-size: 3.5rem; margin-bottom: 6px;">👑🏆</div>
                <div style="color: var(--accent-emerald); font-weight: 900; font-size: 0.85rem;">بطل ${clEsc(clTournamentData.title)}</div>
                <div class="avatar-box-wrapper" style="width: 80px; height: 80px; margin: 10px auto;">
                    ${(typeof getAvatarFrameOverlayHtml === 'function') ? getAvatarFrameOverlayHtml(CL_PRIZES.champion.frame) : ''}
                    <img src="${clSafeAvatar(champ.avatar)}" class="profile-avatar" style="width: 80px; height: 80px; border-color: #10b981;">
                </div>
                <h2 style="color: var(--accent-gold); margin: 4px 0;">${clEsc(champ.name)}</h2>
                ${(typeof getTitleBadgeHtml === 'function') ? getTitleBadgeHtml(CL_PRIZES.champion.title, CL_PRIZES.champion.titleRarity) : ''}
                <p style="color: #cbd5e1; font-size: 0.8rem;">ألف مبروك التتويج بلقب دوري أبطال الدفعة!</p>
            </div>`;
            return;
        }

        const myMatchInfo = findUserCurrentCLMatch(currentUser ? currentUser.phone : '');
        if (!myMatchInfo) {
            box.innerHTML = `
            <div class="auth-card" style="text-align: center; padding: 25px 15px;">
                <span style="font-size: 2.5rem; display: block; margin-bottom: 8px;">👀</span>
                <h4 style="color: var(--accent-gold); margin: 0 0 6px;">أنت تتابع البطولة كمشجع</h4>
                <p style="color: var(--text-sub); font-size: 0.82rem;">انتقل لتبويب <b>"🏆 شجرة البطولة"</b> لمتابعة النتائج المباشرة وصعود المتأهلين.</p>
            </div>`;
            return;
        }

        const { roundKey, match } = myMatchInfo;
        const p1 = match.p1 || { name: 'في انتظار المتأهل...', avatar: 'https://img.icons8.com/fluency/96/user-male.png' };
        const p2 = match.p2 || { name: 'في انتظار المتأهل...', avatar: 'https://img.icons8.com/fluency/96/user-male.png' };
        const isEliminated = match.status === 'finished' && match.winnerPhone !== currentUser.phone;
        const isWinner = match.status === 'finished' && match.winnerPhone === currentUser.phone;

        const rawSchedule = match.scheduleIso || match.scheduleTime || '';
        const parsedScheduleMs = rawSchedule ? clParseSchedule(rawSchedule) : NaN;
        const isBeforeSchedule = !isNaN(parsedScheduleMs) && clNow() < parsedScheduleMs;
        // افتح الزر تلقائياً في الميعاد من غير ما الطالب يعمل ريفريش
        clearTimeout(window.clStageTimer);
        if (isBeforeSchedule && (parsedScheduleMs - clNow()) < 6 * 3600 * 1000) {
            window.clStageTimer = setTimeout(renderCLStageBox, (parsedScheduleMs - clNow()) + 500);
        }
        const scheduleLabel = formatCLScheduleText(rawSchedule);

        let actionHTML = '';
        if (isEliminated) {
            actionHTML = `<div style="background: rgba(239, 68, 68, 0.15); border: 1px solid #ef4444; color: #ef4444; padding: 10px; border-radius: 10px; font-weight: 800; font-size: 0.85rem;">💔 انتهت رحلتك في البطولة عند ${CL_ROUND_TITLES[roundKey]} — حظ أوفر الموسم القادم!</div>`;
        } else if (isWinner) {
            actionHTML = `<div style="background: rgba(16, 185, 129, 0.15); border: 1px solid #10b981; color: #10b981; padding: 10px; border-radius: 10px; font-weight: 800; font-size: 0.85rem;">🎉 مبروك الفوز! تم تصعيدك تلقائياً للدور التالي في الشجرة.</div>`;
        } else if (!match.p1 || !match.p2) {
            actionHTML = `<div style="color: var(--accent-gold); font-size: 0.82rem; font-weight: 800;">⏳ في انتظار حسم مباراة خصمك في الدور السابق...</div>`;
        } else {
            const hasQuestions = clHasEnoughQuestions(match);
            actionHTML = `
                <div style="font-size: 0.78rem; color: var(--accent-gold); font-weight: 800; margin-bottom: 10px;">📅 موعد المباراة: ${clEsc(scheduleLabel)}</div>
                ${!hasQuestions ? `
                    <div style="background: rgba(255,255,255,0.06); padding: 10px; border-radius: 10px; font-size: 0.8rem; color: var(--text-sub);">
                        🔒 جاري تجهيز أسئلة المباراة من قِبل الإدارة...
                    </div>
                ` : isBeforeSchedule ? `
                    <div style="background: rgba(245, 158, 11, 0.14); border: 1px solid #f59e0b; color: #fbbf24; padding: 11px; border-radius: 10px; font-size: 0.8rem; font-weight: 800;">
                        🔒 لم يحن موعد المباراة بعد! سيُفتح الدخول تلقائياً في الموعد المحدد.
                    </div>
                ` : `
                    <button onclick="enterCLMatchArena(decodeURIComponent('${encArg(roundKey)}'), decodeURIComponent('${encArg(match.id)}'))" style="width: 100%; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #fff; border: none; padding: 13px; border-radius: 12px; font-size: 0.95rem; font-weight: 900; cursor: pointer; box-shadow: 0 4px 15px rgba(16,185,129,0.35);">
                        ⚔️ ادخل أرض الملعب الآن (Live)
                    </button>
                `}
            `;
        }

        box.innerHTML = `
        <div class="cl-vs-card">
            <span style="background: rgba(212,175,55,0.2); color: var(--accent-gold); padding: 4px 12px; border-radius: 20px; font-size: 0.75rem; font-weight: 900;">
                ${CL_ROUND_TITLES[roundKey]}
            </span>
            <div class="cl-vs-row">
                <div class="cl-player-box" style="${match.status === 'finished' && match.winnerPhone !== p1.phone ? 'opacity:0.4; filter:grayscale(100%);' : ''}">
                    <img src="${clSafeAvatar(p1.avatar)}" class="cl-player-avatar" loading="lazy" decoding="async">
                    <div class="cl-player-name">${clEsc(p1.name)}</div>
                    <div style="font-size: 1.1rem; font-weight: 900; color: var(--accent-gold);">${match.p1Score || 0}</div>
                </div>
                <div class="cl-vs-badge">VS</div>
                <div class="cl-player-box" style="${match.status === 'finished' && match.winnerPhone !== p2.phone ? 'opacity:0.4; filter:grayscale(100%);' : ''}">
                    <img src="${clSafeAvatar(p2.avatar)}" class="cl-player-avatar" loading="lazy" decoding="async">
                    <div class="cl-player-name">${clEsc(p2.name)}</div>
                    <div style="font-size: 1.1rem; font-weight: 900; color: var(--accent-gold);">${match.p2Score || 0}</div>
                </div>
            </div>
            ${actionHTML}
        </div>`;
    }
}

// تسجيل الطالب في البطولة
function registerInChampionsLeague() {
    if (!currentUser || !currentUser.phone) return;
    if (typeof playClickSound === 'function') playClickSound();

    const fee = parseInt((clTournamentData && clTournamentData.entryFee) || 0);
    if (fee > 0 && (currentUser.coins || 0) < fee) {
        showTopToast(`تحتاج إلى ${fee} عملة للاشتراك في البطولة! 🪙`, 'error');
        return;
    }

    if (fee > 0) {
        const newCoins = (currentUser.coins || 0) - fee;
        currentUser.coins = newCoins;
        db.ref(`users/${currentUser.phone}/coins`).set(newCoins);
    }

    db.ref(`champions_league/participants/${currentUser.phone}`).set({
        phone: currentUser.phone,
        name: currentUser.name,
        avatar: currentUser.avatar || 'https://img.icons8.com/fluency/96/user-male.png',
        joinedAt: Date.now()
    }).then(() => {
        if (typeof playSuccessSound === 'function') playSuccessSound();
        showTopToast('تم تسجيلك في دوري أبطال الدفعة بنجاح! 🏆', 'success');
    });
}

// البحث عن مباراة الطالب في الشجرة
function findUserCurrentCLMatch(phone) {
    if (!clTournamentData || !clTournamentData.matches || !phone) return null;
    const cap = clTournamentData.capacity || 16;
    const rounds = CL_ROUNDS_META[cap] || CL_ROUNDS_META[16];

    let lastFound = null;
    for (const rKey of rounds) {
        const rMatches = clTournamentData.matches[rKey] || {};
        for (const mId in rMatches) {
            const m = rMatches[mId];
            if ((m.p1 && m.p1.phone === phone) || (m.p2 && m.p2.phone === phone)) {
                lastFound = { roundKey: rKey, match: { id: mId, ...m } };
            }
        }
    }
    return lastFound;
}

// ================= 2. رسم شجرة البطولة اللحظية (Knockout Bracket) =================
function clEsc(v) {
    return String(v === undefined || v === null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function clSafeAvatar(u) {
    const s = String(u || '');
    return /^(https:\/\/|data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+\/=]+$)/.test(s)
        ? clEsc(s) : 'https://img.icons8.com/fluency/96/user-male.png';
}

function clMyPhone() {
    return (typeof currentUser !== 'undefined' && currentUser && currentUser.phone) ? String(currentUser.phone) : null;
}

function clIsMyMatch(m) {
    const ph = clMyPhone();
    if (!ph || !m) return false;
    return (m.p1 && String(m.p1.phone) === ph) || (m.p2 && String(m.p2.phone) === ph);
}

function clShowMyBracketMatch() {
    if (typeof playClickSound === 'function') playClickSound();
    const els = document.querySelectorAll('#cl-bracket-container .cl-wc-card.mine');
    if (!els.length) {
        if (typeof showTopToast === 'function') showTopToast('مش مسجل في مباريات البطولة دي', 'info');
        return;
    }
    els[els.length - 1].scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
}

function clBracketRounds() {
    const cap = (clTournamentData && clTournamentData.capacity) || 16;
    return CL_ROUNDS_META[cap] || CL_ROUNDS_META[16];
}

// كارت مباراة صغير
function clWcCard(m, isFinal) {
    if (!m) {
        return `<div class="cl-wc-card empty"><div class="cl-wc-team"><span class="cl-wc-name">---</span></div><div class="cl-wc-team"><span class="cl-wc-name">---</span></div></div>`;
    }
    const isFinished = m.status === 'finished';
    const isLive = m.status === 'playing' || m.status === 'waiting';
    const side = (p, score) => {
        const cls = isFinished ? (m.winnerPhone === (p && p.phone) ? 'winner' : 'eliminated') : '';
        const name = p ? p.name : '---';
        const img = (p && p.avatar) ? p.avatar : '';
        return `<div class="cl-wc-team ${cls}"><img src="${clSafeAvatar(img)}" class="cl-wc-img"><span class="cl-wc-name" dir="auto">${clEsc(name)}</span><span class="cl-wc-score">${score !== undefined ? clEsc(score) : '-'}</span></div>`;
    };
    const sched = clEsc(formatCLScheduleText(m.scheduleIso || m.scheduleTime));
    const meta = isLive ? '<div class="cl-wc-meta live">🔴 مباشر</div>' : (isFinished && m.winReason === 'forfeit' ? '<div class="cl-wc-meta">انسحاب</div>' : '');
    return `<div class="cl-wc-card ${isLive ? 'live-now' : ''} ${clIsMyMatch(m) ? 'mine' : ''} ${isFinal ? 'final' : ''}" title="${sched}">${side(m.p1, m.p1Score)}${side(m.p2, m.p2Score)}${meta}</div>`;
}

// عمود دور واحد لنص واحد من الشجرة
function clWcColumn(rKey, list, half, isLast) {
    let body = '';
    list.forEach((m, i) => {
        const pos = (i % 2 === 0) ? 'first' : 'second';
        body += `<div class="cl-wc-slot ${isLast ? 'last' : ''} ${pos}"><span class="cl-wc-in"></span>${clWcCard(m, false)}<span class="cl-wc-out"></span><span class="cl-wc-vl"></span></div>`;
    });
    return `<div class="cl-wc-col"><div class="cl-wc-head">${CL_ROUND_TITLES[rKey]}</div><div class="cl-wc-body">${body}</div></div>`;
}

function renderCLBracketTree() {
    const container = document.getElementById('cl-bracket-container');
    if (!container) return;

    if (!clTournamentData || !clTournamentData.matches) {
        container.innerHTML = '<div style="width:100%; text-align:center; padding:30px; color:var(--text-sub); font-size:0.85rem;">ستظهر شجرة المباريات هنا فور إجراء القرعة 🎲</div>';
        return;
    }

    const rounds = clBracketRounds();
    const cap = clTournamentData.capacity || 16;
    const mainRounds = rounds.filter(r => r !== 'final');
    const sortedList = (rKey, expected) => {
        const rM = clTournamentData.matches[rKey] || {};
        const keys = Object.keys(rM).sort((a, b) => parseInt(a.replace('m', '')) - parseInt(b.replace('m', '')));
        const arr = keys.map(k => rM[k]);
        while (arr.length < expected) arr.push(null);
        return arr;
    };

    let leftHtml = '';
    let rightCols = [];
    mainRounds.forEach((rKey, i) => {
        const expected = Math.max(2, cap / Math.pow(2, i + 1));
        const all = sortedList(rKey, expected);
        const half = Math.ceil(all.length / 2);
        const isLast = (i === mainRounds.length - 1);
        leftHtml += clWcColumn(rKey, all.slice(0, half), 'left', isLast);
        rightCols.unshift(clWcColumn(rKey, all.slice(half), 'right', isLast));
    });

    const finalMatch = sortedList('final', 1)[0];
    const centerHtml = `<div class="cl-wc-col center"><div class="cl-wc-head final">${CL_ROUND_TITLES.final}</div><div class="cl-wc-body"><div class="cl-wc-slot center"><span class="cl-wc-in l"></span>${clWcCard(finalMatch, true)}<span class="cl-wc-in r"></span></div></div></div>`;

    container.innerHTML = `<button class="cl-br-mine-btn" onclick="clShowMyBracketMatch()">⭐ مبارياتي</button>
        <div class="cl-wc-scroll"><div class="cl-wc">
            <div class="cl-wc-side left">${leftHtml}</div>
            ${centerHtml}
            <div class="cl-wc-side right">${rightCols.join('')}</div>
        </div></div>`;

    // نبدأ من النص (النهائي)
    const sc = container.querySelector('.cl-wc-scroll');
    if (sc && !container.dataset.cx) {
        sc.scrollLeft = (sc.scrollWidth - sc.clientWidth) / 2;
        container.dataset.cx = '1';
    }
}

// ================= 3. غرفة الانتظار (10 دقائق) والمباراة المباشرة =================
// وقت السيرفر (مش وقت تليفون الطالب) + قراءة الميعاد بتوقيت القاهرة
function clNow() {
    return (typeof getRealTimeMs === 'function') ? getRealTimeMs() : Date.now();
}

function clParseSchedule(s) {
    if (!s) return NaN;
    let str = String(s).trim();
    // الميعاد المحفوظ بدون منطقة زمنية (datetime-local) = توقيت القاهرة (UTC+2 في ديسمبر)
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(str)) str += '+02:00';
    return Date.parse(str);
}

// عدد الأسئلة بقى متغير لكل ماتش: سؤال السرعة (الهدف الذهبي) هو آخر سؤال في مصفوفة أسئلة الماتش.
// كده أي ماتش قديم بـ11 سؤال يفضل شغال، والجديد ينفع 16 (15 عادي + سؤال السرعة).
const CL_DEFAULT_Q_TOTAL = 16;
let clEditorQTotal = CL_DEFAULT_Q_TOTAL;
function clTotalQuestions(m) {
    const qs = (m && Array.isArray(m.questions)) ? m.questions : [];
    return qs.length;
}
function clGoldenIdx(m) {
    const n = clTotalQuestions(m);
    return n > 1 ? n - 1 : 0;
}
function clHasEnoughQuestions(m) {
    return !!(m && Array.isArray(m.questions) && m.questions.length >= 2);
}
// رقم السؤال الحالي: 0..(golden-1) أسئلة عادية، golden = سؤال السرعة، golden+ = أسئلة إضافية لو الاتنين غلطوا
function clQKey(m) {
    const q = m.currentQ || 0;
    const gi = clGoldenIdx(m);
    return q < gi ? q : gi + (m.gRound || 0);
}

function clSafeQ(q) {
    return { type: q.type || 'mcq', q: q.q, options: q.options || [], ans: q.ans };
}

// مجموعة أسئلة إضافية من ماتشات تانية (الأول سؤال الهدف الذهبي للماتشات اللي خلصت، بعدين اللي لسه، بعدين الأسئلة العادية)
function clBuildExtraPool() {
    const pool = [];
    const data = clTournamentData;
    if (!data || !data.matches) return pool;
    const cap = data.capacity || 16;
    const rounds = CL_ROUNDS_META[cap] || CL_ROUNDS_META[16];
    const finishedG = [], openG = [], finishedN = [], openN = [];
    rounds.forEach(rKey => {
        const rM = data.matches[rKey] || {};
        Object.keys(rM).forEach(mId => {
            if (rKey === clActiveRoundKey && mId === clActiveMatchId) return;
            const mm = rM[mId];
            const qs = mm && Array.isArray(mm.questions) ? mm.questions : null;
            if (!qs || qs.length < 2) return;
            const done = mm.status === 'finished';
            const g = qs[qs.length - 1];
            if (g && g.q && Array.isArray(g.options) && typeof g.ans === 'number') {
                (done ? finishedG : openG).push({ key: `${rKey}/${mId}:${qs.length - 1}`, q: clSafeQ(g) });
            }
            for (let i = 0; i < qs.length - 1; i++) {
                const n = qs[i];
                if (n && n.q && Array.isArray(n.options) && typeof n.ans === 'number') {
                    (done ? finishedN : openN).push({ key: `${rKey}/${mId}:${i}`, q: clSafeQ(n) });
                }
            }
        });
    });
    const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
    return shuffle(finishedG).concat(shuffle(openG), shuffle(finishedN), shuffle(openN));
}

// بداية الجولة الذهبية التالية (سؤال 12 وهكذا). بترجع نفس المباراة بعد التعديل.
function clStartNextGoldenRound(curr, pool) {
    const used = Array.isArray(curr.usedExtra) ? curr.usedExtra : [];
    const next = (pool || []).find(p => used.indexOf(p.key) === -1);
    if (!next || (curr.gRound || 0) >= 6) {
        curr.status = 'needs_admin';
        return curr;
    }
    curr.gRound = (curr.gRound || 0) + 1;
    curr.extraQ = next.q;
    curr.usedExtra = used.concat([next.key]);
    curr.qStartTime = clNow();
    return curr;
}

function enterCLMatchArena(roundKey, matchId) {
    if (!currentUser || !currentUser.phone) return;
    if (typeof playClickSound === 'function') playClickSound();

    clActiveRoundKey = roundKey;
    clActiveMatchId = matchId;
    clCurrentQIndex = -1;
    clHasAnsweredCurrent = false;

    navigateTo('view-cl-arena', 'أرض الملعب (مباشر) ⚔️', CL_ROUND_TITLES[roundKey]);

    const matchRef = db.ref(`champions_league/matches/${roundKey}/${matchId}`);

    matchRef.transaction(m => {
        if (!m || m.status === 'finished') return m;
        const isP1 = m.p1 && m.p1.phone === currentUser.phone;
        const isP2 = m.p2 && m.p2.phone === currentUser.phone;
        if (!isP1 && !isP2) return m;
        if (!m.p1 || !m.p2) return m;

        // ممنوع الدخول قبل الميعاد (بتوقيت السيرفر) أو لو الأسئلة ناقصة
        const sMs = clParseSchedule(m.scheduleIso || m.scheduleTime || '');
        if (!isNaN(sMs) && clNow() < sMs) return m;
        if (!clHasEnoughQuestions(m)) return m;

        if (isP1) m.p1Ready = true;
        if (isP2) m.p2Ready = true;

        // لو المباراة شغالة فعلاً: الدخول تاني (ريلود/فصل نت) مايصفرش حاجة
        if (m.status === 'playing' || m.status === 'needs_admin') return m;

        // إحنا في العد التنازلي: ممنوع نصفر أي حاجة. لو الوقت خلص نبدأ فوراً (إنقاذ لو الاتنين قفلوا الشاشة)
        if (m.status === 'countdown') {
            const st = m.startAt || clNow();
            if (clNow() >= st) {
                m.status = 'playing';
                if (!m.qStartTime || m.qStartTime < st) m.qStartTime = st;
            }
            return m;
        }

        if (m.p1Ready && m.p2Ready) {
            // عد تنازلي 5 ثواني قبل أول سؤال (وقت السيرفر). qStartTime = نهاية العد عشان الـ 15 ثانية تبدأ صح
            m.status = 'countdown';
            m.startAt = clNow() + CL_COUNTDOWN_MS;
            m.currentQ = 0;
            m.gRound = 0;
            m.qStartTime = m.startAt;
            m.p1Score = 0;
            m.p2Score = 0;
            m.p1AnsQ = -1;
            m.p2AnsQ = -1;
        } else if (!m.waitStartTime) {
            m.status = 'waiting';
            m.waitStartTime = clNow();
            m.firstArrivedPhone = currentUser.phone;
        }
        return m;
    }).then(res => {
        const v = res && res.snapshot ? res.snapshot.val() : null;
        if (!v) return;
        const mine = (v.p1 && v.p1.phone === currentUser.phone) ? v.p1Ready : v.p2Ready;
        if (v.status !== 'finished' && !mine) {
            if (typeof showTopToast === 'function') showTopToast('المباراة لسه ماتفتحتش أو الأسئلة مش جاهزة. حاول تاني في الميعاد.', 'info');
            if (clMatchListener) { clMatchListener.off(); clMatchListener = null; }
            openChampionsLeagueView();
        }
    });

    if (clMatchListener) clMatchListener.off();
    clMatchListener = matchRef;
    clMatchListener.on('value', snap => {
        if (!snap.exists()) return;
        const m = snap.val();
        handleLiveMatchState(m);
    });
}

function handleLiveMatchState(m) {
    const waitBox = document.getElementById('cl-arena-waiting');
    const playBox = document.getElementById('cl-arena-playing');

    if (m.status === 'finished') {
        clearInterval(clWaitInterval);
        clearInterval(clQuestionInterval);
        clearInterval(clCountdownInterval);
        const cdBoxF = document.getElementById('cl-countdown-box');
        if (cdBoxF) cdBoxF.style.display = 'none';
        if (clMatchListener) clMatchListener.off();

        // أي لاعب من الاتنين يكمل تصعيد الفائز لو لسه ماتعملش (لو تليفون الفايز فصل)
        if (!m.promotedDone && m.winnerPhone && clActiveRoundKey && clActiveMatchId) {
            finishCLMatchAndPromote(clActiveRoundKey, clActiveMatchId, m.winnerPhone, m.winReason || 'normal');
        }

        const iWon = m.winnerPhone === currentUser.phone;
        if (iWon) {
            if (typeof playSuccessSound === 'function') playSuccessSound();
            showTopToast('🎉 مبروك الفوز والتأهل للدور القادم!', 'success');
        } else {
            showTopToast('انتهت المباراة! حظ أوفر في البطولات القادمة.', 'error');
        }
        openChampionsLeagueView();
        return;
    }

    if (m.status === 'needs_admin') {
        clearInterval(clWaitInterval);
        clearInterval(clQuestionInterval);
        clearInterval(clCountdownInterval);
        showTopToast('⏳ المباراة متعادلة والإدارة هتحسمها حالاً، استنى في الصفحة', 'info');
        return;
    }

    if (m.status === 'waiting') {
        clearInterval(clCountdownInterval);
        const cdBoxW = document.getElementById('cl-countdown-box');
        if (cdBoxW) cdBoxW.style.display = 'none';
        waitBox.style.display = 'block';
        playBox.style.display = 'none';

        const opp = (m.p1 && m.p1.phone === currentUser.phone) ? m.p2 : m.p1;
        document.getElementById('cl-wait-opp-name').innerText = opp ? opp.name : 'الخصم';

        clearInterval(clWaitInterval);
        clWaitInterval = setInterval(() => {
            const elapsed = clNow() - (m.waitStartTime || clNow());
            const remaining = Math.max(0, 600000 - elapsed); // 10 دقائق = 600,000 مللي ثانية
            const mins = String(Math.floor(remaining / 60000)).padStart(2, '0');
            const secs = String(Math.floor((remaining % 60000) / 1000)).padStart(2, '0');
            const timerEl = document.getElementById('cl-wait-timer');
            if (timerEl) timerEl.innerText = `${mins}:${secs}`;

            if (remaining <= 0 && m.firstArrivedPhone === currentUser.phone) {
                clearInterval(clWaitInterval);
                finishCLMatchAndPromote(clActiveRoundKey, clActiveMatchId, currentUser.phone, 'forfeit');
            }
        }, 1000);
        return;
    }

    if (m.status === 'countdown') {
        clearInterval(clWaitInterval);
        clearInterval(clQuestionInterval);
        waitBox.style.display = 'none';
        playBox.style.display = 'block';

        const isP1c = m.p1 && m.p1.phone === currentUser.phone;
        const meC = isP1c ? m.p1 : m.p2;
        const oppC = isP1c ? m.p2 : m.p1;
        if (meC) {
            document.getElementById('cl-live-p1-img').src = meC.avatar || '';
            document.getElementById('cl-live-p1-name').innerText = meC.name;
            document.getElementById('cl-live-p1-score').innerText = isP1c ? (m.p1Score || 0) : (m.p2Score || 0);
        }
        if (oppC) {
            document.getElementById('cl-live-p2-img').src = oppC.avatar || '';
            document.getElementById('cl-live-p2-name').innerText = oppC.name;
            document.getElementById('cl-live-p2-score').innerText = isP1c ? (m.p2Score || 0) : (m.p1Score || 0);
        }

        // إخفاء السؤال والخيارات لغاية ما العد يخلص
        clCurrentQIndex = -1;
        clHasAnsweredCurrent = false;
        clAdvancePending = false;
        const cdBadge = document.getElementById('cl-live-q-badge');
        if (cdBadge) cdBadge.innerText = 'استعد...';
        const cdQText = document.getElementById('cl-live-q-text');
        if (cdQText) cdQText.innerText = '';
        const cdOpts = document.getElementById('cl-live-options');
        if (cdOpts) cdOpts.innerHTML = '';
        const cdGg = document.getElementById('cl-golden-goal-banner');
        if (cdGg) cdGg.style.display = 'none';
        const cdTimer = document.getElementById('cl-live-q-timer');
        if (cdTimer) cdTimer.innerText = '15s';
        const cdBox = document.getElementById('cl-countdown-box');
        if (cdBox) cdBox.style.display = 'flex';

        clearInterval(clCountdownInterval);
        const cdStartAt = m.startAt || clNow();
        const cdTick = () => {
            const cdRemaining = cdStartAt - clNow();
            const cdNum = document.getElementById('cl-countdown-num');
            if (cdNum) cdNum.innerText = cdRemaining > 0 ? String(Math.min(5, Math.ceil(cdRemaining / 1000))) : 'يلا!';
            if (cdRemaining <= 0) {
                clearInterval(clCountdownInterval);
                clCountdownInterval = null;
                clStartMatchAfterCountdown(clActiveRoundKey, clActiveMatchId);
            }
        };
        cdTick();
        clCountdownInterval = setInterval(cdTick, 200);
        return;
    }

    if (m.status === 'playing') {
        clearInterval(clWaitInterval);
        clearInterval(clCountdownInterval);
        const cdBoxHide = document.getElementById('cl-countdown-box');
        if (cdBoxHide) cdBoxHide.style.display = 'none';
        waitBox.style.display = 'none';
        playBox.style.display = 'block';

        const isP1 = m.p1.phone === currentUser.phone;
        const me = isP1 ? m.p1 : m.p2;
        const opp = isP1 ? m.p2 : m.p1;

        document.getElementById('cl-live-p1-img').src = me.avatar || '';
        document.getElementById('cl-live-p1-name').innerText = me.name;
        document.getElementById('cl-live-p1-score').innerText = isP1 ? (m.p1Score || 0) : (m.p2Score || 0);

        document.getElementById('cl-live-p2-img').src = opp.avatar || '';
        document.getElementById('cl-live-p2-name').innerText = opp.name;
        document.getElementById('cl-live-p2-score').innerText = isP1 ? (m.p2Score || 0) : (m.p1Score || 0);

        const qIdx = m.currentQ || 0;
        const gRound = m.gRound || 0;
        const qKey = clQKey(m);
        const questions = m.questions || [];

        if (qIdx === clGoldenIdx(m) && gRound === 0 && m.p1Score !== m.p2Score) {
            const winner = m.p1Score > m.p2Score ? m.p1.phone : m.p2.phone;
            finishCLMatchAndPromote(clActiveRoundKey, clActiveMatchId, winner, 'normal');
            return;
        }

        const isGoldenGoal = (qIdx >= clGoldenIdx(m));
        document.getElementById('cl-golden-goal-banner').style.display = isGoldenGoal ? 'block' : 'none';
        document.getElementById('cl-live-q-badge').innerText = isGoldenGoal
            ? (gRound === 0 ? '⚡ الهدف الذهبي' : `⚡ الهدف الذهبي - سؤال إضافي ${gRound}`)
            : `سؤال ${qIdx + 1} / ${clGoldenIdx(m)}`;

        const qObj = !isGoldenGoal ? questions[qIdx] : (gRound === 0 ? questions[clGoldenIdx(m)] : m.extraQ);

        if (clCurrentQIndex !== qKey || document.getElementById('cl-live-options').innerHTML === '') {
            clCurrentQIndex = qKey;
            clAdvancePending = false;
            // لو أنا جاوبت السؤال ده قبل كده (ريلود) مانسمحش بإجابة تانية
            clHasAnsweredCurrent = ((isP1 ? m.p1AnsQ : m.p2AnsQ) === qKey);
            renderLiveCLQuestion(qObj, qKey, isGoldenGoal, m.qStartTime || 0);
            if (clHasAnsweredCurrent) {
                document.querySelectorAll('#cl-live-options .quiz-option-btn').forEach(b => { b.disabled = true; });
                document.getElementById('cl-live-status-msg').innerText = 'تم تسجيل إجابتك، استنى باقي الوقت...';
            }
        }

        clearInterval(clQuestionInterval);
        clQuestionInterval = setInterval(() => {
            const qElapsedSec = (clNow() - (m.qStartTime || clNow())) / 1000;
            const qRem = Math.min(15, Math.max(0, 15 - Math.floor(qElapsedSec)));
            const qTimerEl = document.getElementById('cl-live-q-timer');
            if (qTimerEl) qTimerEl.innerText = `${qRem}s`;

            // أي لاعب يقدر يحرك السؤال بعد 15 ثانية (التحريك آمن لو الاتنين طلبوه). لو ماحصلش بنعيد المحاولة
            if (qElapsedSec >= 15 && !clAdvancePending) {
                clAdvancePending = true;
                clAdvanceQuestion(qKey);
            }
        }, 500);
    }
}

function renderLiveCLQuestion(qObj, qKey, isGoldenGoal, qStartTime) {
    if (!qObj) return;
    document.getElementById('cl-live-q-text').innerText = qObj.q;
    document.getElementById('cl-live-status-msg').innerText = '';
    const optBox = document.getElementById('cl-live-options');
    optBox.innerHTML = '';

    (qObj.options || []).forEach((optText, idx) => {
        const btn = document.createElement('button');
        btn.className = 'quiz-option-btn';
        btn.style.textAlign = 'right';
        btn.innerText = optText;
        btn.onclick = () => submitLiveCLAnswer(idx, qObj.ans, qKey, isGoldenGoal, btn, qStartTime);
        optBox.appendChild(btn);
    });
}

// تسجيل توقيت الإجابات في عقدة منفصلة (champions_league_log) — كتابة fire-and-forget بعد نجاح الترانزاكشن، مبتأثرش على الماتش نهائياً
function clLogAnswer(qKey, isGoldenGoal, selectedIdx, isCorrect, clickedAt, qStartTime) {
    try {
        if (!currentUser || !currentUser.phone) return;
        const msRaw = (typeof clickedAt === 'number' && typeof qStartTime === 'number') ? (clickedAt - qStartTime) : -1;
        db.ref(`champions_league_log/${clActiveRoundKey}/${clActiveMatchId}/${qKey}/${currentUser.phone}`).set({
            phone: currentUser.phone,
            qKey: qKey,
            golden: !!isGoldenGoal,
            selectedIdx: selectedIdx,
            correct: !!isCorrect,
            ms: Math.max(0, Math.min(20000, msRaw)),
            msRaw: msRaw,
            at: firebase.database.ServerValue.TIMESTAMP
        }).catch(() => {});
    } catch (e) {}
}

// تسجيل المحاولات المرفوضة (الوقت خلص / السؤال لسه مابدأش / تعارض) في عقدة منفصلة champions_league_rejects
function clLogReject(qKey, isGoldenGoal, selectedIdx, reason, clickedAt, qStartTime) {
    try {
        if (!currentUser || !currentUser.phone) return;
        const msRaw = (typeof clickedAt === 'number' && typeof qStartTime === 'number') ? (clickedAt - qStartTime) : -1;
        db.ref(`champions_league_rejects/${clActiveRoundKey}/${clActiveMatchId}/${qKey}/${currentUser.phone}`).push({
            phone: currentUser.phone,
            qKey: qKey,
            golden: !!isGoldenGoal,
            selectedIdx: selectedIdx,
            reason: String(reason || 'unknown'),
            ms: Math.max(0, Math.min(20000, msRaw)),
            msRaw: msRaw,
            at: firebase.database.ServerValue.TIMESTAMP
        }).catch(() => {});
    } catch (e) {}
}

function submitLiveCLAnswer(selectedIdx, correctIdx, qKey, isGoldenGoal, btnEl, qStartTime) {
    if (clHasAnsweredCurrent) return;
    clHasAnsweredCurrent = true;
    const clickedAt = clNow();

    const isCorrect = (selectedIdx === correctIdx);
    const allBtns = document.querySelectorAll('#cl-live-options .quiz-option-btn');
    allBtns.forEach(b => { b.disabled = true; });
    // مش بنكشف الإجابة الصح غير بعد ما الإجابة تتسجل فعلاً في الداتابيز
    if (btnEl) btnEl.style.borderColor = '#60a5fa';
    const clStatusEl = document.getElementById('cl-live-status-msg');
    if (clStatusEl) clStatusEl.innerText = '⏳ جاري تسجيل إجابتك...';

    const pool = isGoldenGoal ? clBuildExtraPool() : null;
    const matchRef = db.ref(`champions_league/matches/${clActiveRoundKey}/${clActiveMatchId}`);
    matchRef.transaction(m => {
        if (!m || m.status !== 'playing' || clQKey(m) !== qKey) return m;
        // ممنوع الإجابة قبل ما السؤال يبدأ (وقت بداية السؤال في المستقبل = لسه في العد التنازلي)
        if (clNow() < (m.qStartTime || 0)) return m;
        const isP1 = m.p1.phone === currentUser.phone;
        // إجابة واحدة بس لكل سؤال
        if ((isP1 ? m.p1AnsQ : m.p2AnsQ) === qKey) return m;

        if (isCorrect) {
            if (isP1) m.p1Score = (m.p1Score || 0) + 1;
            else m.p2Score = (m.p2Score || 0) + 1;

            if (isGoldenGoal) {
                m.status = 'finished';
                m.winnerPhone = currentUser.phone;
                m.winReason = 'golden_goal';
                return m;
            }
        }

        if (isP1) m.p1AnsQ = qKey;
        else m.p2AnsQ = qKey;

        if (m.p1AnsQ === qKey && m.p2AnsQ === qKey) {
            if (!isGoldenGoal) {
                m.currentQ = (m.currentQ || 0) + 1;
                if (m.currentQ === clGoldenIdx(m)) m.gRound = 0;
                m.qStartTime = clNow();
            } else {
                // الاتنين غلطوا في السؤال الذهبي: سؤال جديد من ماتش تاني
                return clStartNextGoldenRound(m, pool);
            }
        }
        return m;
    }).then(res => {
        const updated = res && res.snapshot ? res.snapshot.val() : null;
        const iAmP1 = !!(updated && updated.p1 && updated.p1.phone === currentUser.phone);
        const recorded = !!(updated && ((iAmP1 ? updated.p1AnsQ : updated.p2AnsQ) === qKey));
        if (!recorded) {
            // الإجابة ماتسجلتش (الوقت خلص / السؤال اتغير / المباراة خلصت) — بنقول للاعب بصراحة
            const stillCurrent = !!(updated && updated.status === 'playing' && clQKey(updated) === qKey && clNow() >= (updated.qStartTime || 0));
            clHasAnsweredCurrent = !stillCurrent;
            allBtns.forEach(b => { b.disabled = !stillCurrent; });
            if (stillCurrent && btnEl) btnEl.style.borderColor = '';
            const inCountdown = !!(updated && updated.status === 'countdown');
            clLogReject(qKey, isGoldenGoal, selectedIdx, inCountdown ? 'not_started' : (stillCurrent ? 'conflict' : 'expired'), clickedAt, qStartTime);
            if (clStatusEl) clStatusEl.innerText = inCountdown
                ? '⏳ استنى العد التنازلي يخلص الأول!'
                : (stillCurrent ? '⚠️ إجابتك ماتسجلتش، جرّب تاني بسرعة!' : '⏱️ انتهى وقت السؤال قبل ما إجابتك تتسجل.');
            return;
        }
        clLogAnswer(qKey, isGoldenGoal, selectedIdx, isCorrect, clickedAt, qStartTime);
        // الإجابة اتسجلت فعلاً: دلوقتي بس نكشف الصح والغلط
        allBtns.forEach((b, i) => { if (i === correctIdx) b.style.background = 'rgba(16, 185, 129, 0.25)'; });
        if (isCorrect) {
            if (typeof playSuccessSound === 'function') playSuccessSound();
            if (btnEl) btnEl.style.borderColor = '#10b981';
            if (clStatusEl) clStatusEl.innerText = isGoldenGoal ? '✅ إجابة صحيحة!' : '✅ إجابة صحيحة! في انتظار باقي ثواني الجولة...';
        } else {
            if (btnEl) { btnEl.style.background = 'rgba(239, 68, 68, 0.25)'; btnEl.style.borderColor = '#ef4444'; }
            if (clStatusEl) clStatusEl.innerText = '❌ إجابة خاطئة!';
        }
        if (updated && updated.status === 'finished' && updated.winnerPhone === currentUser.phone && !updated.promotedDone) {
            finishCLMatchAndPromote(clActiveRoundKey, clActiveMatchId, currentUser.phone, 'golden_goal');
        }
    });
}

// تحريك السؤال لما الوقت يخلص (أي لاعب). لو السؤال اتحرك بالفعل مفيش أي تأثير.
function clAdvanceQuestion(qKey) {
    const pool = clBuildExtraPool();
    const matchRef = db.ref(`champions_league/matches/${clActiveRoundKey}/${clActiveMatchId}`);
    matchRef.transaction(curr => {
        if (!curr || curr.status !== 'playing' || clQKey(curr) !== qKey) return curr;
        // ممنوع تحريك السؤال قبل ما وقته (15 ثانية) يخلص — حماية من التحريك المبكر
        if (clNow() - (curr.qStartTime || 0) < 14500) return curr;
        if ((curr.currentQ || 0) < clGoldenIdx(curr)) {
            curr.currentQ = (curr.currentQ || 0) + 1;
            if (curr.currentQ === clGoldenIdx(curr)) curr.gRound = 0;
            curr.qStartTime = clNow();
            return curr;
        }
        return clStartNextGoldenRound(curr, pool);
    }).then(res => {
        // لو التحريك ماحصلش (تعارض/شبكة) بنسمح للمؤقت إنه يعيد المحاولة بدل ما المباراة تقف
        if (!res || !res.committed) clAdvancePending = false;
    });
}

// بدء المباراة بعد ما العد التنازلي يخلص (آمنة لو الاتنين نادوها في نفس اللحظة)
function clStartMatchAfterCountdown(roundKey, matchId) {
    if (!roundKey || !matchId) return;
    const matchRef = db.ref(`champions_league/matches/${roundKey}/${matchId}`);
    matchRef.transaction(m => {
        if (!m || m.status !== 'countdown') return m;
        const st = m.startAt || clNow();
        if (clNow() < st) return m;
        m.status = 'playing';
        if (!m.qStartTime || m.qStartTime < st) m.qStartTime = st;
        return m;
    });
}

// ================= 4. حسم المباراة وتصعيد الفائز تلقائياً في الشجرة =================
function finishCLMatchAndPromote(roundKey, matchId, winnerPhone, reason) {
    const matchRef = db.ref(`champions_league/matches/${roundKey}/${matchId}`);
    // الحسم بـ transaction عشان مايحصلش حسم مرتين، والانسحاب مايتنفذش لو الخصم دخل في نفس اللحظة
    matchRef.transaction(m => {
        if (!m) return m;
        if (m.promotedDone) return; // اتحسمت قبل كده
        if (reason === 'forfeit' && m.status !== 'waiting') return;
        const w = (m.p1 && m.p1.phone === winnerPhone) ? m.p1 : ((m.p2 && m.p2.phone === winnerPhone) ? m.p2 : null);
        if (!w) return;
        m.status = 'finished';
        m.winnerPhone = winnerPhone;
        m.winReason = reason || 'normal';
        m.promotedDone = true;
        return m;
    }).then(res => {
        if (!res || !res.committed) return;
        const m = res.snapshot.val();
        const winnerObj = (m.p1 && m.p1.phone === winnerPhone) ? m.p1 : m.p2;
        if (!winnerObj) return;

        const cap = (clTournamentData && clTournamentData.capacity) || 16;
        const rounds = CL_ROUNDS_META[cap] || CL_ROUNDS_META[16];
        const rIdx = rounds.indexOf(roundKey);

        if (rIdx === rounds.length - 1) {
            const loserObj = (m.p1 && m.p1.phone === winnerPhone) ? m.p2 : m.p1;
            db.ref('champions_league').update({
                status: 'finished',
                champion: winnerObj,
                runnerUp: loserObj || null,
                prizes: {
                    champion: { coins: CL_PRIZES.champion.coins, xp: CL_PRIZES.champion.xp, frame: CL_PRIZES.champion.frame, title: CL_PRIZES.champion.title },
                    runnerUp: { coins: CL_PRIZES.runnerUp.coins, xp: CL_PRIZES.runnerUp.xp }
                }
            });
            return;
        }

        const nextRoundKey = rounds[rIdx + 1];
        const currentMatchNum = parseInt(matchId.replace('m', ''));
        const nextMatchNum = Math.ceil(currentMatchNum / 2);
        const nextMatchId = `m${nextMatchNum}`;
        const slot = (currentMatchNum % 2 === 1) ? 'p1' : 'p2';

        db.ref(`champions_league/matches/${nextRoundKey}/${nextMatchId}/${slot}`).set(winnerObj);
    });
}

// ================= جوايز البطولة =================
// كل الأرقام واسم اللقب والإطار بيتغيروا من هنا وبس
const CL_PRIZES = {
    champion: {
        xp: 5000,                          // XP البطل
        coins: 1000,                       // كوينز البطل (ثابتة — مفيش توزيع لفلوس الاشتراك)
        frame: 'frame_ring_champions',     // الإطار الحصري
        title: 'بطل الأبطال',              // اسم اللقب الحصري
        titleRarity: 'champion'            // شكل اللقب (شوف getTitleBadgeHtml)
    },
    runnerUp: { coins: 500, xp: 2000 }     // الوصيف: جايزة ثابتة
};

// معرّف اللقب جوه منظومة الألقاب (بيتضاف لخزانة الألقاب بتاعة البطل)
const CL_CHAMPION_TITLE_ID = 'cl_champion';
// نود قاعة أبطال المواسم (منفصلة عن لوحة الشرف العامة)
const CL_HALL_NODE = 'cl_hall_of_fame/seasons';

function clTournamentId() {
    return String((clTournamentData && clTournamentData.createdAt) || 'current');
}

function clGetFinalists() {
    if (!clTournamentData || !clTournamentData.matches) return null;
    const cap = clTournamentData.capacity || 16;
    const rounds = CL_ROUNDS_META[cap] || CL_ROUNDS_META[16];
    const finalKey = rounds[rounds.length - 1];
    const fm = clTournamentData.matches[finalKey];
    if (!fm) return null;
    const m = fm[Object.keys(fm)[0]];
    if (!m || !m.p1 || !m.p2) return null;
    return m;
}

// توزيع جايزة مرة واحدة بس (علم الاستلام جوه نود اللاعب نفسه — idempotent)
async function clClaimPrizeFor(phone, role) {
    const tid = clTournamentId();
    const p = (role === 'champion') ? CL_PRIZES.champion : CL_PRIZES.runnerUp;
    const claim = { role, coins: p.coins, xp: p.xp, at: firebase.database.ServerValue.TIMESTAMP };
    if (role === 'champion' && p.frame) claim.frame = p.frame;
    if (role === 'champion' && p.title) claim.title = p.title;
    // بوابة ذرية: لو الجايزة اتوزعت قبل كده مترجعش false وميتكررش شي
    const gate = await db.ref('users/' + phone + '/clPrizeClaims/' + tid).transaction(c => c ? undefined : claim);
    if (!gate || !gate.committed) return false;
    try {
        await db.ref('users/' + phone + '/coins').transaction(c => (typeof c === 'number' ? c : 0) + claim.coins);
    } catch (e) {}
    try {
        await db.ref('users/' + phone + '/xp').transaction(x => (typeof x === 'number' ? x : 0) + claim.xp);
    } catch (e) {}
    if (claim.frame) {
        try {
            await db.ref('users/' + phone + '/owned_frames').transaction(f => {
                f = Array.isArray(f) ? f : [];
                if (!f.includes(claim.frame)) f.push(claim.frame);
                return f;
            });
        } catch (e) {}
    }
    if (role === 'champion') await clGrantChampionTitle(phone);
    return true;
}

// اللقب الحصري: بيتضاف لخزانة ألقاب البطل ويترتدى فوراً (نفس منظومة الألقاب في البروفايل)
async function clGrantChampionTitle(phone) {
    const p = CL_PRIZES.champion;
    try {
        await db.ref('users/' + phone + '/claimed_achievements').transaction(list => {
            list = Array.isArray(list) ? list : [];
            if (!list.includes(CL_CHAMPION_TITLE_ID)) list.push(CL_CHAMPION_TITLE_ID);
            return list;
        });
    } catch (e) {}
    try {
        const upd = { active_title: p.title, active_title_rarity: p.titleRarity };
        if (p.frame) upd.active_frame = p.frame; // يترتدى الإطار مع اللقب فوراً
        await db.ref('users/' + phone).update(upd);
    } catch (e) {}
}

// قاعة أبطال المواسم: تتسجل مرة واحدة بعد التوزيع (وبتشتغل لكل المواسم الجاية)
async function clRecordChampionsHallOfFame() {
    if (!currentUser || currentUser.phone !== '01061032507') return false;
    if (!clTournamentData || clTournamentData.status !== 'finished' || !clTournamentData.champion) return false;
    const champ = clTournamentData.champion;
    if (!champ.phone) return false;
    const tid = clTournamentId();
    let committed = false;
    try {
        const res = await db.ref(CL_HALL_NODE).transaction(seasons => {
            seasons = seasons || {};
            const already = Object.keys(seasons).some(k => seasons[k] && String(seasons[k].tid) === String(tid));
            if (already) return; // مسجل قبل كده — منكتبش تاني
            const nums = Object.keys(seasons).map(n => parseInt(n, 10)).filter(n => !isNaN(n));
            const nextSeason = nums.length ? Math.max.apply(null, nums) + 1 : 1;
            seasons[String(nextSeason)] = {
                season: nextSeason,
                tid: String(tid),
                phone: String(champ.phone),
                name: String(champ.name || '').slice(0, 80),
                avatar: String(champ.avatar || '').slice(0, 100000),
                title: CL_PRIZES.champion.title,
                tournamentTitle: String(clTournamentData.title || '').slice(0, 120),
                at: Date.now()
            };
            return seasons;
        });
        committed = !!(res && res.committed);
    } catch (e) { committed = false; }
    return committed;
}

// عرض قاعة أبطال المواسم (تبويب مستقل جوه قسم دوري الأبطال)
function renderCLHallOfFame() {
    const box = document.getElementById('cl-hall-container');
    if (!box) return;
    if (!box.getAttribute('data-loaded')) box.innerHTML = '<div class="cl-hall-empty">جاري تحميل أبطال المواسم...</div>';
    db.ref(CL_HALL_NODE).once('value').then(snap => {
        const rows = [];
        snap.forEach(c => {
            const v = c.val();
            if (!v || !v.name) return;
            rows.push({
                season: parseInt(v.season || c.key, 10) || 0,
                name: v.name, avatar: v.avatar, title: v.title, tournamentTitle: v.tournamentTitle
            });
        });
        rows.sort((a, b) => a.season - b.season);
        box.setAttribute('data-loaded', '1');
        if (!rows.length) {
            box.innerHTML = '<div class="cl-hall-empty">لسه مفيش أبطال متسجلين. أول اسم هيتكتب هنا بعد التتويج 🏆</div>';
            return;
        }
        box.innerHTML = rows.map(r => `
            <div class="cl-hall-card">
                <div class="cl-hall-season">الموسم ${r.season}</div>
                <div class="avatar-box-wrapper cl-hall-avatar">
                    ${(typeof getAvatarFrameOverlayHtml === 'function') ? getAvatarFrameOverlayHtml(CL_PRIZES.champion.frame) : ''}
                    <img src="${clSafeAvatar(r.avatar)}" class="profile-avatar" loading="lazy">
                </div>
                <div class="cl-hall-name">${clEsc(r.name)}</div>
                ${(typeof getTitleBadgeHtml === 'function') ? getTitleBadgeHtml(r.title || CL_PRIZES.champion.title, CL_PRIZES.champion.titleRarity) : ''}
            </div>`).join('');
    }).catch(() => {
        box.innerHTML = '<div class="cl-hall-empty">تعذر تحميل قاعة الأبطال.</div>';
    });
}

// استلام تلقائي: أول ما البطل أو الوصيف يفتح التطبيق بعد النهائي
async function clAutoClaimMyPrize() {
    try {
        if (!currentUser || !currentUser.phone || !clTournamentData) return;
        if (clTournamentData.status !== 'finished' || !clTournamentData.champion || !clTournamentData.champion.phone) return;
        const champPhone = clTournamentData.champion.phone;
        let runnerPhone = (clTournamentData.runnerUp && clTournamentData.runnerUp.phone) || null;
        if (!runnerPhone) { const fm = clGetFinalists(); if (fm) runnerPhone = (fm.p1.phone === champPhone) ? fm.p2.phone : fm.p1.phone; }
        const role = (currentUser.phone === champPhone) ? 'champion' : (runnerPhone && currentUser.phone === runnerPhone ? 'runnerUp' : null);
        if (!role) return;
        const granted = await clClaimPrizeFor(currentUser.phone, role);
        if (granted) showTopToast(role === 'champion' ? '🏆 مبروك لقب البطل! نزلت جايزتك 🪙' : '🥈 مبروك المركز التاني! نزلت جايزتك 🪙', 'success');
    } catch (e) {}
}

// زرار الأدمن المضمون: توزيع كامل + لوحة الشرف (بيشتغل حتى لو اللاعب مستلمش تلقائي)
async function adminDistributeChampionsPrizes() {
    if (!currentUser || currentUser.phone !== "01061032507") { showTopToast('للأدمن الأساسي فقط', 'error'); return; }
    if (!clTournamentData || clTournamentData.status !== 'finished' || !clTournamentData.champion) { showTopToast('البطولة لسه ما خلصتش', 'error'); return; }
    const champPhone = clTournamentData.champion.phone;
    let runnerPhone = (clTournamentData.runnerUp && clTournamentData.runnerUp.phone) || null;
    if (!runnerPhone) { const fm = clGetFinalists(); if (fm) runnerPhone = (fm.p1.phone === champPhone) ? fm.p2.phone : fm.p1.phone; }
    const g1 = await clClaimPrizeFor(champPhone, 'champion');
    let g2 = false;
    if (runnerPhone) g2 = await clClaimPrizeFor(runnerPhone, 'runnerUp');
    try {
        await db.ref('honor_board/' + champPhone).set({
            name: String(clTournamentData.champion.name || '').slice(0, 60),
            avatar: String(clTournamentData.champion.avatar || '').slice(0, 100000),
            addedAt: Date.now()
        });
    } catch (e) {}
    const hallOk = await clRecordChampionsHallOfFame();
    try { await db.ref('champions_league/prizesDistributed').set({ tid: clTournamentId(), champion: champPhone, runnerUp: runnerPhone, hallSeason: hallOk ? true : false, at: firebase.database.ServerValue.TIMESTAMP }); } catch (e) {}
    renderAdminCLHallStatus();
    showTopToast((g1 || g2) ? '🏆 تم توزيع الجوايز بنجاح' : '✅ الجوايز كانت متوزعة قبل كده', 'success');
}

// حالة قاعة أبطال المواسم في لوحة الأدمن
function renderAdminCLHallStatus() {
    const el = document.getElementById('admin-cl-hall-status');
    if (!el) return;
    const tid = clTournamentId();
    db.ref(CL_HALL_NODE).once('value').then(snap => {
        let count = 0, mine = null;
        snap.forEach(c => {
            count++;
            const v = c.val();
            if (v && String(v.tid) === String(tid)) mine = v;
        });
        el.innerHTML = mine
            ? `🏛️ قاعة الأبطال: <b style="color:#10b981;">الموسم ${mine.season} متسجل ✅</b> — ${clEsc(mine.name || '')}`
            : `🏛️ قاعة الأبطال: ${count} موسم متسجل — الموسم الحالي لسه مش متسجل`;
    }).catch(() => { el.innerText = '🏛️ قاعة الأبطال: تعذر القراءة'; });
}

// ================= 5. لوحة تحكم الأدمن =================
function openAdminChampionsManager() {
    if (!currentUser || currentUser.phone !== "01061032507") { showTopToast('للأدمن الأساسي فقط', 'error'); return; }
    openModal('modal-admin-cl');
    initChampionsRealtimeSync();
    renderAdminMatchesEditor();
    renderAdminCLHallStatus();
}

function adminOpenCLRegistration() {
    const title = document.getElementById('admin-cl-title').value.trim() || 'دوري أبطال الدفعة';
    const fee = parseInt(document.getElementById('admin-cl-fee').value || 0);

    db.ref('champions_league').set({
        title: title,
        entryFee: fee,
        status: 'registration',
        createdAt: Date.now()
    }).then(() => {
        showTopToast('تم فتح باب التسجيل في دوري الأبطال! 🟢', 'success');
    });
}

function adminResetCLTournament() {
    if (!currentUser || currentUser.phone !== "01061032507") { showTopToast('للأدمن الأساسي فقط', 'error'); return; }
    if (!confirm('هل أنت متأكد من تصفير البطولة وحذف جميع المباريات؟')) return;
    db.ref('champions_league').remove().then(() => {
        showTopToast('تم تصفير البطولة بنجاح', 'info');
        renderAdminMatchesEditor();
    });
}

function adminGenerateCLDraw(capacity) {
    if (!currentUser || currentUser.phone !== "01061032507") { showTopToast('للأدمن الأساسي فقط', 'error'); return; }
    if (!clTournamentData || !clTournamentData.participants) {
        showTopToast('لا يوجد طلاب مسجلين لإجراء القرعة!', 'error');
        return;
    }

    let list = Object.values(clTournamentData.participants);
    if (list.length < 2) {
        showTopToast('يجب تسجيل طالبين على الأقل!', 'error');
        return;
    }

    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }

    list = list.slice(0, capacity);

    const rounds = CL_ROUNDS_META[capacity];
    const matchesTree = {};

    rounds.forEach((rKey, idx) => {
        const numMatches = capacity / Math.pow(2, idx + 1);
        matchesTree[rKey] = {};
        for (let m = 1; m <= numMatches; m++) {
            matchesTree[rKey][`m${m}`] = {
                status: 'scheduled',
                scheduleTime: '',
                scheduleIso: '',
                p1Score: 0,
                p2Score: 0
            };
        }
    });

    const firstRound = rounds[0];
    const firstRoundCount = capacity / 2;
    for (let m = 1; m <= firstRoundCount; m++) {
        const p1 = list[(m - 1) * 2] || null;
        const p2 = list[(m - 1) * 2 + 1] || null;
        matchesTree[firstRound][`m${m}`].p1 = p1;
        matchesTree[firstRound][`m${m}`].p2 = p2;

        if (p1 && !p2) {
            matchesTree[firstRound][`m${m}`].status = 'finished';
            matchesTree[firstRound][`m${m}`].winnerPhone = p1.phone;
            const nextR = rounds[1];
            const nextM = `m${Math.ceil(m / 2)}`;
            const slot = (m % 2 === 1) ? 'p1' : 'p2';
            if (nextR) matchesTree[nextR][nextM][slot] = p1;
        }
    }

    db.ref('champions_league').update({
        status: 'active',
        capacity: capacity,
        matches: matchesTree
    }).then(() => {
        showTopToast(`تم إجراء القرعة وتوزيع شجرة الـ ${capacity} بنجاح! 🎲🏆`, 'success');
        renderAdminMatchesEditor();
    });
}

function renderAdminMatchesEditor() {
    const box = document.getElementById('admin-cl-matches-manager');
    if (!box) return;

    db.ref('champions_league').once('value').then(snap => {
        if (!snap.exists() || !snap.val().matches) {
            box.innerHTML = '';
            return;
        }
        const data = snap.val();
        const cap = data.capacity || 16;
        const rounds = CL_ROUNDS_META[cap] || CL_ROUNDS_META[16];
        let html = `<h4 style="color: var(--accent-gold); margin: 10px 0;">📅 إدارة مواعيد وأسئلة المباريات (${CL_DEFAULT_Q_TOTAL} سؤال لكل ماتش)</h4>`;

        rounds.forEach(rKey => {
            const rMatches = data.matches[rKey] || {};
            html += `<div style="font-weight: 900; color: var(--accent-emerald); font-size: 0.85rem; margin: 10px 0 6px;">${CL_ROUND_TITLES[rKey]}</div>`;
            Object.keys(rMatches).sort((a, b) => parseInt(a.replace('m', '')) - parseInt(b.replace('m', ''))).forEach(mId => {
                const m = rMatches[mId];
                const p1Name = m.p1 ? m.p1.name : 'غير محدد';
                const p2Name = m.p2 ? m.p2.name : 'غير محدد';
                const qCount = m.questions ? m.questions.length : 0;
                const currentScheduleVal = m.scheduleIso || '';

                html += `
                <div style="background: var(--bg-primary); border: 1px solid var(--border-card); border-radius: 10px; padding: 10px; margin-bottom: 8px;">
                    <div style="font-size: 0.8rem; font-weight: 900; margin-bottom: 6px;">
                        [${mId.toUpperCase()}] ${p1Name} 🆚 ${p2Name}
                    </div>
                    <div style="display: flex; gap: 6px; margin-bottom: 6px;">
                        <input type="datetime-local" id="time_${rKey}_${mId}" value="${currentScheduleVal}" class="auth-input" style="flex: 1; font-size: 0.75rem; padding: 6px;">
                        <button onclick="adminSaveCLMatchTime(decodeURIComponent('${encArg(rKey)}'), decodeURIComponent('${encArg(mId)}'))" style="background: #3b82f6; color: #fff; border: none; border-radius: 8px; padding: 0 10px; font-size: 0.75rem; font-weight: 800; cursor: pointer;">حفظ الموعد</button>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span style="font-size: 0.74rem; color: ${qCount >= CL_DEFAULT_Q_TOTAL ? '#10b981' : '#f59e0b'}; font-weight: 800;">
                            الأسئلة المضافة: ${qCount} / ${CL_DEFAULT_Q_TOTAL}
                        </span>
                        <button onclick="adminPromptCLMatchQuestions(decodeURIComponent('${encArg(rKey)}'), decodeURIComponent('${encArg(mId)}'))" style="background: var(--accent-gold); color: #000; border: none; border-radius: 8px; padding: 5px 10px; font-size: 0.74rem; font-weight: 900; cursor: pointer;">
                            📝 إدخال الـ ${CL_DEFAULT_Q_TOTAL} سؤال
                        </button>
                    </div>
                </div>`;
            });
        });

        box.innerHTML = html;
    });
}

function adminSaveCLMatchTime(roundKey, matchId) {
    const val = document.getElementById(`time_${roundKey}_${matchId}`).value;
    if (!val) {
        if (typeof showTopToast === 'function') showTopToast('اختر تاريخ ووقت المباراة أولاً!', 'error');
        return;
    }
    const readableText = formatCLScheduleText(val);
    db.ref(`champions_league/matches/${roundKey}/${matchId}`).update({
        scheduleIso: val,
        scheduleTime: readableText
    }).then(() => {
        if (typeof showTopToast === 'function') showTopToast('تم حفظ موعد المباراة بنجاح ✅', 'success');
    });
}

// ================= محرر الفورم لأسئلة كل مباراة (اختر + صح وغلط) — العدد متغير =================
let clEditorRoundKey = null;
let clEditorMatchId = null;
let clEditorQuestionsDraft = [];
let clEditorActiveIdx = 0;

function createEmptyCLQuestion(type = 'mcq') {
    if (type === 'tf') {
        return { type: 'tf', q: '', options: ['صح', 'خطأ'], ans: 0 };
    }
    return { type: 'mcq', q: '', options: ['', '', '', ''], ans: 0 };
}

function adminPromptCLMatchQuestions(roundKey, matchId) {
    if (typeof playClickSound === 'function') playClickSound();
    clEditorRoundKey = roundKey;
    clEditorMatchId = matchId;
    clEditorActiveIdx = 0;

    const existingQuestions = (
        clTournamentData &&
        clTournamentData.matches &&
        clTournamentData.matches[roundKey] &&
        clTournamentData.matches[roundKey][matchId] &&
        Array.isArray(clTournamentData.matches[roundKey][matchId].questions)
    ) ? clTournamentData.matches[roundKey][matchId].questions : [];

    clEditorQuestionsDraft = [];
    clEditorQTotal = Math.max(CL_DEFAULT_Q_TOTAL, existingQuestions.length);
    for (let i = 0; i < clEditorQTotal; i++) {
        if (existingQuestions[i]) {
            const item = existingQuestions[i];
            const isTF = item.type === 'tf' || (
                Array.isArray(item.options) &&
                item.options.length === 2 &&
                item.options.includes('صح') &&
                item.options.includes('خطأ')
            );
            clEditorQuestionsDraft.push({
                type: isTF ? 'tf' : 'mcq',
                q: item.q || '',
                options: isTF
                    ? ['صح', 'خطأ']
                    : [
                        (item.options && item.options[0]) || '',
                        (item.options && item.options[1]) || '',
                        (item.options && item.options[2]) || '',
                        (item.options && item.options[3]) || ''
                    ],
                ans: typeof item.ans === 'number' ? item.ans : 0
            });
        } else {
            clEditorQuestionsDraft.push(createEmptyCLQuestion('mcq'));
        }
    }

    const titleEl = document.getElementById('cl-q-editor-title');
    if (titleEl) {
        titleEl.innerText = `📝 أسئلة المباراة [${matchId.toUpperCase()}] - ${CL_ROUND_TITLES[roundKey] || roundKey}`;
    }

    openModal('modal-cl-questions-editor');
    renderCLQuestionSlotsBar();
    loadCLQuestionSlotToForm(0);
}

function renderCLQuestionSlotsBar() {
    const bar = document.getElementById('cl-q-slots-bar');
    if (!bar) return;

    let html = '';
    for (let i = 0; i < clEditorQTotal; i++) {
        const isGolden = (i === clEditorQTotal - 1);
        const isCurrent = (i === clEditorActiveIdx);
        const isReady = isCLQuestionComplete(clEditorQuestionsDraft[i]);

        let bg = 'var(--bg-secondary)';
        let color = 'var(--text-main)';
        let border = isReady ? '#10b981' : 'var(--border-card)';

        if (isCurrent) {
            bg = isGolden ? '#ef4444' : 'var(--accent-gold)';
            color = isGolden ? '#fff' : '#000';
            border = isGolden ? '#ef4444' : 'var(--accent-gold)';
        }

        const label = isGolden ? `⚡${clEditorQTotal}` : `${i + 1}`;
        html += `
        <button type="button" onclick="selectCLQuestionSlot(${i})"
            style="padding: 7px 4px; border-radius: 8px; border: 1.5px solid ${border}; background: ${bg}; color: ${color}; font-weight: 900; font-size: 0.78rem; cursor: pointer;">
            ${label} ${isReady && !isCurrent ? '✓' : ''}
        </button>`;
    }
    bar.innerHTML = html;
}

function isCLQuestionComplete(qObj) {
    if (!qObj || !qObj.q || !qObj.q.trim()) return false;
    if (qObj.type === 'tf') {
        return qObj.ans === 0 || qObj.ans === 1;
    }
    const filledOptions = (qObj.options || []).filter(o => o && o.trim().length > 0);
    return filledOptions.length >= 2 && (qObj.ans >= 0 && qObj.ans <= 3) && Boolean((qObj.options[qObj.ans] || '').trim());
}

function selectCLQuestionSlot(idx) {
    saveCurrentCLQuestionSlot(false);
    clEditorActiveIdx = idx;
    renderCLQuestionSlotsBar();
    loadCLQuestionSlotToForm(idx);
}

function loadCLQuestionSlotToForm(idx) {
    const qObj = clEditorQuestionsDraft[idx] || createEmptyCLQuestion('mcq');
    const isGolden = (idx === clEditorQTotal - 1);

    const badgeEl = document.getElementById('cl-q-slot-badge');
    if (badgeEl) {
        badgeEl.innerHTML = isGolden
            ? `⚡ السؤال رقم ${clEditorQTotal}: سؤال السرعة الحاسم (الهدف الذهبي عند التعادل)`
            : `🎯 السؤال الأساسي رقم ${idx + 1} من ${clEditorQTotal - 1}`;
        badgeEl.style.color = isGolden ? '#ef4444' : 'var(--accent-emerald)';
    }

    const typeSelect = document.getElementById('cl-q-type-select');
    if (typeSelect) typeSelect.value = qObj.type || 'mcq';

    const textInput = document.getElementById('cl-q-text-input');
    if (textInput) textInput.value = qObj.q || '';

    renderCLQuestionOptionsEditor(qObj);
}

function onCLQuestionTypeChange() {
    const newType = document.getElementById('cl-q-type-select').value;
    const currentText = document.getElementById('cl-q-text-input').value;

    const updated = createEmptyCLQuestion(newType);
    updated.q = currentText;
    clEditorQuestionsDraft[clEditorActiveIdx] = updated;

    renderCLQuestionOptionsEditor(updated);
    renderCLQuestionSlotsBar();
}

function renderCLQuestionOptionsEditor(qObj) {
    const container = document.getElementById('cl-q-options-editor');
    if (!container) return;

    const currentAns = typeof qObj.ans === 'number' ? qObj.ans : 0;

    if (qObj.type === 'tf') {
        container.innerHTML = `
            <div style="font-size: 0.76rem; color: var(--text-sub); font-weight: 800;">اختر الإجابة الصحيحة:</div>
            <label style="display: flex; align-items: center; gap: 8px; background: var(--bg-secondary); border: 1.5px solid ${currentAns === 0 ? '#10b981' : 'var(--border-card)'}; padding: 9px 12px; border-radius: 10px; cursor: pointer; font-weight: 800; font-size: 0.85rem;">
                <input type="radio" name="cl_correct_opt" value="0" ${currentAns === 0 ? 'checked' : ''} onchange="updateCLSelectedAns(0)">
                <span>✅ صح</span>
            </label>
            <label style="display: flex; align-items: center; gap: 8px; background: var(--bg-secondary); border: 1.5px solid ${currentAns === 1 ? '#10b981' : 'var(--border-card)'}; padding: 9px 12px; border-radius: 10px; cursor: pointer; font-weight: 800; font-size: 0.85rem;">
                <input type="radio" name="cl_correct_opt" value="1" ${currentAns === 1 ? 'checked' : ''} onchange="updateCLSelectedAns(1)">
                <span>❌ خطأ</span>
            </label>
        `;
        return;
    }

    let html = `<div style="font-size: 0.76rem; color: var(--text-sub); font-weight: 800;">اكتب الاختيارات وحدد الدائرة بجانب الإجابة الصحيحة:</div>`;
    for (let i = 0; i < 4; i++) {
        const optVal = (qObj.options && qObj.options[i]) ? qObj.options[i] : '';
        const checked = (currentAns === i);
        html += `
        <div style="display: flex; align-items: center; gap: 8px; background: var(--bg-secondary); border: 1.5px solid ${checked ? '#10b981' : 'var(--border-card)'}; padding: 6px 10px; border-radius: 10px;">
            <input type="radio" name="cl_correct_opt" value="${i}" ${checked ? 'checked' : ''} title="تحديد كإجابة صحيحة" onchange="updateCLSelectedAns(${i})" style="width: 18px; height: 18px; accent-color: #10b981; cursor: pointer;">
            <input type="text" id="cl_opt_input_${i}" value="${optVal.replace(/"/g, '&quot;')}" placeholder="اختيار ${i + 1}" oninput="syncCLOptionInput(${i})"
                style="flex: 1; background: transparent; border: none; color: var(--text-main); font-size: 0.84rem; font-weight: 700; outline: none;">
        </div>`;
    }
    container.innerHTML = html;
}

function updateCLSelectedAns(ansIdx) {
    saveCurrentCLQuestionSlot(false);
    clEditorQuestionsDraft[clEditorActiveIdx].ans = ansIdx;
    renderCLQuestionOptionsEditor(clEditorQuestionsDraft[clEditorActiveIdx]);
    renderCLQuestionSlotsBar();
}

function syncCLOptionInput(optIdx) {
    const inp = document.getElementById(`cl_opt_input_${optIdx}`);
    if (!inp) return;
    clEditorQuestionsDraft[clEditorActiveIdx].options[optIdx] = inp.value;
    renderCLQuestionSlotsBar();
}

function saveCurrentCLQuestionSlot(moveNext = false) {
    const qObj = clEditorQuestionsDraft[clEditorActiveIdx];
    if (!qObj) return;

    const typeSelect = document.getElementById('cl-q-type-select');
    const textInput = document.getElementById('cl-q-text-input');
    const checkedRadio = document.querySelector('input[name="cl_correct_opt"]:checked');

    qObj.type = typeSelect ? typeSelect.value : 'mcq';
    qObj.q = textInput ? textInput.value.trim() : '';
    qObj.ans = checkedRadio ? parseInt(checkedRadio.value, 10) : 0;

    if (qObj.type === 'tf') {
        qObj.options = ['صح', 'خطأ'];
    } else {
        qObj.options = [0, 1, 2, 3].map(i => {
            const el = document.getElementById(`cl_opt_input_${i}`);
            return el ? el.value.trim() : ((qObj.options && qObj.options[i]) || '').trim();
        });
    }

    renderCLQuestionSlotsBar();

    if (moveNext) {
        clEditorActiveIdx = (clEditorActiveIdx + 1) % clEditorQTotal;
        renderCLQuestionSlotsBar();
        loadCLQuestionSlotToForm(clEditorActiveIdx);
    }
}

function saveAllCLQuestionsToFirebase() {
    saveCurrentCLQuestionSlot(false);

    const incompleteSlots = [];
    const cleanQuestions = [];

    for (let i = 0; i < clEditorQTotal; i++) {
        const q = clEditorQuestionsDraft[i];
        if (!isCLQuestionComplete(q)) {
            incompleteSlots.push(i === clEditorQTotal - 1 ? `${clEditorQTotal} (الهدف الذهبي)` : `${i + 1}`);
        } else {
            const filteredOpts = q.type === 'tf'
                ? ['صح', 'خطأ']
                : q.options.filter(o => o && o.trim().length > 0);
            const selectedOptText = q.options[q.ans];
            const finalAnsIdx = Math.max(0, filteredOpts.indexOf(selectedOptText));

            cleanQuestions.push({
                type: q.type,
                q: q.q.trim(),
                options: filteredOpts,
                ans: finalAnsIdx
            });
        }
    }

    if (incompleteSlots.length > 0) {
        if (typeof showTopToast === 'function') {
            showTopToast(`أكمل السؤال واختر الإجابة الصح في الخانات: ${incompleteSlots.join('، ')}`, 'error');
        }
        return;
    }

    db.ref(`champions_league/matches/${clEditorRoundKey}/${clEditorMatchId}/questions`)
        .set(cleanQuestions)
        .then(() => {
            if (typeof playSuccessSound === 'function') playSuccessSound();
            if (typeof showTopToast === 'function') {
                showTopToast(`تم حفظ الـ ${clEditorQTotal} سؤال للمباراة بنجاح! 🔥`, 'success');
            }
            closeModal('modal-cl-questions-editor');
            renderAdminMatchesEditor();
        });
}

// تحسين تنسيق مدخلات مودال إدارة دوري الأبطال ومنع بقاء التبويب نشطاً عند التنقل
(function fixAdminCLUI() {
    const styleFix = document.createElement('style');
    styleFix.innerHTML = `
        #modal-admin-cl .auth-input {
            width: 100% !important;
            box-sizing: border-box !important;
            padding: 10px 12px !important;
            font-size: 0.88rem !important;
            text-align: right !important;
            direction: rtl !important;
            background: var(--bg-secondary) !important;
            color: var(--text-main) !important;
            border: 1.5px solid var(--border-card) !important;
            border-radius: 10px !important;
        }
        #modal-admin-cl .modal-box {
            max-width: 440px !important;
            width: 92% !important;
        }
    `;
    document.head.appendChild(styleFix);

    const origSwitchAdminTab = window.switchAdminTab;
    if (typeof origSwitchAdminTab === 'function') {
        window.switchAdminTab = function(tabName) {
            const clBtn = document.getElementById('tab-admin-champions');
            if (clBtn && tabName !== 'champions') {
                clBtn.classList.remove('active');
            }
            return origSwitchAdminTab.apply(this, arguments);
        };
    }
})();
