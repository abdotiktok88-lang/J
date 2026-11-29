// ============================================================================
// ⚡ محرك التحدي اليومي المباشر (Daily Live Quiz Challenge)
// ============================================================================

let dcCurrentData = null;
let dcArchiveData = {};
let dcLiveLoopInterval = null;
let dcRenderedQIdx = -1;
let dcAnsweredQMap = {};
let dcLocalUserAnswers = {};
let dcCurrentQOpenedAt = 0;

// تنظيف بيانات المشاركين قبل عرضها (حماية XSS)
function dcEsc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function dcSafeAvatar(u) {
    const s = String(u || '');
    return /^(https:\/\/|data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+\/=]+$)/.test(s) ? dcEsc(s) : 'https://img.icons8.com/fluency/96/user-male.png';
}

// فتح شاشة التحدي اليومي
function openDailyChallengeView() {
    if (typeof playClickSound === 'function') playClickSound();
    navigateTo('view-daily-challenge', 'التحدي اليومي المباشر ⚡', 'منافسة جماعية متزامنة على المنهج');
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
function initDailyChallengeSync() {
    db.ref('daily_challenge').on('value', snap => {
        dcCurrentData = snap.exists() ? snap.val() : null;
        renderDailyChallengeScreen();
    });
}

// تحديد حالة التحدي بناءً على وقت السيرفر الحقيقي
function getDCComputedState(dc) {
    if (!dc || !dc.title || !Array.isArray(dc.questions) || dc.questions.length === 0) {
        return { phase: 'idle' };
    }
    const now = (typeof getRealTimeMs === 'function') ? getRealTimeMs() : Date.now();
    const startMs = Date.parse(dc.startTimeIso);
    if (isNaN(startMs)) return { phase: 'idle' };

    const qDurationSec = parseInt(dc.questionDurationSec) || 15;
    const totalDurationMs = dc.questions.length * qDurationSec * 1000;
    const endMs = startMs + totalDurationMs;

    if (dc.status === 'ended' || now >= endMs) {
        return { phase: 'ended', startMs, endMs, qDurationSec };
    }
    if (now < startMs) {
        return { phase: 'waiting', startMs, endMs, qDurationSec };
    }
    const elapsedMs = now - startMs;
    const currentQIdx = Math.min(dc.questions.length - 1, Math.floor(elapsedMs / (qDurationSec * 1000)));
    const qStartMs = startMs + (currentQIdx * qDurationSec * 1000);
    const qRemainingSec = Math.max(0, Math.ceil((qStartMs + qDurationSec * 1000 - now) / 1000));

    return {
        phase: 'playing',
        startMs,
        endMs,
        qDurationSec,
        currentQIdx,
        qRemainingSec
    };
}

// رسم الشاشة الرئيسية للتحدي اليومي
function renderDailyChallengeScreen() {
    const box = document.getElementById('dc-live-container');
    if (!box) return;

    const state = getDCComputedState(dcCurrentData);

    if (state.phase === 'idle') {
        clearInterval(dcLiveLoopInterval);
        box.innerHTML = `
        <div class="auth-card" style="text-align: center; padding: 32px 16px;">
            <div style="font-size: 3.2rem; margin-bottom: 10px;">⚡</div>
            <h3 style="color: var(--accent-gold); margin: 0 0 8px;">لا يوجد تحدٍ مباشر نشط الآن</h3>
            <p style="color: var(--text-sub); font-size: 0.85rem; line-height: 1.6;">
                ترقب الإعلان عن تحدي اليوم القادم على المنهج، أو ادخل تبويب <b>"📚 التحديات السابقة"</b> للتدريب على التحديات المنتهية!
            </p>
        </div>`;
        return;
    }

    // 1. مرحلة الانتظار قبل الموعد (Lobby)
    if (state.phase === 'waiting') {
        dcRenderedQIdx = -1;
        registerUserInDailyLobby();

        const participants = (dcCurrentData && dcCurrentData.participants) ? Object.values(dcCurrentData.participants) : [];
        const startFormatted = new Date(state.startMs).toLocaleString('ar-EG', {
            weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
        });

        let avatarsHtml = '';
        participants.slice(0, 12).forEach(p => {
            avatarsHtml += `
            <div style="display: flex; flex-direction: column; align-items: center; gap: 3px; width: 58px;">
                <img src="${dcSafeAvatar(p.avatar)}" style="width: 38px; height: 38px; border-radius: 50%; object-fit: cover; border: 1.5px solid var(--accent-emerald);">
                <span style="font-size: 0.66rem; color: var(--text-main); font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 56px;">${dcEsc((p.name || 'طالب').split(' ')[0])}</span>
            </div>`;
        });

        box.innerHTML = `
        <div class="cl-vs-card" style="border-color: var(--accent-emerald);">
            <span class="pill-badge badge-timer-active" style="margin-bottom: 8px;">⚡ تحدي جماعي مباشر</span>
            <h3 style="color: var(--accent-gold); margin: 4px 0 6px; font-size: 1.15rem;">${dcCurrentData.title}</h3>
            <p style="color: #cbd5e1; font-size: 0.84rem; font-weight: 700; margin-bottom: 12px;">📚 الجزء المقرر: ${dcCurrentData.topic || 'مراجعة عامة'}</p>

            <div style="background: rgba(0,0,0,0.35); border: 1px dashed var(--accent-gold); border-radius: 14px; padding: 12px; margin-bottom: 14px;">
                <div style="font-size: 0.75rem; color: var(--text-sub); margin-bottom: 4px;">ينطلق التحدي تلقائياً بعد:</div>
                <div id="dc-lobby-countdown" style="font-size: 1.9rem; font-weight: 900; color: #ef4444; font-family: monospace;">--:--:--</div>
                <div style="font-size: 0.72rem; color: var(--accent-gold); margin-top: 4px;">📅 ${startFormatted} • ${dcCurrentData.questions.length} أسئلة (${state.qDurationSec}ث لكل سؤال)</div>
            </div>

            <div style="text-align: right; background: rgba(255,255,255,0.03); border-radius: 12px; padding: 10px;">
                <div style="font-size: 0.78rem; font-weight: 800; color: var(--accent-emerald); margin-bottom: 8px;">
                    👥 المتواجدون في ساحة الانتظار (${participants.length} طالب):
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 8px; justify-content: center;">
                    ${avatarsHtml || '<span style="font-size:0.75rem; color:var(--text-sub);">أنت أول الحاضرين!</span>'}
                </div>
            </div>
        </div>`;

        startDailyChallengeLoop();
        return;
    }

    // 2. مرحلة اللعب المباشر المتزامن (Live Playing)
    if (state.phase === 'playing') {
        registerUserInDailyLobby();
        const qIdx = state.currentQIdx;
        const qObj = dcCurrentData.questions[qIdx];
        const totalQs = dcCurrentData.questions.length;

        if (dcRenderedQIdx !== qIdx) {
            dcRenderedQIdx = qIdx;
            dcCurrentQOpenedAt = Date.now();

            const savedAnsIdx = dcLocalUserAnswers[qIdx];
            const alreadyAnswered = (savedAnsIdx !== undefined);

            let optsHtml = '';
            (qObj.options || []).forEach((optText, idx) => {
                let extraStyle = 'text-align: right;';
                if (alreadyAnswered) {
                    if (idx === savedAnsIdx) {
                        extraStyle += ' border-color: var(--accent-gold); background: rgba(212, 175, 55, 0.22);';
                    } else {
                        extraStyle += ' opacity: 0.5;';
                    }
                }
                optsHtml += `
                <button class="quiz-option-btn" style="${extraStyle}" ${alreadyAnswered ? 'disabled' : ''} onclick="submitDailyChallengeAnswer(${qIdx}, ${idx}, this)">
                    ${optText}
                </button>`;
            });

            box.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; background: var(--bg-secondary); border: 1.5px solid var(--accent-gold); border-radius: 14px; padding: 10px 14px; margin-bottom: 12px;">
                <div>
                    <div style="font-size: 0.72rem; color: var(--text-sub); font-weight: 700;">${dcCurrentData.title}</div>
                    <div style="font-size: 0.9rem; font-weight: 900; color: var(--accent-emerald);">السؤال ${qIdx + 1} من ${totalQs}</div>
                </div>
                <div id="dc-live-timer" style="font-size: 1.35rem; font-weight: 900; color: #ef4444; background: rgba(239,68,68,0.12); padding: 4px 12px; border-radius: 10px; border: 1px solid rgba(239,68,68,0.4);">
                    ${state.qRemainingSec}s
                </div>
            </div>

            <div class="auth-card" style="padding: 16px;">
                <h4 style="font-size: 0.98rem; line-height: 1.65; margin: 0 0 14px; color: var(--text-main);">${qObj.q}</h4>
                <div id="dc-live-options" style="display: flex; flex-direction: column; gap: 9px;">
                    ${optsHtml}
                </div>
                <div id="dc-live-msg" style="text-align: center; font-size: 0.8rem; font-weight: 800; color: var(--accent-gold); margin-top: 12px;">
                    ${alreadyAnswered ? '🔒 تم تسجيل إجابتك! انتظر انتقال الجميع للسؤال التالي...' : '⚡ أجب بسرعة! السرعة تحسم الترتيب عند تساوي الدرجات'}
                </div>
            </div>`;
        } else {
            const timerEl = document.getElementById('dc-live-timer');
            if (timerEl) timerEl.innerText = `${state.qRemainingSec}s`;
        }

        startDailyChallengeLoop();
        return;
    }

    // 3. مرحلة النهاية وعرض العشرة الأوائل + ترتيب الطالب الخاص + مراجعة الأخطاء
    if (state.phase === 'ended') {
        clearInterval(dcLiveLoopInterval);
        dcRenderedQIdx = -1;
        renderDailyChallengeResults(box);
    }
}

// حلقة التحديث كل ثانية للعداد التنازلي والانتقال المتزامن بين الأسئلة
function startDailyChallengeLoop() {
    if (dcLiveLoopInterval) return;
    dcLiveLoopInterval = setInterval(() => {
        if (!dcCurrentData) {
            clearInterval(dcLiveLoopInterval);
            dcLiveLoopInterval = null;
            return;
        }
        const state = getDCComputedState(dcCurrentData);
        if (state.phase === 'waiting') {
            const now = (typeof getRealTimeMs === 'function') ? getRealTimeMs() : Date.now();
            const diff = Math.max(0, state.startMs - now);
            const h = Math.floor(diff / 3600000);
            const m = Math.floor((diff % 3600000) / 60000);
            const s = Math.floor((diff % 60000) / 1000);
            const cdEl = document.getElementById('dc-lobby-countdown');
            if (cdEl) {
                cdEl.innerText = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
            }
            if (diff <= 0) renderDailyChallengeScreen();
        } else if (state.phase === 'playing') {
            const timerEl = document.getElementById('dc-live-timer');
            if (timerEl) timerEl.innerText = `${state.qRemainingSec}s`;
            if (dcRenderedQIdx !== state.currentQIdx) {
                renderDailyChallengeScreen();
            }
        } else if (state.phase === 'ended') {
            clearInterval(dcLiveLoopInterval);
            dcLiveLoopInterval = null;
            renderDailyChallengeScreen();
        }
    }, 500);
}

// تسجيل حضور الطالب في التحدي
function registerUserInDailyLobby() {
    if (!currentUser || !currentUser.phone || !dcCurrentData) return;
    const pRef = db.ref(`daily_challenge/participants/${currentUser.phone}`);
    pRef.once('value').then(snap => {
        if (!snap.exists()) {
            pRef.set({
                phone: currentUser.phone,
                name: currentUser.name || 'طالب',
                avatar: currentUser.avatar || 'https://img.icons8.com/fluency/96/user-male.png',
                score: 0,
                totalTimeMs: 0,
                answeredCount: 0,
                joinedAt: Date.now()
            });
        }
    });
}

// إرسال إجابة الطالب في التحدي المباشر
function submitDailyChallengeAnswer(qIdx, selectedIdx, btnEl) {
    if (!currentUser || !currentUser.phone || !dcCurrentData) return;
    if (dcAnsweredQMap[qIdx]) return;
    dcAnsweredQMap[qIdx] = true;
    dcLocalUserAnswers[qIdx] = selectedIdx;

    if (typeof playClickSound === 'function') playClickSound();

    const qObj = dcCurrentData.questions[qIdx];
    const isCorrect = (selectedIdx === qObj.ans);
    const timeTakenMs = Math.min((parseInt(dcCurrentData.questionDurationSec) || 15) * 1000, Math.max(200, Date.now() - dcCurrentQOpenedAt));

    // حفظ الإجابات محلياً لمراجعة الأخطاء بعد النهاية
    const storageKey = `dc_answers_${dcCurrentData.id || dcCurrentData.startTimeIso}_${currentUser.phone}`;
    localStorage.setItem(storageKey, JSON.stringify(dcLocalUserAnswers));

    const allBtns = document.querySelectorAll('#dc-live-options .quiz-option-btn');
    allBtns.forEach((b, i) => {
        b.disabled = true;
        if (i === selectedIdx) {
            b.style.borderColor = 'var(--accent-gold)';
            b.style.background = 'rgba(212, 175, 55, 0.25)';
        } else {
            b.style.opacity = '0.45';
        }
    });

    const msgEl = document.getElementById('dc-live-msg');
    if (msgEl) msgEl.innerText = '✅ تم تثبيت إجابتك! انتظر السؤال التالي...';

    // تحديث النتيجة والزمن في Firebase
    const pRef = db.ref(`daily_challenge/participants/${currentUser.phone}`);
    pRef.transaction(p => {
        if (!p) {
            p = {
                phone: currentUser.phone,
                name: currentUser.name || 'طالب',
                avatar: currentUser.avatar || 'https://img.icons8.com/fluency/96/user-male.png',
                score: 0,
                totalTimeMs: 0,
                answeredCount: 0
            };
        }
        if (isCorrect) p.score = (p.score || 0) + 1;
        p.totalTimeMs = (p.totalTimeMs || 0) + timeTakenMs;
        p.answeredCount = (p.answeredCount || 0) + 1;
        return p;
    });
}

// عرض شاشة النتائج النهائية (العشرة الأوائل + ترتيب الطالب + أخطاؤه)
function renderDailyChallengeResults(box) {
    const participantsObj = (dcCurrentData && dcCurrentData.participants) ? dcCurrentData.participants : {};
    const allPlayers = Object.values(participantsObj).sort((a, b) => {
        if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
        return (a.totalTimeMs || 9999999) - (b.totalTimeMs || 9999999);
    });

    const totalQs = dcCurrentData.questions.length;
    const top10 = allPlayers.slice(0, 10);

    // 1. بناء قائمة العشرة الأوائل (تظهر للجميع)
    let top10Html = '';
    if (top10.length === 0) {
        top10Html = '<p style="text-align:center; color:var(--text-sub); font-size:0.82rem;">لم يشارك أحد في هذا التحدي.</p>';
    } else {
        top10.forEach((p, idx) => {
            const rankNum = idx + 1;
            const medal = rankNum === 1 ? '🥇' : (rankNum === 2 ? '🥈' : (rankNum === 3 ? '🥉' : `#${rankNum}`));
            const isMe = currentUser && p.phone === currentUser.phone;
            const secText = ((p.totalTimeMs || 0) / 1000).toFixed(1) + 'ث';

            top10Html += `
            <div class="lb-item ${isMe ? 'is-me' : ''}" style="padding: 10px 12px; margin-bottom: 6px;">
                <div class="lb-rank" style="font-size: 1rem; width: 32px;">${medal}</div>
                <img src="${dcSafeAvatar(p.avatar)}" style="width: 36px; height: 36px; border-radius: 50%; object-fit: cover; border: 1.5px solid var(--accent-gold);">
                <div class="lb-details">
                    <div class="lb-name" style="font-size: 0.88rem;">${dcEsc(p.name)} ${isMe ? '(أنت)' : ''}</div>
                    <div class="lb-badge" style="font-size: 0.7rem;">⏱️ الزمن: ${secText}</div>
                </div>
                <div class="lb-points" style="font-size: 1rem; color: var(--accent-emerald);">${p.score || 0}/${totalQs}</div>
            </div>`;
        });
    }

    // 2. بطاقة النتيجة والترتيب الخاص بالطالب (تظهر له وحده فقط)
    let myPersonalCardHtml = '';
    let mistakesHtml = '';

    if (currentUser && currentUser.phone) {
        const myIndex = allPlayers.findIndex(p => p.phone === currentUser.phone);
        const storageKey = `dc_answers_${dcCurrentData.id || dcCurrentData.startTimeIso}_${currentUser.phone}`;
        const savedMap = Object.keys(dcLocalUserAnswers).length > 0
            ? dcLocalUserAnswers
            : JSON.parse(localStorage.getItem(storageKey) || '{}');

        if (myIndex !== -1) {
            const meData = allPlayers[myIndex];
            const myRank = myIndex + 1;
            const myScore = meData.score || 0;
            const myTimeSec = ((meData.totalTimeMs || 0) / 1000).toFixed(1);

            myPersonalCardHtml = `
            <div class="auth-card" style="border: 1.5px solid var(--accent-emerald); background: linear-gradient(135deg, rgba(16,185,129,0.12), var(--bg-secondary)); margin-bottom: 14px; text-align: center; padding: 16px;">
                <div style="font-size: 0.78rem; color: var(--accent-emerald); font-weight: 900; margin-bottom: 4px;">🔒 بطاقة نتيجتك الخاصة (تظهر لك وحدك)</div>
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 10px;">
                    <div style="background: var(--bg-primary); padding: 10px 6px; border-radius: 12px; border: 1px solid var(--border-card);">
                        <div style="font-size: 1.25rem; font-weight: 900; color: var(--accent-gold);">#${myRank}</div>
                        <div style="font-size: 0.68rem; color: var(--text-sub);">ترتيبك من ${allPlayers.length}</div>
                    </div>
                    <div style="background: var(--bg-primary); padding: 10px 6px; border-radius: 12px; border: 1px solid var(--border-card);">
                        <div style="font-size: 1.25rem; font-weight: 900; color: var(--accent-emerald);">${myScore}/${totalQs}</div>
                        <div style="font-size: 0.68rem; color: var(--text-sub);">إجاباتك الصحيحة</div>
                    </div>
                    <div style="background: var(--bg-primary); padding: 10px 6px; border-radius: 12px; border: 1px solid var(--border-card);">
                        <div style="font-size: 1.25rem; font-weight: 900; color: var(--text-main);">${myTimeSec}ث</div>
                        <div style="font-size: 0.68rem; color: var(--text-sub);">إجمالي سرعتك</div>
                    </div>
                </div>
            </div>`;

            // استخراج الأسئلة التي أخطأ فيها أو لم يجب عليها
            let wrongItems = '';
            dcCurrentData.questions.forEach((q, idx) => {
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
        } else {
            myPersonalCardHtml = `
            <div class="auth-card" style="text-align: center; padding: 14px; margin-bottom: 14px; border-color: var(--accent-gold);">
                <p style="margin: 0 0 10px; font-size: 0.84rem; color: var(--text-sub);">انتهى وقت التحدي المباشر! يمكنك حل الأسئلة للتدريب الآن دون التسجيل في لوحة الأوائل.</p>
                <button onclick="startDCPracticeMode('current')" class="btn-submit" style="margin: 0; padding: 10px;">تدرب على أسئلة التحدي الآن 🧠</button>
            </div>`;
        }
    }

    box.innerHTML = `
        ${myPersonalCardHtml}
        <div class="auth-card" style="padding: 16px; margin-bottom: 14px; border-color: var(--accent-gold);">
            <h3 style="color: var(--accent-gold); text-align: center; margin: 0 0 4px; font-size: 1.05rem;">🏆 العشرة الأوائل (Top 10)</h3>
            <p style="text-align: center; font-size: 0.74rem; color: var(--text-sub); margin: 0 0 12px;">${dcCurrentData.title} • ${dcCurrentData.topic || ''}</p>
            <div class="leaderboard-list">${top10Html}</div>
        </div>
        ${mistakesHtml}
    `;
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

function adminPublishDailyChallenge() {
    if (typeof playClickSound === 'function') playClickSound();

    const title = document.getElementById('adm-dc-title').value.trim();
    const topic = document.getElementById('adm-dc-topic').value.trim();
    const startTimeIso = document.getElementById('adm-dc-start').value;
    const durationSec = parseInt(document.getElementById('adm-dc-duration').value) || 15;
    const rawQuestions = document.getElementById('adm-dc-questions-raw').value.trim();

    if (!title || !startTimeIso || !rawQuestions) {
        showTopToast('يرجى إدخال عنوان التحدي، موعد البداية، والأسئلة!', 'error');
        return;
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

    const newId = 'dc_' + Date.now();
    const payload = {
        id: newId,
        title: title,
        topic: topic || 'مراجعة عامة',
        startTimeIso: startTimeIso,
        questionDurationSec: durationSec,
        status: 'scheduled',
        questions: parsedQuestions,
        createdAt: Date.now()
    };

    // أرشفة التحدي السابق تلقائياً قبل نشر التحدي الجديد حتى تظل أسئلته متاحة للتدريب
    db.ref('daily_challenge').once('value').then(oldSnap => {
        const archivePromise = (oldSnap.exists() && oldSnap.val().title && Array.isArray(oldSnap.val().questions))
            ? db.ref(`daily_challenges_archive/${oldSnap.val().id || ('dc_old_' + Date.now())}`).set(oldSnap.val())
            : Promise.resolve();

        return archivePromise.then(() => db.ref('daily_challenge').set(payload));
    }).then(() => {
        if (typeof playSuccessSound === 'function') playSuccessSound();
        showTopToast(`تم نشر التحدي (${parsedQuestions.length} سؤال) وأرشفة التحدي السابق بنجاح! ⚡`, 'success');
        closeModal('modal-admin-dc');
    });
}

function adminArchiveCurrentDailyChallenge() {
    if (!confirm('هل تريد إنهاء التحدي الحالي ونقله لقائمة التحديات السابقة؟')) return;
    db.ref('daily_challenge').once('value').then(snap => {
        if (!snap.exists()) return;
        const data = snap.val();
        data.status = 'ended';
        const archId = data.id || ('dc_' + Date.now());
        return db.ref(`daily_challenges_archive/${archId}`).set(data)
            .then(() => db.ref('daily_challenge').remove());
    }).then(() => {
        showTopToast('تم إنهاء التحدي ونقله للأرشيف بنجاح ✅', 'info');
    });
}
