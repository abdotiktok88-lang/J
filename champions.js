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
}

// الاستماع اللحظي لكل بيانات البطولة من Firebase (بدون Refresh)
function initChampionsRealtimeSync() {
    db.ref('champions_league').on('value', snap => {
        clTournamentData = snap.exists() ? snap.val() : null;
        renderCLStageBox();
        renderCLBracketTree();

        const regCountEl = document.getElementById('admin-cl-reg-count');
        if (regCountEl) {
            const count = (clTournamentData && clTournamentData.participants)
                ? Object.keys(clTournamentData.participants).length
                : 0;
            regCountEl.innerText = `${count} طالب`;
        }
    });
}

// تحويل تاريخ/وقت الميعاد إلى نص عربي واضح ومقروء
function formatCLScheduleText(isoOrText) {
    if (!isoOrText) return 'لم يحدد الموعد بعد';
    const ts = Date.parse(isoOrText);
    if (isNaN(ts)) return isoOrText;
    return new Date(ts).toLocaleString('ar-EG', {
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
            <h3 style="color: var(--accent-gold); margin: 0 0 8px; font-size: 1.15rem;">${clTournamentData.title || 'دوري أبطال الدفعة'}</h3>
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
                <div style="color: var(--accent-emerald); font-weight: 900; font-size: 0.85rem;">بطل ${clTournamentData.title}</div>
                <img src="${champ.avatar || 'https://img.icons8.com/fluency/96/user-male.png'}" class="cl-player-avatar" style="width: 80px; height: 80px; margin: 10px auto; border-color: #10b981;">
                <h2 style="color: var(--accent-gold); margin: 4px 0;">${champ.name}</h2>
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
        const parsedScheduleMs = rawSchedule ? Date.parse(rawSchedule) : NaN;
        const isBeforeSchedule = !isNaN(parsedScheduleMs) && Date.now() < parsedScheduleMs;
        const scheduleLabel = formatCLScheduleText(rawSchedule);

        let actionHTML = '';
        if (isEliminated) {
            actionHTML = `<div style="background: rgba(239, 68, 68, 0.15); border: 1px solid #ef4444; color: #ef4444; padding: 10px; border-radius: 10px; font-weight: 800; font-size: 0.85rem;">💔 انتهت رحلتك في البطولة عند ${CL_ROUND_TITLES[roundKey]} — حظ أوفر الموسم القادم!</div>`;
        } else if (isWinner) {
            actionHTML = `<div style="background: rgba(16, 185, 129, 0.15); border: 1px solid #10b981; color: #10b981; padding: 10px; border-radius: 10px; font-weight: 800; font-size: 0.85rem;">🎉 مبروك الفوز! تم تصعيدك تلقائياً للدور التالي في الشجرة.</div>`;
        } else if (!match.p1 || !match.p2) {
            actionHTML = `<div style="color: var(--accent-gold); font-size: 0.82rem; font-weight: 800;">⏳ في انتظار حسم مباراة خصمك في الدور السابق...</div>`;
        } else {
            const hasQuestions = Array.isArray(match.questions) && match.questions.length >= 11;
            actionHTML = `
                <div style="font-size: 0.78rem; color: var(--accent-gold); font-weight: 800; margin-bottom: 10px;">📅 موعد المباراة: ${scheduleLabel}</div>
                ${!hasQuestions ? `
                    <div style="background: rgba(255,255,255,0.06); padding: 10px; border-radius: 10px; font-size: 0.8rem; color: var(--text-sub);">
                        🔒 جاري تجهيز أسئلة المباراة من قِبل الإدارة...
                    </div>
                ` : isBeforeSchedule ? `
                    <div style="background: rgba(245, 158, 11, 0.14); border: 1px solid #f59e0b; color: #fbbf24; padding: 11px; border-radius: 10px; font-size: 0.8rem; font-weight: 800;">
                        🔒 لم يحن موعد المباراة بعد! سيُفتح الدخول تلقائياً في الموعد المحدد.
                    </div>
                ` : `
                    <button onclick="enterCLMatchArena('${roundKey}', '${match.id}')" style="width: 100%; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #fff; border: none; padding: 13px; border-radius: 12px; font-size: 0.95rem; font-weight: 900; cursor: pointer; box-shadow: 0 4px 15px rgba(16,185,129,0.35);">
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
                    <img src="${p1.avatar}" class="cl-player-avatar">
                    <div class="cl-player-name">${p1.name}</div>
                    <div style="font-size: 1.1rem; font-weight: 900; color: var(--accent-gold);">${match.p1Score || 0}</div>
                </div>
                <div class="cl-vs-badge">VS</div>
                <div class="cl-player-box" style="${match.status === 'finished' && match.winnerPhone !== p2.phone ? 'opacity:0.4; filter:grayscale(100%);' : ''}">
                    <img src="${p2.avatar}" class="cl-player-avatar">
                    <div class="cl-player-name">${p2.name}</div>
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
let clBracketSel = null;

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

function clBracketRounds() {
    const cap = (clTournamentData && clTournamentData.capacity) || 16;
    return CL_ROUNDS_META[cap] || CL_ROUNDS_META[16];
}

function clRoundMatchKeys(rKey) {
    const rMatches = (clTournamentData && clTournamentData.matches && clTournamentData.matches[rKey]) || {};
    return Object.keys(rMatches).sort((a, b) => parseInt(a.replace('m', '')) - parseInt(b.replace('m', '')));
}

function clMyPhone() {
    return (typeof currentUser !== 'undefined' && currentUser && currentUser.phone) ? String(currentUser.phone) : null;
}

function clIsMyMatch(m) {
    const ph = clMyPhone();
    if (!ph || !m) return false;
    return (m.p1 && String(m.p1.phone) === ph) || (m.p2 && String(m.p2.phone) === ph);
}

// آخر دور فيه مباراة للطالب الحالي
function clMyRoundKey() {
    let found = null;
    clBracketRounds().forEach(rKey => {
        const rMatches = clTournamentData.matches[rKey] || {};
        if (Object.keys(rMatches).some(k => clIsMyMatch(rMatches[k]))) found = rKey;
    });
    return found;
}

// الدور الافتراضي: أول دور فيه مباراة لسه ما خلصتش، وإلا آخر دور فيه مباريات
function clDefaultRoundKey() {
    const rounds = clBracketRounds();
    let lastWithMatches = rounds[0];
    for (const rKey of rounds) {
        const keys = clRoundMatchKeys(rKey);
        if (keys.length === 0) continue;
        lastWithMatches = rKey;
        const rMatches = clTournamentData.matches[rKey];
        if (keys.some(k => rMatches[k].status !== 'finished')) return rKey;
    }
    return lastWithMatches;
}

function clSelectBracketRound(rKey) {
    if (typeof playClickSound === 'function') playClickSound();
    clBracketSel = rKey;
    renderCLBracketTree();
}

function clShowMyBracketMatch() {
    if (typeof playClickSound === 'function') playClickSound();
    if (!clTournamentData || !clTournamentData.matches) return;
    const r = clMyRoundKey();
    if (!r) {
        if (typeof showTopToast === 'function') showTopToast('مش مسجل في مباريات البطولة دي', 'info');
        return;
    }
    clBracketSel = r;
    renderCLBracketTree();
    const el = document.querySelector('#cl-bracket-container .cl-match-node.mine');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function renderCLBracketTree() {
    const container = document.getElementById('cl-bracket-container');
    if (!container) return;

    if (!clTournamentData || !clTournamentData.matches) {
        container.innerHTML = '<div style="width:100%; text-align:center; padding:30px; color:var(--text-sub); font-size:0.85rem;">ستظهر شجرة المباريات هنا فور إجراء القرعة 🎲</div>';
        return;
    }

    const rounds = clBracketRounds();
    const validSel = clBracketSel && rounds.includes(clBracketSel);
    const sel = validSel ? clBracketSel : clDefaultRoundKey();
    const myRound = clMyRoundKey();

    // شريط تابات الأدوار
    let tabs = '<div class="cl-br-tabs">';
    rounds.forEach(rKey => {
        const keys = clRoundMatchKeys(rKey);
        const rMatches = (clTournamentData.matches[rKey]) || {};
        const anyLive = keys.some(k => rMatches[k].status === 'playing' || rMatches[k].status === 'waiting');
        const allDone = keys.length > 0 && keys.every(k => rMatches[k].status === 'finished');
        const badge = anyLive ? ' <span class="cl-br-dot live"></span>' : (allDone ? ' ✓' : '');
        const mineMark = (rKey === myRound) ? ' ⭐' : '';
        tabs += `<button class="cl-br-tab ${rKey === sel ? 'active' : ''} ${keys.length === 0 ? 'empty' : ''}" data-round="${rKey}" onclick="clSelectBracketRound('${rKey}')">${CL_ROUND_TITLES[rKey]}${mineMark}${badge}</button>`;
    });
    tabs += '</div>';

    const mineBtn = `<button class="cl-br-mine-btn" onclick="clShowMyBracketMatch()">⭐ مبارياتي</button>`;

    // كروت الدور المختار
    const keys = clRoundMatchKeys(sel);
    const rMatches = clTournamentData.matches[sel] || {};
    let cards = '';
    if (keys.length === 0) {
        cards = '<div class="cl-br-empty">⏳ الدور ده لسه ما بدأش. هيظهر هنا أول ما يتحدد المتأهلين.</div>';
    } else {
        keys.forEach(mId => {
            const m = rMatches[mId];
            const isFinished = m.status === 'finished';
            const isLive = m.status === 'playing' || m.status === 'waiting';

            const p1Name = m.p1 ? m.p1.name : '---';
            const p2Name = m.p2 ? m.p2.name : '---';
            const p1Img = (m.p1 && m.p1.avatar) ? m.p1.avatar : '';
            const p2Img = (m.p2 && m.p2.avatar) ? m.p2.avatar : '';

            const p1Class = isFinished ? (m.winnerPhone === (m.p1 && m.p1.phone) ? 'winner' : 'eliminated') : '';
            const p2Class = isFinished ? (m.winnerPhone === (m.p2 && m.p2.phone) ? 'winner' : 'eliminated') : '';

            let statusTag = formatCLScheduleText(m.scheduleIso || m.scheduleTime);
            if (isLive) statusTag = '🔴 مباشر الآن';
            else if (isFinished) statusTag = m.winReason === 'forfeit' ? 'انتهت (انسحاب)' : 'انتهت';

            const mine = clIsMyMatch(m);
            cards += `
            <div class="cl-match-node cl-br-card ${isLive ? 'live-now' : ''} ${mine ? 'mine' : ''}">
                ${mine ? '<div class="cl-br-mine-tag">⭐ مباراتك</div>' : ''}
                <div class="cl-node-team ${p1Class}">
                    <div class="cl-node-info">
                        <img src="${clSafeAvatar(p1Img)}" class="cl-node-img">
                        <span class="cl-node-name">${clEsc(p1Name)}</span>
                    </div>
                    <span class="cl-node-score">${m.p1Score !== undefined ? clEsc(m.p1Score) : '-'}</span>
                </div>
                <div class="cl-node-team ${p2Class}">
                    <div class="cl-node-info">
                        <img src="${clSafeAvatar(p2Img)}" class="cl-node-img">
                        <span class="cl-node-name">${clEsc(p2Name)}</span>
                    </div>
                    <span class="cl-node-score">${m.p2Score !== undefined ? clEsc(m.p2Score) : '-'}</span>
                </div>
                <div class="cl-node-meta">${clEsc(statusTag)}</div>
            </div>`;
        });
    }

    container.innerHTML = tabs + mineBtn + '<div class="cl-br-list">' + cards + '</div>';

    const activeTab = container.querySelector('.cl-br-tab.active');
    if (activeTab && activeTab.scrollIntoView) {
        try { activeTab.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) {}
    }
}

// ================= 3. غرفة الانتظار (10 دقائق) والمباراة المباشرة =================
function enterCLMatchArena(roundKey, matchId) {
    if (!currentUser || !currentUser.phone) return;
    if (typeof playClickSound === 'function') playClickSound();

    clActiveRoundKey = roundKey;
    clActiveMatchId = matchId;
    clCurrentQIndex = 0;

    navigateTo('view-cl-arena', 'أرض الملعب (مباشر) ⚔️', CL_ROUND_TITLES[roundKey]);

    const matchRef = db.ref(`champions_league/matches/${roundKey}/${matchId}`);

    matchRef.transaction(m => {
        if (!m || m.status === 'finished') return m;
        const isP1 = m.p1 && m.p1.phone === currentUser.phone;
        const isP2 = m.p2 && m.p2.phone === currentUser.phone;
        if (!isP1 && !isP2) return m;

        if (isP1) m.p1Ready = true;
        if (isP2) m.p2Ready = true;

        if (m.p1Ready && m.p2Ready) {
            m.status = 'playing';
            m.currentQ = 0;
            m.qStartTime = Date.now();
            m.p1Score = 0;
            m.p2Score = 0;
        } else if (!m.waitStartTime) {
            m.status = 'waiting';
            m.waitStartTime = Date.now();
            m.firstArrivedPhone = currentUser.phone;
        }
        return m;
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
        if (clMatchListener) clMatchListener.off();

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

    if (m.status === 'waiting') {
        waitBox.style.display = 'block';
        playBox.style.display = 'none';

        const opp = (m.p1 && m.p1.phone === currentUser.phone) ? m.p2 : m.p1;
        document.getElementById('cl-wait-opp-name').innerText = opp ? opp.name : 'الخصم';

        clearInterval(clWaitInterval);
        clWaitInterval = setInterval(() => {
            const elapsed = Date.now() - (m.waitStartTime || Date.now());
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

    if (m.status === 'playing') {
        clearInterval(clWaitInterval);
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
        const questions = m.questions || [];

        if (qIdx === 10 && m.p1Score !== m.p2Score) {
            const winner = m.p1Score > m.p2Score ? m.p1.phone : m.p2.phone;
            finishCLMatchAndPromote(clActiveRoundKey, clActiveMatchId, winner, 'normal');
            return;
        }

        const isGoldenGoal = (qIdx >= 10);
        document.getElementById('cl-golden-goal-banner').style.display = isGoldenGoal ? 'block' : 'none';
        document.getElementById('cl-live-q-badge').innerText = isGoldenGoal ? '⚡ الهدف الذهبي' : `سؤال ${qIdx + 1} / 10`;

        if (clCurrentQIndex !== qIdx || document.getElementById('cl-live-options').innerHTML === '') {
            clCurrentQIndex = qIdx;
            clHasAnsweredCurrent = false;
            renderLiveCLQuestion(questions[qIdx], qIdx, isGoldenGoal);
        }

        clearInterval(clQuestionInterval);
        clQuestionInterval = setInterval(() => {
            const qElapsed = Date.now() - (m.qStartTime || Date.now());
            const qRem = Math.max(0, 15 - Math.floor(qElapsed / 1000));
            const qTimerEl = document.getElementById('cl-live-q-timer');
            if (qTimerEl) qTimerEl.innerText = `${qRem}s`;

            if (qRem <= 0 && isP1) {
                clearInterval(clQuestionInterval);
                advanceCLToNextQuestion(m, qIdx, isGoldenGoal);
            }
        }, 500);
    }
}

function renderLiveCLQuestion(qObj, qIdx, isGoldenGoal) {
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
        btn.onclick = () => submitLiveCLAnswer(idx, qObj.ans, qIdx, isGoldenGoal, btn);
        optBox.appendChild(btn);
    });
}

function submitLiveCLAnswer(selectedIdx, correctIdx, qIdx, isGoldenGoal, btnEl) {
    if (clHasAnsweredCurrent) return;
    clHasAnsweredCurrent = true;

    const isCorrect = (selectedIdx === correctIdx);
    const allBtns = document.querySelectorAll('#cl-live-options .quiz-option-btn');
    allBtns.forEach((b, i) => {
        b.disabled = true;
        if (i === correctIdx) b.style.background = 'rgba(16, 185, 129, 0.25)';
    });

    if (isCorrect) {
        if (typeof playSuccessSound === 'function') playSuccessSound();
        btnEl.style.borderColor = '#10b981';
        document.getElementById('cl-live-status-msg').innerText = '✅ إجابة صحيحة! في انتظار باقي ثواني الجولة...';
    } else {
        btnEl.style.background = 'rgba(239, 68, 68, 0.25)';
        btnEl.style.borderColor = '#ef4444';
        document.getElementById('cl-live-status-msg').innerText = '❌ إجابة خاطئة!';
    }

    const matchRef = db.ref(`champions_league/matches/${clActiveRoundKey}/${clActiveMatchId}`);
    matchRef.transaction(m => {
        if (!m || m.status !== 'playing' || (m.currentQ || 0) !== qIdx) return m;
        const isP1 = m.p1.phone === currentUser.phone;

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

        if (isP1) m.p1AnsQ = qIdx;
        else m.p2AnsQ = qIdx;

        if (m.p1AnsQ === qIdx && m.p2AnsQ === qIdx && !isGoldenGoal) {
            m.currentQ = qIdx + 1;
            m.qStartTime = Date.now();
        }
        return m;
    }).then(res => {
        const updated = res.snapshot.val();
        if (updated && updated.status === 'finished' && updated.winnerPhone === currentUser.phone) {
            finishCLMatchAndPromote(clActiveRoundKey, clActiveMatchId, currentUser.phone, 'golden_goal');
        }
    });
}

function advanceCLToNextQuestion(m, qIdx, isGoldenGoal) {
    const matchRef = db.ref(`champions_league/matches/${clActiveRoundKey}/${clActiveMatchId}`);
    matchRef.transaction(curr => {
        if (!curr || curr.status !== 'playing' || (curr.currentQ || 0) !== qIdx) return curr;
        curr.currentQ = isGoldenGoal ? qIdx : qIdx + 1;
        curr.qStartTime = Date.now();
        return curr;
    });
}

// ================= 4. حسم المباراة وتصعيد الفائز تلقائياً في الشجرة =================
function finishCLMatchAndPromote(roundKey, matchId, winnerPhone, reason) {
    const matchRef = db.ref(`champions_league/matches/${roundKey}/${matchId}`);
    matchRef.once('value').then(snap => {
        if (!snap.exists()) return;
        const m = snap.val();
        if (m.promotedDone) return;

        const winnerObj = (m.p1 && m.p1.phone === winnerPhone) ? m.p1 : m.p2;
        if (!winnerObj) return;

        matchRef.update({
            status: 'finished',
            winnerPhone: winnerPhone,
            winReason: reason || 'normal',
            promotedDone: true
        });

        const cap = clTournamentData.capacity || 16;
        const rounds = CL_ROUNDS_META[cap] || CL_ROUNDS_META[16];
        const rIdx = rounds.indexOf(roundKey);

        if (rIdx === rounds.length - 1) {
            db.ref('champions_league').update({
                status: 'finished',
                champion: winnerObj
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

// ================= 5. لوحة تحكم الأدمن =================
function openAdminChampionsManager() {
    openModal('modal-admin-cl');
    initChampionsRealtimeSync();
    renderAdminMatchesEditor();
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
    if (!confirm('هل أنت متأكد من تصفير البطولة وحذف جميع المباريات؟')) return;
    db.ref('champions_league').remove().then(() => {
        showTopToast('تم تصفير البطولة بنجاح', 'info');
        renderAdminMatchesEditor();
    });
}

function adminGenerateCLDraw(capacity) {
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
        let html = `<h4 style="color: var(--accent-gold); margin: 10px 0;">📅 إدارة مواعيد وأسئلة المباريات (11 سؤال لكل ماتش)</h4>`;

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
                        <button onclick="adminSaveCLMatchTime('${rKey}', '${mId}')" style="background: #3b82f6; color: #fff; border: none; border-radius: 8px; padding: 0 10px; font-size: 0.75rem; font-weight: 800; cursor: pointer;">حفظ الموعد</button>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span style="font-size: 0.74rem; color: ${qCount >= 11 ? '#10b981' : '#f59e0b'}; font-weight: 800;">
                            الأسئلة المضافة: ${qCount} / 11
                        </span>
                        <button onclick="adminPromptCLMatchQuestions('${rKey}', '${mId}')" style="background: var(--accent-gold); color: #000; border: none; border-radius: 8px; padding: 5px 10px; font-size: 0.74rem; font-weight: 900; cursor: pointer;">
                            📝 إدخال الـ 11 سؤال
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

// ================= محرر الفورم للـ 11 سؤال لكل مباراة (اختر + صح وغلط) =================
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
    for (let i = 0; i < 11; i++) {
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
    for (let i = 0; i < 11; i++) {
        const isGolden = (i === 10);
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

        const label = isGolden ? '⚡11' : `${i + 1}`;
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
    const isGolden = (idx === 10);

    const badgeEl = document.getElementById('cl-q-slot-badge');
    if (badgeEl) {
        badgeEl.innerHTML = isGolden
            ? '⚡ السؤال رقم 11: سؤال السرعة الحاسم (الهدف الذهبي عند التعادل)'
            : `🎯 السؤال الأساسي رقم ${idx + 1} من 10`;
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
        clEditorActiveIdx = (clEditorActiveIdx + 1) % 11;
        renderCLQuestionSlotsBar();
        loadCLQuestionSlotToForm(clEditorActiveIdx);
    }
}

function saveAllCLQuestionsToFirebase() {
    saveCurrentCLQuestionSlot(false);

    const incompleteSlots = [];
    const cleanQuestions = [];

    for (let i = 0; i < 11; i++) {
        const q = clEditorQuestionsDraft[i];
        if (!isCLQuestionComplete(q)) {
            incompleteSlots.push(i === 10 ? '11 (الهدف الذهبي)' : `${i + 1}`);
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
                showTopToast('تم حفظ الـ 11 سؤال للمباراة بنجاح! 🔥', 'success');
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
